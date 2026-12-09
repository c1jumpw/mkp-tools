/**
 * PDL / Uploader GitHub Relay — Cloudflare Worker (v3)
 *
 * Source of truth: c3jumpw/mkp-tools, folder pdl-relay/. Deployed by the GitHub workflow
 * .github/workflows/pdl-relay.yml with `wrangler deploy` (see pdl-relay/README.md).
 * Secrets stay in Cloudflare and are never written here.
 *
 * Two independent scopes share one deployment:
 *
 *  1. PDL scope (unprefixed routes: /blob, /ref, /commit, /tree, /contents/*, Vault, AI,
 *     and /study/* for Study Buddy) — fixed to OWNER/REPO/ALLOWED_PREFIXES, gated by APP_KEY.
 *     This is what My PD (the PDL Library app) uses.
 *
 *  2. Uploader scope (routes under /repo/<repo>/... and /repo-list)
 *     — fixed to OWNER (your account) but REPO is chosen per-request, with
 *     no path restriction, gated by a *separate* UPLOAD_APP_KEY. This is
 *     what the Uploader app uses to write into any repo under your account.
 *
 * Plain variables (set in wrangler.toml, so they are versioned with the code):
 *   OWNER              e.g. "c1jumpw"
 *   REPO               e.g. "mkp-tools"        (PDL scope only)
 *   BRANCH             e.g. "main"             (PDL scope default branch)
 *   ALLOWED_PREFIXES   e.g. "pdl/media"        (PDL scope only, comma-separated)
 *   STUDY_DAILY_LIMIT, STUDY_STARTER_DAILY_LIMIT, STUDY_EXPLAIN_DAILY_LIMIT  (Study Buddy)
 *
 * Secrets or dashboard variables (kept in Cloudflare; `keep_vars` stops a deploy removing them):
 *   GITHUB_TOKEN       (secret) — Contents read/write on your repos
 *   APP_KEY            passphrase for the PDL scope (public by design: it ships in My PD)
 *   UPLOAD_APP_KEY     a DIFFERENT passphrase for the broad uploader scope
 *   SUPABASE_URL          (secret) — e.g. "https://xxxx.supabase.co"
 *   SUPABASE_SERVICE_KEY  (secret) — the service_role key (never the anon key — this
 *                          bypasses RLS on purpose since the Worker is the only caller)
 *   GEMINI_API_KEY        (secret) — AI definitions, summaries, explanations and questions
 *
 * VERSION HISTORY
 *   v1  2026-07     Hand-deployed in Cloudflare: GitHub relay for the PDL scope.
 *   v2  2026-09     Uploader scope, streaming, release assets, Vault, Topics, Ideas, AI routes.
 *   v3  2026-12-07  Moved into Git with a deploy workflow. Study Buddy routes (/study/*, in
 *                   study.js). /tree refuses ".." and empty path segments. /health reports
 *                   version and studyConfigured. ALLOWED_PREFIXES now comes from wrangler.toml
 *                   ("pdl/media"); it was empty in the dashboard, which allowed writes anywhere.
 *   v4  2026-12-07  Study Buddy v2 (study.js): faster, sturdier question writing.
 *   v5  2026-12-07  Study Buddy v3: fuller batches (quote tolerance, retry when short).
 *   v6  2026-12-07  Study Buddy v4: shuffled answer options, an even mix of question types.
 *   v7  2026-12-07  Study Buddy v5: scenario questions come back with their options.
 *   v8  2026-12-08  Study Buddy v6: scenario questions requested as single + situation.
 *   v9  2026-12-08  Study Buddy v7: a response schema per request, fields in reading order.
 *   v10 2026-12-08  Study Buddy v8: Gemini calls give up after 45 s instead of hanging.
 *   v11 2026-12-08  Vault figures: /figure/generate and /figure/import (figure.js). /health
 *                   reports figureVersion.
 *   v12 2026-12-08  Figures v2: cards, marked cells, icons, up to three figures per import.
 *   v13 2026-12-08  Figures v3: import makes two bounded calls, so a long paste can't hang.
 *   v14 2026-12-08  Figures v4: no length limits inside figure schemas (Gemini refused them);
 *                   import plans its figures, then makes each with its own call.
 *   v15 2026-12-08  Figures v5: Best fit chooses the type first, then makes it; one retry.
 *   v16 2026-12-08  Study Buddy v11: lesson links (format, timeLink, chapters, resources) and
 *                   caption cues in course packages.
 */

import { handleStudy, studyHealth } from "./study.js";
import { handleFigure, FIGURE_VERSION } from "./figure.js";

export const RELAY_VERSION = 16;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-App-Key, X-Upload-Key",
    "Access-Control-Max-Age": "86400"
  };
}

function jsonResponse(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ "Content-Type": "application/json" }, cors)
  });
}

/**
 * True when a repo path may be written: inside one of the allowed prefixes (or anywhere
 * when none are set), with no "..", "." or empty segments that could step outside them.
 */
function pathAllowed(path, allowedPrefixes) {
  if (typeof path !== "string" || !path) return false;
  if (path.split("/").some(seg => seg === "" || seg === "." || seg === "..")) return false;
  if (!allowedPrefixes.length) return true;
  return allowedPrefixes.some(prefix => path === prefix || path.startsWith(prefix.replace(/\/+$/, "") + "/"));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "*";
    const cors = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const OWNER = env.OWNER;
    const BRANCH = env.BRANCH || "main";
    const ALLOWED_PREFIXES = (env.ALLOWED_PREFIXES || env.ALLOWED_PREFIX || "")
      .split(",").map(s => s.trim()).filter(Boolean);

    function ghHeaders(extra) {
      return Object.assign({
        "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "pdl-relay-worker"
      }, extra || {});
    }

    async function proxyToGithub(path, opts) {
      const res = await fetch(`https://api.github.com${path}`, opts);
      const body = await res.text();
      return new Response(body, {
        status: res.status,
        headers: Object.assign({ "Content-Type": "application/json" }, cors)
      });
    }

    try {
      // ============== MEDIA STREAMING ==============
      // Serves library media as an ordinary seekable file so the in-app player can stream it
      // instead of downloading the whole thing first. Handles three storage shapes:
      //   * chunked  — parts are stitched on the fly and byte ranges mapped onto them
      //   * pointer  — release assets, re-served without GitHub's forced attachment headers
      //   * plain    — a straight range-preserving proxy
      // Authenticated by query string, not a header: a <video src> cannot send headers.
      if (url.pathname.startsWith("/stream/")) {
        const streamRepo = env.REPO;
        const mediaPath = decodeURIComponent(url.pathname.slice("/stream/".length));
        if (env.APP_KEY && url.searchParams.get("k") !== env.APP_KEY) {
          return jsonResponse({ message: "Missing or invalid app key" }, 401, cors);
        }
        if (!pathAllowed(mediaPath, ALLOWED_PREFIXES)) {
          return jsonResponse({ message: `Path not allowed: "${mediaPath}"` }, 403, cors);
        }

        const CHUNK_SUFFIX = ".chunked.json";
        const POINTER_SUFFIX = ".ghrelease.json";
        const DEFAULT_CHUNK_SIZE = 4 * 1024 * 1024;
        // How much to return for one range request. Browsers happily ask for "bytes=0-" and
        // then keep asking; capping keeps Worker memory and CPU per request small.
        const MAX_SLICE = 8 * 1024 * 1024;

        const MIME = {
          mp3:"audio/mpeg", m4a:"audio/mp4", wav:"audio/wav", aac:"audio/aac", flac:"audio/flac", ogg:"audio/ogg",
          mp4:"video/mp4", mov:"video/quicktime", m4v:"video/mp4", webm:"video/webm",
          pdf:"application/pdf", txt:"text/plain", md:"text/plain"
        };
        function realName(n){
          if (n.endsWith(CHUNK_SUFFIX)) return n.slice(0, -CHUNK_SUFFIX.length);
          if (n.endsWith(POINTER_SUFFIX)) return n.slice(0, -POINTER_SUFFIX.length);
          return n;
        }
        const baseName = realName(mediaPath.split("/").pop());
        const contentType = MIME[baseName.split(".").pop().toLowerCase()] || "application/octet-stream";
        function rawGh(p){
          return `https://raw.githubusercontent.com/${OWNER}/${streamRepo}/${BRANCH}/${p.split("/").map(encodeURIComponent).join("/")}`;
        }
        function parseRange(header, size){
          if (!header) return null;
          const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
          if (!m) return null;
          let start, end;
          if (m[1] === ""){ // suffix form: last N bytes
            const n = parseInt(m[2], 10);
            if (isNaN(n)) return null;
            start = Math.max(0, size - n); end = size - 1;
          } else {
            start = parseInt(m[1], 10);
            end = m[2] === "" ? size - 1 : parseInt(m[2], 10);
          }
          if (isNaN(start) || isNaN(end) || start > end || start >= size) return null;
          return { start, end: Math.min(end, size - 1) };
        }
        function mediaHeaders(extra){
          return Object.assign({
            "Content-Type": contentType,
            "Accept-Ranges": "bytes",
            "Cache-Control": "public, max-age=3600"
          }, cors, extra || {});
        }

        // ---- chunked: stitch the parts that cover the requested range ----
        if (mediaPath.endsWith(CHUNK_SUFFIX)) {
          const manRes = await fetch(rawGh(mediaPath));
          if (!manRes.ok) return jsonResponse({ message: "Manifest not found" }, 404, cors);
          const manifest = await manRes.json();
          const size = manifest.size;
          const chunkSize = manifest.chunkSize || DEFAULT_CHUNK_SIZE;
          const chunkFolder = (() => {
            const i = mediaPath.lastIndexOf("/");
            const dir = i >= 0 ? mediaPath.slice(0, i) : "";
            const b = (i >= 0 ? mediaPath.slice(i + 1) : mediaPath).replace(/\.chunked\.json$/, "");
            return (dir ? dir + "/" : "") + ".chunks-" + b;
          })();
          const partUrl = i => rawGh(`${chunkFolder}/part-${String(i + 1).padStart(3, "0")}`);

          const range = parseRange(request.headers.get("Range"), size);
          if (!range) {
            // No range asked for: stream every part in order without buffering the whole file.
            const stream = new ReadableStream({
              async start(controller){
                for (let i = 0; i < manifest.parts; i++){
                  const r = await fetch(partUrl(i));
                  if (!r.ok){ controller.error(new Error(`part ${i + 1} missing`)); return; }
                  controller.enqueue(new Uint8Array(await r.arrayBuffer()));
                }
                controller.close();
              }
            });
            return new Response(stream, { status: 200, headers: mediaHeaders({ "Content-Length": String(size) }) });
          }

          const end = Math.min(range.end, range.start + MAX_SLICE - 1);
          const firstPart = Math.floor(range.start / chunkSize);
          const lastPart = Math.floor(end / chunkSize);
          const buffers = await Promise.all(
            Array.from({ length: lastPart - firstPart + 1 }, (_, n) => (async () => {
              const r = await fetch(partUrl(firstPart + n));
              if (!r.ok) throw new Error(`part ${firstPart + n + 1} missing`);
              return new Uint8Array(await r.arrayBuffer());
            })())
          );
          const joinedLen = buffers.reduce((a, b) => a + b.length, 0);
          const joined = new Uint8Array(joinedLen);
          let at = 0;
          buffers.forEach(b => { joined.set(b, at); at += b.length; });
          const sliceFrom = range.start - firstPart * chunkSize;
          const body = joined.subarray(sliceFrom, sliceFrom + (end - range.start + 1));

          return new Response(body, {
            status: 206,
            headers: mediaHeaders({
              "Content-Range": `bytes ${range.start}-${range.start + body.length - 1}/${size}`,
              "Content-Length": String(body.length)
            })
          });
        }

        // ---- pointer: re-serve a release asset without GitHub's attachment headers ----
        if (mediaPath.endsWith(POINTER_SUFFIX)) {
          const ptrRes = await fetch(rawGh(mediaPath));
          if (!ptrRes.ok) return jsonResponse({ message: "Pointer not found" }, 404, cors);
          const pointer = await ptrRes.json();
          const upstream = await fetch(pointer.url, {
            headers: request.headers.get("Range") ? { "Range": request.headers.get("Range") } : {}
          });
          if (!upstream.ok && upstream.status !== 206) {
            return jsonResponse({ message: `Upstream ${upstream.status}` }, upstream.status, cors);
          }
          const passthrough = {};
          ["content-range", "content-length"].forEach(h => {
            const v = upstream.headers.get(h);
            if (v) passthrough[h.replace(/(^|-)([a-z])/g, (m2, a, b) => a + b.toUpperCase())] = v;
          });
          return new Response(upstream.body, { status: upstream.status, headers: mediaHeaders(passthrough) });
        }

        // ---- plain file: range-preserving proxy ----
        const upstream = await fetch(rawGh(mediaPath), {
          headers: request.headers.get("Range") ? { "Range": request.headers.get("Range") } : {}
        });
        if (!upstream.ok && upstream.status !== 206) {
          return jsonResponse({ message: `Upstream ${upstream.status}` }, upstream.status, cors);
        }
        const pass = {};
        ["content-range", "content-length"].forEach(h => {
          const v = upstream.headers.get(h);
          if (v) pass[h.replace(/(^|-)([a-z])/g, (m2, a, b) => a + b.toUpperCase())] = v;
        });
        return new Response(upstream.body, { status: upstream.status, headers: mediaHeaders(pass) });
      }

      const isUploadRoute = url.pathname === "/repo-list" || url.pathname.startsWith("/repo/");

      // ============== BROAD SCOPE (uploader): any repo under OWNER ==============
      if (isUploadRoute) {
        const providedKey = request.headers.get("X-Upload-Key") || "";
        if (env.UPLOAD_APP_KEY && providedKey !== env.UPLOAD_APP_KEY) {
          return jsonResponse({ message: "Missing or invalid upload key" }, 401, cors);
        }

        // GET /repo-list — every repo under OWNER, so the uploader's dropdown
        // stays current automatically as you add new repos.
        if (url.pathname === "/repo-list" && request.method === "GET") {
          const res = await fetch(`https://api.github.com/users/${OWNER}/repos?per_page=100&sort=updated&type=owner`, { headers: ghHeaders() });
          const data = await res.json();
          if (!res.ok) return jsonResponse(data, res.status, cors);
          const slim = data.map(r => ({ name: r.name, default_branch: r.default_branch, private: r.private }));
          return jsonResponse(slim, 200, cors);
        }

        const m = url.pathname.match(/^\/repo\/([^/]+)\/(.+)$/);
        if (!m) return jsonResponse({ message: "Not found" }, 404, cors);
        const REPO = decodeURIComponent(m[1]);
        const sub = m[2];
        const branch = url.searchParams.get("branch") || BRANCH;

        if (sub === "blob" && request.method === "POST") {
          const body = await request.text();
          return proxyToGithub(`/repos/${OWNER}/${REPO}/git/blobs`, { method: "POST", headers: ghHeaders({ "Content-Type": "application/json" }), body });
        }
        if (sub === "ref" && request.method === "GET") {
          return proxyToGithub(`/repos/${OWNER}/${REPO}/git/refs/heads/${branch}`, { headers: ghHeaders() });
        }
        if (sub === "ref" && request.method === "PATCH") {
          const body = await request.text();
          return proxyToGithub(`/repos/${OWNER}/${REPO}/git/refs/heads/${branch}`, { method: "PATCH", headers: ghHeaders({ "Content-Type": "application/json" }), body });
        }
        const commitMatch = sub.match(/^commit\/([0-9a-f]+)$/i);
        if (commitMatch && request.method === "GET") {
          return proxyToGithub(`/repos/${OWNER}/${REPO}/git/commits/${commitMatch[1]}`, { headers: ghHeaders() });
        }
        if (sub === "commit" && request.method === "POST") {
          const body = await request.text();
          return proxyToGithub(`/repos/${OWNER}/${REPO}/git/commits`, { method: "POST", headers: ghHeaders({ "Content-Type": "application/json" }), body });
        }
        if (sub === "tree" && request.method === "POST") {
          const body = await request.text();
          return proxyToGithub(`/repos/${OWNER}/${REPO}/git/trees`, { method: "POST", headers: ghHeaders({ "Content-Type": "application/json" }), body });
        }

        // POST /repo/:repo/release-asset?name=<filename>&tag=<release-tag>
        // GitHub's git blob API caps out well below its documented 100MB in practice.
        // Release assets reliably support up to 2GB and take a raw binary body — no
        // base64 overhead, no tree/commit dance. Used as the automatic fallback for
        // files the blob API rejects as "too large to process".
        if (sub === "release-asset" && request.method === "POST") {
          const tag = url.searchParams.get("tag") || "media-uploads";
          const name = url.searchParams.get("name");
          if (!name) return jsonResponse({ message: "Missing ?name=" }, 400, cors);

          let release;
          const relRes = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${encodeURIComponent(tag)}`, { headers: ghHeaders() });
          if (relRes.status === 404) {
            const createRes = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases`, {
              method: "POST",
              headers: ghHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify({ tag_name: tag, name: tag, draft: false, prerelease: false, generate_release_notes: false })
            });
            if (!createRes.ok) { const e = await createRes.json().catch(() => ({})); return jsonResponse(e, createRes.status, cors); }
            release = await createRes.json();
          } else if (relRes.ok) {
            release = await relRes.json();
          } else {
            const e = await relRes.json().catch(() => ({}));
            return jsonResponse(e, relRes.status, cors);
          }

          // Overwrite semantics: drop any existing asset with the same name first.
          const existing = (release.assets || []).find(a => a.name === name);
          if (existing) {
            await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${existing.id}`, { method: "DELETE", headers: ghHeaders() });
          }

          const contentType = request.headers.get("Content-Type") || "application/octet-stream";
          const uploadRes = await fetch(`https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, {
            method: "POST",
            headers: ghHeaders({ "Content-Type": contentType }),
            body: request.body,
            duplex: "half"
          });
          const respBody = await uploadRes.text();
          return new Response(respBody, { status: uploadRes.status, headers: Object.assign({ "Content-Type": "application/json" }, cors) });
        }

        return jsonResponse({ message: "Not found" }, 404, cors);
      }

      // ============== NARROW SCOPE (PDL): fixed repo + folder prefix ==============
      const providedKey = request.headers.get("X-App-Key") || "";
      if (env.APP_KEY && providedKey !== env.APP_KEY) {
        return jsonResponse({ message: "Missing or invalid app key" }, 401, cors);
      }
      const REPO = env.REPO;

      // ---- Study Buddy (study.js): courses, questions, quizzes, attempts, analytics ----
      if (url.pathname.startsWith("/study/")) {
        return handleStudy(request, env, url, cors);
      }

      // ---- Vault figures (figure.js): a drawable figure from an entry or from pasted text ----
      if (url.pathname.startsWith("/figure/")) {
        return handleFigure(request, env, url, cors);
      }

      if (url.pathname === "/blob" && request.method === "POST") {
        const body = await request.text();
        return proxyToGithub(`/repos/${OWNER}/${REPO}/git/blobs`, { method: "POST", headers: ghHeaders({ "Content-Type": "application/json" }), body });
      }
      if (url.pathname === "/ref" && request.method === "GET") {
        return proxyToGithub(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, { headers: ghHeaders() });
      }
      if (url.pathname === "/ref" && request.method === "PATCH") {
        const body = await request.text();
        return proxyToGithub(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, { method: "PATCH", headers: ghHeaders({ "Content-Type": "application/json" }), body });
      }
      const commitMatch = url.pathname.match(/^\/commit\/([0-9a-f]+)$/i);
      if (commitMatch && request.method === "GET") {
        return proxyToGithub(`/repos/${OWNER}/${REPO}/git/commits/${commitMatch[1]}`, { headers: ghHeaders() });
      }
      if (url.pathname === "/commit" && request.method === "POST") {
        const body = await request.text();
        return proxyToGithub(`/repos/${OWNER}/${REPO}/git/commits`, { method: "POST", headers: ghHeaders({ "Content-Type": "application/json" }), body });
      }
      if (url.pathname === "/tree" && request.method === "POST") {
        const bodyObj = await request.json();
        const entries = bodyObj.tree || [];
        for (const entry of entries) {
          if (!pathAllowed(entry.path, ALLOWED_PREFIXES)) {
            return jsonResponse({ message: `Path not allowed: "${entry.path}". This relay only writes inside: ${ALLOWED_PREFIXES.join(", ")}` }, 403, cors);
          }
        }
        return proxyToGithub(`/repos/${OWNER}/${REPO}/git/trees`, { method: "POST", headers: ghHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(bodyObj) });
      }
      if (url.pathname.startsWith("/contents/") && request.method === "PUT") {
        const path = decodeURIComponent(url.pathname.replace("/contents/", ""));
        if (!pathAllowed(path, ALLOWED_PREFIXES)) {
          return jsonResponse({ message: `Path not allowed: "${path}"` }, 403, cors);
        }
        const bodyObj = await request.json();
        bodyObj.branch = BRANCH;
        return proxyToGithub(`/repos/${OWNER}/${REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, { method: "PUT", headers: ghHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(bodyObj) });
      }
      if (url.pathname.startsWith("/contents/") && request.method === "GET") {
        const path = decodeURIComponent(url.pathname.replace("/contents/", ""));
        return proxyToGithub(`/repos/${OWNER}/${REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${BRANCH}`, { headers: ghHeaders() });
      }

      // POST /release-asset?name=<filename> — same large-file fallback the standalone
      // Uploader has, mirrored here so PDL's own built-in uploader can handle files the
      // blob API rejects as too large, without needing the broad Upload key at all.
      if (url.pathname === "/release-asset" && request.method === "POST") {
        const tag = "media-uploads";
        const name = url.searchParams.get("name");
        if (!name) return jsonResponse({ message: "Missing ?name=" }, 400, cors);

        let release;
        const relRes = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${encodeURIComponent(tag)}`, { headers: ghHeaders() });
        if (relRes.status === 404) {
          const createRes = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases`, {
            method: "POST",
            headers: ghHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ tag_name: tag, name: tag, draft: false, prerelease: false, generate_release_notes: false })
          });
          if (!createRes.ok) { const e = await createRes.json().catch(() => ({})); return jsonResponse(e, createRes.status, cors); }
          release = await createRes.json();
        } else if (relRes.ok) {
          release = await relRes.json();
        } else {
          const e = await relRes.json().catch(() => ({}));
          return jsonResponse(e, relRes.status, cors);
        }

        const existing = (release.assets || []).find(a => a.name === name);
        if (existing) {
          await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${existing.id}`, { method: "DELETE", headers: ghHeaders() });
        }

        const contentType = request.headers.get("Content-Type") || "application/octet-stream";
        const uploadRes = await fetch(`https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, {
          method: "POST",
          headers: ghHeaders({ "Content-Type": contentType }),
          body: request.body,
          duplex: "half"
        });
        const respBody = await uploadRes.text();
        return new Response(respBody, { status: uploadRes.status, headers: Object.assign({ "Content-Type": "application/json" }, cors) });
      }

      // ---- Vault (Supabase-backed personal dictionary) ----
      function supaHeaders(extra) {
        return Object.assign({
          "apikey": env.SUPABASE_SERVICE_KEY,
          "Authorization": `Bearer ${env.SUPABASE_SERVICE_KEY}`
        }, extra || {});
      }
      function vaultConfigured() {
        return !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
      }
      async function proxyToSupabase(path, opts) {
        const res = await fetch(`${env.SUPABASE_URL}${path}`, opts);
        const body = await res.text();
        return new Response(body, { status: res.status, headers: Object.assign({ "Content-Type": "application/json" }, cors) });
      }

      if (url.pathname === "/vault" && request.method === "GET") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet — add SUPABASE_URL and SUPABASE_SERVICE_KEY to this Worker's settings." }, 501, cors);
        let query = "select=*";
        const search = url.searchParams.get("search");
        if (search) {
          const s = search.replace(/[,()*]/g, "");
          query += `&or=(term.ilike.*${encodeURIComponent(s)}*,definition.ilike.*${encodeURIComponent(s)}*,subject.ilike.*${encodeURIComponent(s)}*,personal_notes.ilike.*${encodeURIComponent(s)}*)`;
        }
        query += `&order=${encodeURIComponent(url.searchParams.get("sort") || "created_at.desc")}`;
        return proxyToSupabase(`/rest/v1/pdl_vocabulary?${query}`, { headers: supaHeaders() });
      }
      if (url.pathname === "/vault" && request.method === "POST") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet — add SUPABASE_URL and SUPABASE_SERVICE_KEY to this Worker's settings." }, 501, cors);
        const body = await request.text();
        return proxyToSupabase(`/rest/v1/pdl_vocabulary`, { method: "POST", headers: supaHeaders({ "Content-Type": "application/json", "Prefer": "return=representation" }), body });
      }
      const vaultIdMatch = url.pathname.match(/^\/vault\/([0-9a-fA-F-]+)$/);
      if (vaultIdMatch && request.method === "PATCH") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        const body = await request.text();
        return proxyToSupabase(`/rest/v1/pdl_vocabulary?id=eq.${vaultIdMatch[1]}`, { method: "PATCH", headers: supaHeaders({ "Content-Type": "application/json", "Prefer": "return=representation" }), body });
      }
      if (vaultIdMatch && request.method === "DELETE") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        return proxyToSupabase(`/rest/v1/pdl_vocabulary?id=eq.${vaultIdMatch[1]}`, { method: "DELETE", headers: supaHeaders() });
      }

      // ---- Vault attachments (Supabase Storage) ----
      if (url.pathname === "/vault-attachment" && request.method === "POST") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        const rawName = (url.searchParams.get("name") || "file").replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${Date.now()}-${rawName}`;
        const contentType = request.headers.get("Content-Type") || "application/octet-stream";
        const body = await request.arrayBuffer();
        const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/vault-attachments/${path}`, {
          method: "POST",
          headers: supaHeaders({ "Content-Type": contentType }),
          body
        });
        if (!res.ok) {
          const errText = await res.text();
          return jsonResponse({ message: `Upload failed: ${errText.slice(0, 300)}` }, res.status, cors);
        }
        return jsonResponse({ path, name: rawName }, 200, cors);
      }
      const attachmentUrlMatch = url.pathname.match(/^\/vault-attachment-url\/(.+)$/);
      if (attachmentUrlMatch && request.method === "GET") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        const path = decodeURIComponent(attachmentUrlMatch[1]);
        const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/vault-attachments/${path}`, {
          method: "POST",
          headers: supaHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ expiresIn: 3600 })
        });
        if (!res.ok) {
          const errText = await res.text();
          return jsonResponse({ message: `Couldn't get file: ${errText.slice(0, 300)}` }, res.status, cors);
        }
        const data = await res.json();
        return jsonResponse({ url: `${env.SUPABASE_URL}/storage/v1${data.signedURL}` }, 200, cors);
      }

      // ---- Summarize a library item from its transcript or text (Gemini) ----
      if (url.pathname === "/summarize-media" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI summaries aren't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const text = (bodyObj.text || "").trim().slice(0, 40000);
        if (!text) return jsonResponse({ message: "Missing text" }, 400, cors);
        const title = (bodyObj.title || "").trim().slice(0, 200);

        const prompt = `Summarize this piece from someone's personal development library so they can tell at a glance what it covers and whether it's worth their time right now.

${title ? `Title: ${title}\n` : ""}Content:
"""
${text}
"""

Write 4-8 sentences. Lead with what it's actually about, then the main points it makes. Stay faithful to the content — don't add advice or conclusions it doesn't contain.

Return ONLY a JSON object, no other text: { "summary": "..." }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(rawText); } catch (e) { parsed = { summary: rawText }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- Topics (deeper than a Term, staged: simple explanation first, full explainer on request) ----
      if (url.pathname === "/topics" && request.method === "GET") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet — add SUPABASE_URL and SUPABASE_SERVICE_KEY to this Worker's settings." }, 501, cors);
        let query = "select=*";
        const search = url.searchParams.get("search");
        if (search) {
          const s = search.replace(/[,()*]/g, "");
          query += `&or=(topic.ilike.*${encodeURIComponent(s)}*,simple_explanation.ilike.*${encodeURIComponent(s)}*,full_explanation.ilike.*${encodeURIComponent(s)}*,personal_notes.ilike.*${encodeURIComponent(s)}*,subject.ilike.*${encodeURIComponent(s)}*)`;
        }
        query += `&order=${encodeURIComponent(url.searchParams.get("sort") || "created_at.desc")}`;
        return proxyToSupabase(`/rest/v1/pdl_topics?${query}`, { headers: supaHeaders() });
      }
      if (url.pathname === "/topics" && request.method === "POST") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet — add SUPABASE_URL and SUPABASE_SERVICE_KEY to this Worker's settings." }, 501, cors);
        const body = await request.text();
        return proxyToSupabase(`/rest/v1/pdl_topics`, { method: "POST", headers: supaHeaders({ "Content-Type": "application/json", "Prefer": "return=representation" }), body });
      }
      const topicIdMatch = url.pathname.match(/^\/topics\/([0-9a-fA-F-]+)$/);
      if (topicIdMatch && request.method === "PATCH") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        const body = await request.text();
        return proxyToSupabase(`/rest/v1/pdl_topics?id=eq.${topicIdMatch[1]}`, { method: "PATCH", headers: supaHeaders({ "Content-Type": "application/json", "Prefer": "return=representation" }), body });
      }
      if (topicIdMatch && request.method === "DELETE") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        return proxyToSupabase(`/rest/v1/pdl_topics?id=eq.${topicIdMatch[1]}`, { method: "DELETE", headers: supaHeaders() });
      }

      // ---- Stage 1: a short, plain-language explanation (Gemini) ----
      if (url.pathname === "/explain-topic-simple" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI explanations aren't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const topic = (bodyObj.topic || "").trim().slice(0, 200);
        if (!topic) return jsonResponse({ message: "Missing topic" }, 400, cors);

        const prompt = `Explain "${topic}" the way a good teacher would explain it to a middle schooler meeting it for the first time — plain language, no jargon, 3-5 sentences, just enough to get a real feel for what it is and why it matters.

Return ONLY a JSON object, no other text:
{ "simple_explanation": "the plain-language explanation", "suggested_subjects": ["up to 3 short topic tags"] }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { simple_explanation: text, suggested_subjects: [] }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- Stage 2: the full, page-length explainer, building on the simple one (Gemini) ----
      if (url.pathname === "/explain-topic-full" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI explanations aren't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const topic = (bodyObj.topic || "").trim().slice(0, 200);
        const simple = (bodyObj.simple_explanation || "").trim().slice(0, 2000);
        if (!topic) return jsonResponse({ message: "Missing topic" }, 400, cors);

        const prompt = `Someone already has this simple, middle-school-level explanation of "${topic}":
"""
${simple || "(none given — write the full explainer standalone)"}
"""

Now write the fuller, deeper explanation for the same person — someone ready to go beyond the basics. No more than a page (roughly 400-600 words). Build on the simple version rather than repeating it: add the nuance, mechanics, and "why it actually matters" that the simple version skipped. Naturally weave in at least one concrete example, real-world application, or short illustrative story — not as a separate bolted-on section, just as part of how you explain it.

Return ONLY a JSON object, no other text: { "full_explanation": "the full explanation" }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { full_explanation: text }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- Follow-up Q&A on a topic-in-progress (Gemini) ----
      if (url.pathname === "/topic-followup" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI isn't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const topic = (bodyObj.topic || "").trim().slice(0, 200);
        const question = (bodyObj.question || "").trim().slice(0, 500);
        if (!topic || !question) return jsonResponse({ message: "Missing topic or question" }, 400, cors);
        const thread = Array.isArray(bodyObj.thread) ? bodyObj.thread.slice(-10) : [];
        const threadText = thread.map((t, i) => `Q${i + 1}: ${t.question}\nA${i + 1}: ${t.answer}`).join("\n\n");

        const prompt = `You are helping someone go deeper on a topic they're studying.

Topic: ${topic}
Simple explanation so far: ${bodyObj.simple_explanation || "(none yet)"}
Full explanation so far: ${bodyObj.full_explanation || "(none yet)"}
Their own notes: ${bodyObj.personal_notes || "(none yet)"}
Subject(s): ${bodyObj.subject || "(none yet)"}
${thread.length ? `\nPrevious follow-up questions in this session:\n${threadText}\n` : ""}
Their new question: ${question}

Answer clearly (2-4 sentences), grounded in everything above and consistent with earlier answers if any. Then give ONE fresh example illustrating your answer.

Respond with ONLY a JSON object, no other text: { "answer": "...", "example": "..." }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { answer: text, example: "" }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- Ideas journal ----
      if (url.pathname === "/ideas" && request.method === "GET") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet — add SUPABASE_URL and SUPABASE_SERVICE_KEY to this Worker's settings." }, 501, cors);
        let query = "select=*";
        const search = url.searchParams.get("search");
        if (search) {
          const s = search.replace(/[,()*]/g, "");
          query += `&or=(title.ilike.*${encodeURIComponent(s)}*,original_note.ilike.*${encodeURIComponent(s)}*,summary.ilike.*${encodeURIComponent(s)}*,reflection.ilike.*${encodeURIComponent(s)}*,subject.ilike.*${encodeURIComponent(s)}*)`;
        }
        query += `&order=${encodeURIComponent(url.searchParams.get("sort") || "created_at.desc")}`;
        return proxyToSupabase(`/rest/v1/pdl_ideas?${query}`, { headers: supaHeaders() });
      }
      if (url.pathname === "/ideas" && request.method === "POST") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet — add SUPABASE_URL and SUPABASE_SERVICE_KEY to this Worker's settings." }, 501, cors);
        const body = await request.text();
        return proxyToSupabase(`/rest/v1/pdl_ideas`, { method: "POST", headers: supaHeaders({ "Content-Type": "application/json", "Prefer": "return=representation" }), body });
      }
      const ideaIdMatch = url.pathname.match(/^\/ideas\/([0-9a-fA-F-]+)$/);
      if (ideaIdMatch && request.method === "PATCH") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        const body = await request.text();
        return proxyToSupabase(`/rest/v1/pdl_ideas?id=eq.${ideaIdMatch[1]}`, { method: "PATCH", headers: supaHeaders({ "Content-Type": "application/json", "Prefer": "return=representation" }), body });
      }
      if (ideaIdMatch && request.method === "DELETE") {
        if (!vaultConfigured()) return jsonResponse({ message: "Vault isn't configured yet." }, 501, cors);
        return proxyToSupabase(`/rest/v1/pdl_ideas?id=eq.${ideaIdMatch[1]}`, { method: "DELETE", headers: supaHeaders() });
      }

      // ---- Summarize an idea (Gemini, manually triggered) ----
      if (url.pathname === "/summarize-idea" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI summaries aren't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const originalNote = (bodyObj.original_note || "").trim().slice(0, 8000);
        if (!originalNote) return jsonResponse({ message: "Missing original_note" }, 400, cors);
        const title = (bodyObj.title || "").trim().slice(0, 200);

        const prompt = `Someone is journaling a thought-provoking idea they want to study further. Read their raw note exactly as written and produce a short, faithful summary — do not add claims or conclusions they didn't make.

${title ? `Title: ${title}\n` : ""}Their raw note:
"""
${originalNote}
"""

Return ONLY a JSON object, no other text:
{ "summary": "2-4 sentence neutral summary of what the note actually says", "suggested_title": "a short 3-8 word title capturing the core of the idea${title ? " (they already have a title, so just restate a good one in case they want to swap it)" : ""}", "suggested_subjects": ["up to 3 short topic tags"] }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" }
          })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { summary: text, suggested_title: "", suggested_subjects: [] }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- Follow-up Q&A on an idea-in-progress (Gemini) ----
      if (url.pathname === "/idea-followup" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI isn't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const originalNote = (bodyObj.original_note || "").trim().slice(0, 8000);
        const question = (bodyObj.question || "").trim().slice(0, 500);
        if (!originalNote || !question) return jsonResponse({ message: "Missing original_note or question" }, 400, cors);
        const thread = Array.isArray(bodyObj.thread) ? bodyObj.thread.slice(-10) : [];
        const threadText = thread.map((t, i) => `Q${i + 1}: ${t.question}\nA${i + 1}: ${t.answer}`).join("\n\n");

        const prompt = `You are helping someone think further through an idea they're journaling for their own study.

${bodyObj.title ? `Title: ${bodyObj.title}\n` : ""}Their raw note: ${originalNote}
Summary so far: ${bodyObj.summary || "(none yet)"}
Their own reflection so far: ${bodyObj.reflection || "(none yet)"}
Subject(s): ${bodyObj.subject || "(none yet)"}
${thread.length ? `\nPrevious follow-up questions in this session:\n${threadText}\n` : ""}
Their new question: ${question}

Answer thoughtfully (2-4 sentences), grounded in their own note rather than introducing an unrelated framework, and consistent with earlier answers if any.

Respond with ONLY a JSON object, no other text: { "answer": "..." }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" }
          })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { answer: text }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- Follow-up Q&A on a term-in-progress (Gemini) ----
      if (url.pathname === "/ask-followup" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI definitions aren't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const term = (bodyObj.term || "").trim().slice(0, 200);
        const question = (bodyObj.question || "").trim().slice(0, 500);
        if (!term || !question) return jsonResponse({ message: "Missing term or question" }, 400, cors);
        const thread = Array.isArray(bodyObj.thread) ? bodyObj.thread.slice(-10) : [];
        const threadText = thread.map((t, i) => `Q${i + 1}: ${t.question}\nA${i + 1}: ${t.answer}`).join("\n\n");

        const prompt = `You are helping someone deepen their understanding of a term they're saving in their personal vocabulary notes.

Term: ${term}
Definition so far: ${bodyObj.definition || "(none yet)"}
Example so far: ${bodyObj.example || "(none yet)"}
Subject(s): ${bodyObj.subject || "(none yet)"}
Their existing personal notes: ${bodyObj.existingNotes || "(none yet)"}
${thread.length ? `\nPrevious follow-up questions in this session:\n${threadText}\n` : ""}
Their new question: ${question}

Answer clearly and concisely (2-4 sentences), grounded in everything above and consistent with the earlier answers if any. Then give ONE fresh example sentence illustrating your answer.

Respond with ONLY a JSON object, no other text: { "answer": "...", "example": "..." }`;

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" }
          })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { answer: text, example: "" }; }
        return jsonResponse(parsed, 200, cors);
      }

      // ---- AI definitions (Gemini) ----
      if (url.pathname === "/define" && request.method === "POST") {
        if (!env.GEMINI_API_KEY) return jsonResponse({ message: "AI definitions aren't configured yet — add GEMINI_API_KEY to this Worker's settings." }, 501, cors);
        const bodyObj = await request.json();
        const term = (bodyObj.term || "").trim().slice(0, 200);
        if (!term) return jsonResponse({ message: "Missing term" }, 400, cors);

        let prompt;
        if (bodyObj.refreshExampleOnly) {
          const avoid = Array.isArray(bodyObj.avoidExamples) ? bodyObj.avoidExamples.filter(Boolean).slice(0, 5) : [];
          prompt = `Give ONE new, natural example sentence using the word or phrase "${term}" in its original language (followed by an English translation in parentheses if it isn't English).
It must be meaningfully different in wording and context from these already-seen examples:
${avoid.map(e => `- ${e}`).join("\n") || "(none yet)"}

Respond with ONLY a JSON object, no other text: { "example": "..." }`;
        } else {
          prompt = `You are a precise dictionary and language tutor. Define this word or phrase, which may be in any language: "${term}"

Respond with ONLY a JSON object, no other text, with exactly these keys:
{
  "language": "the language this term is in, e.g. English, Spanish, Japanese",
  "definition": "a clear, concise 1-2 sentence definition, written in English",
  "example": "one natural example sentence using the term in its original language; if not English, follow it with an English translation in parentheses",
  "pronunciation": "a short phonetic pronunciation guide if the term is not English or has non-obvious pronunciation, otherwise an empty string",
  "suggested_subjects": "an array of 2 to 4 short subject/category tags this term relates to, e.g. [\\"Logic\\", \\"Rhetoric\\"] — pick tags a person would use to organize a personal vocabulary collection, not generic ones like 'Vocabulary'"
}`;
        }

        const geminiRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" }
          })
        });
        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          return jsonResponse({ message: `Gemini error: ${errText.slice(0, 300)}` }, geminiRes.status, cors);
        }
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { parsed = { definition: text, example: "", language: "", pronunciation: "" }; }
        return jsonResponse(parsed, 200, cors);
      }

      if (url.pathname === "/" || url.pathname === "/health") {
        const study = await studyHealth(env);
        return jsonResponse(Object.assign({ ok: true, version: RELAY_VERSION, owner: OWNER, repo: REPO, branch: BRANCH, allowed: ALLOWED_PREFIXES, vaultConfigured: vaultConfigured(), definitionsConfigured: !!env.GEMINI_API_KEY, figureVersion: FIGURE_VERSION }, study), 200, cors);
      }

      return jsonResponse({ message: "Not found" }, 404, cors);
    } catch (err) {
      return jsonResponse({ message: err.message || "Relay error" }, 500, cors);
    }
  }
};
