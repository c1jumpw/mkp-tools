/*
  study.js — Study Buddy, the Study tab of My PD (loaded by index.html).

  PURPOSE
    Turns a course imported into My PD (a mypd.course/v1 package) into a study assistant:
    quizzes built from the course's own transcripts, seven question types, Practice / Exam /
    Flashcards modes, spaced review of missed questions, readiness for certification exams,
    and history and analytics over every answer.

  WHAT IT DOES
    - Study home (in the tab): Today (reviews due, streak, exam countdown), readiness and
      coverage, mastery by domain or section, weak spots, quick actions, recent attempts,
      and with Organize on: Import course and Build starter bank.
    - Full-screen sheets: New quiz (builder), the player, results, answer review, Progress
      (attempts, trends, question bank), lectures and the lecture reader, course settings.
    - Everything goes through the relay's /study/ routes (pdl-relay/study.js). Course text
      stays private in Supabase; the relay reads it to write and explain questions.

  ASSUMPTIONS AND EDGE CASES
    - index.html exposes window.MyPD = { relayFetch, organizing(), onOrganize(fn) } and calls
      window.StudyBuddy.show() / .hide() when the Study tab is chosen or left.
    - Questions, options, explanations and transcripts come from AI and captions, so they are
      only ever rendered as text (the h() helper sets textContent; nothing is parsed as HTML).
    - A quiz in progress is remembered in localStorage (pdl_study_inprogress_v1) and resumed
      after a reload. Answers are saved to the relay as they are given.
    - If the relay predates Study Buddy (/study/ answers 404) the tab says so instead of failing.
    - Percentages for certification courses are practice scores, never the exam's scaled score.

  VERSION HISTORY
    v1  2026-12-07  First version (index.html v16): home, builder, player for seven types,
                    three modes, results, review, progress and analytics, question bank,
                    lecture reader, course settings, import and starter bank.
    v2  2026-12-07  Save to Vault keeps text exactly as written: the Vault now escapes what
                    it shows (index.html v17), so the angle-bracket swap is gone.
    v3  2026-12-07  Writing new questions no longer looks stuck: requests are smaller (up to 5
                    questions) and run three at a time, the working screen moves and counts
                    seconds, Back cancels it, and when nothing comes back it says why (the
                    relay's reason) instead of "No questions match".
    v4  2026-12-08  A request that never comes back no longer stalls anything: question
                    writing (starter bank and new quizzes) gives up on a request after two
                    minutes and tries it once more. The relay itself now abandons a Gemini call
                    after 45 seconds (relay v10).
    v5  2026-12-08  The lesson behind every question. In Practice and Flashcards, the lecture
                    pill opens the lesson (its link, chapters, materials and transcript). After
                    an answer, "Watch from 3:42" opens the video at the moment the question's
                    quote is spoken: exact when the course file has caption times (cues),
                    "about" (estimated from where the quote sits in the transcript) when not.
                    Links work for Udemy, YouTube, Vimeo, plain media files, or any lesson
                    with a timeLink. Course files can add format, timeLink, chapters and
                    resources per lecture (relay v16); every link must be https.
*/
(function(){
  "use strict";

  const LS_COURSE = "pdl_study_course_v1";
  const LS_PROGRESS = "pdl_study_inprogress_v1";
  const LS_BUILDER = "pdl_study_builder_v1";
  const DAY = 86400000;
  const REVIEW_DAYS = [1, 3, 7];
  const TYPE_NAMES = { single: "Single answer", multi: "Multiple select", truefalse: "True or false", scenario: "Scenario", fill: "Fill in the blank", matching: "Matching", ordering: "Ordering" };
  const TYPE_SHORT = { single: "Single", multi: "Multi-select", truefalse: "True/false", scenario: "Scenario", fill: "Fill-in", matching: "Matching", ordering: "Ordering" };
  const ALL_TYPES = Object.keys(TYPE_NAMES);
  const MODE_NAMES = { practice: "Practice", exam: "Exam", flashcards: "Flashcards" };
  const STARTER_TYPES = ["single", "scenario", "multi", "truefalse", "fill"];

  // ======================================================================================
  // Small helpers
  // ======================================================================================

  /**
   * Builds an element. attrs: class, text (textContent), html is NOT supported on purpose,
   * on<event> handlers, style (string), dataset ({}), and any other attribute.
   * Children: nodes, strings (become text nodes), arrays, or null/false (skipped).
   */
  function h(tag, attrs, ...kids){
    const e = document.createElement(tag);
    if (attrs) for (const k of Object.keys(attrs)){
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k === "style") e.setAttribute("style", v);
      else if (k === "dataset") Object.assign(e.dataset, v);
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else if (k === "value") e.value = v;
      else if (k === "checked" || k === "disabled" || k === "selected" || k === "hidden") e[k] = !!v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    append(e, kids);
    return e;
  }
  /** Appends children (nested arrays, strings as text, skipping empties). */
  function append(e, kids){
    for (const k of kids){
      if (k === null || k === undefined || k === false) continue;
      if (Array.isArray(k)) append(e, k);
      else e.appendChild(typeof k === "string" || typeof k === "number" ? document.createTextNode(String(k)) : k);
    }
    return e;
  }
  /** Builds an SVG element (charts). */
  function s(tag, attrs, ...kids){
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    let style = "";
    if (attrs) for (const k of Object.keys(attrs)) if (attrs[k] !== null && attrs[k] !== undefined) {
      const v = attrs[k];
      if (k === "text") e.textContent = v;
      // Presentation attributes can't use CSS variables, so theme colours go in style.
      else if ((k === "fill" || k === "stroke") && String(v).includes("var(")) style += `${k}:${v};`;
      else e.setAttribute(k, v);
    }
    if (style) e.setAttribute("style", style);
    kids.forEach(k => k && e.appendChild(k));
    return e;
  }
  const pct = x => `${Math.round(x * 100)}%`;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + "s")}`;
  /** Local YYYY-MM-DD for a timestamp. */
  const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  /** "52:18" from seconds. */
  const clock = sec => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60); const r = sec % 60; return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`; };
  /** "14 min" / "1h 5m". */
  const duration = sec => { const m = Math.round((sec || 0) / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`; };
  const shortDate = t => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  /** Normalizes typed answers: lowercase, letters and digits only. */
  const norm = x => String(x || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9]+/g, " ").trim();
  /** Reads localStorage JSON safely. */
  function lsGet(key, dflt){ try{ const v = localStorage.getItem(key); return v ? JSON.parse(v) : dflt; } catch(e){ return dflt; } }
  /** Writes localStorage JSON safely. */
  function lsSet(key, v){ try{ if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch(e){ /* private mode */ } }

  /** Seeded random numbers (mulberry32), so an attempt's shuffles can be replayed in review. */
  function rng(seed){
    let a = seed >>> 0;
    return function(){
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** Fisher-Yates shuffle with a random source. */
  function shuffle(list, rand){
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  /** A small stable hash of a string (for per-question shuffle seeds). */
  function strHash(str){ let x = 2166136261; for (let i = 0; i < str.length; i++){ x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }

  /** How long a question-writing request may take (the relay's own worst case is about 95 s). */
  const WRITE_TIMEOUT_MS = 120000;

  /**
   * Calls the relay and returns JSON; errors carry .status and the relay's message.
   * opts.timeout (ms) abandons a request that hasn't finished by then: the error has status
   * 504 and .timedOut, so callers can try again instead of waiting forever.
   */
  async function api(path, opts){
    opts = opts || {};
    const init = { method: opts.method || "GET", headers: {} };
    if (opts.body !== undefined){ init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    let timer = null, timedOut = false;
    if (opts.timeout){
      const ac = new AbortController();
      init.signal = ac.signal;
      timer = setTimeout(() => { timedOut = true; ac.abort(); }, opts.timeout);
    }
    let res, text;
    try{
      res = await window.MyPD.relayFetch(path, init);
      text = await res.text();
    } catch(e){
      if (!timedOut) throw e;
      const err = new Error(`The relay didn't answer within ${Math.round(opts.timeout / 1000)} seconds.`);
      err.status = 504; err.timedOut = true;
      throw err;
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try{ data = text ? JSON.parse(text) : null; } catch(e){ data = { message: text.slice(0, 200) }; }
    if (!res.ok){
      const err = new Error((data && data.message) || `The relay answered ${res.status}.`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /** A short message at the bottom of the screen. */
  function toast(msg, kind){
    let t = document.getElementById("sbToast");
    if (!t){ t = h("div", { id: "sbToast", class: "sb-toast", role: "status", "aria-live": "polite" }); document.body.appendChild(t); }
    t.textContent = msg;
    t.className = "sb-toast show" + (kind === "bad" ? " bad" : "");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.className = "sb-toast"; }, 3800);
  }

  // ======================================================================================
  // Styles (scoped to .sb-*; colours come from index.html's theme variables)
  // ======================================================================================

  const CSS = `
  .sb-root{--ok:#6fbf8e; --ok-soft:rgba(111,191,142,0.12); --bad-soft:rgba(224,104,76,0.1);}
  body[data-theme="light"] .sb-root, body[data-theme="light"] .sb-sheet{--ok:#2f7a4f; --ok-soft:rgba(47,122,79,0.1); --bad-soft:rgba(193,74,48,0.08);}
  .sb-sheet{--ok:#6fbf8e; --ok-soft:rgba(111,191,142,0.12); --bad-soft:rgba(224,104,76,0.1);}
  .sb-root{display:flex; flex-direction:column; gap:14px; margin-bottom:24px;}
  .sb-root[hidden], .sb-root [hidden], .sb-sheet [hidden]{display:none !important;}
  .sb-card{background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:14px; display:flex; flex-direction:column; gap:10px;}
  .sb-card.accent{border-color:var(--brass-dim); background:linear-gradient(160deg, var(--brass-soft), transparent 70%), var(--panel);}
  .sb-eyebrow{font-size:10.5px; letter-spacing:.14em; text-transform:uppercase; color:var(--brass); font-weight:600;}
  .sb-title{font-family:var(--serif); font-size:22px; font-weight:500; margin:0; line-height:1.2;}
  .sb-h2{margin:0; font-size:14.5px; font-weight:700;}
  .sb-dim{color:var(--text-dim); font-size:12.5px; line-height:1.4;}
  .sb-row{display:flex; align-items:center; gap:10px;}
  .sb-row.between{justify-content:space-between;}
  .sb-wrap{display:flex; flex-wrap:wrap; gap:6px;}
  .sb-grid2{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:8px;}
  .sb-grid3{display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px;}
  .sb-btn{min-height:44px; padding:0 16px; border-radius:12px; border:1px solid var(--line); background:var(--panel); color:var(--text); font-family:var(--sans); font-size:13.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; text-align:center; text-decoration:none;}
  .sb-btn:hover{border-color:var(--brass-dim);}
  .sb-btn:focus-visible, .sb-chip:focus-visible, .sb-opt:focus-within, .sb-seg button:focus-visible{outline:2px solid var(--brass); outline-offset:2px;}
  .sb-btn.primary{background:var(--brass); border-color:var(--brass); color:#1b1611; font-weight:700;}
  body[data-theme="light"] .sb-btn.primary{color:#fff;}
  .sb-btn.soft{background:var(--brass-soft); border-color:var(--brass-dim); color:var(--brass); font-weight:700;}
  .sb-btn.danger{color:var(--err);}
  .sb-btn.small{min-height:36px; padding:0 12px; font-size:12.5px;}
  .sb-btn.block{width:100%;}
  .sb-btn[disabled]{opacity:.5; cursor:default;}
  .sb-link{background:none; border:0; padding:0; color:var(--brass); font:inherit; font-size:12.5px; font-weight:600; cursor:pointer; text-decoration:none; min-height:32px;}
  .sb-chip{min-height:36px; padding:0 12px; border-radius:18px; border:1px solid var(--line); background:var(--panel); color:var(--text); font-family:var(--sans); font-size:12.5px; cursor:pointer;}
  .sb-chip[aria-pressed="true"]{border-color:var(--brass); background:var(--brass-soft); color:var(--brass); font-weight:700;}
  .sb-seg{display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:2px; background:var(--bg-2); border:1px solid var(--line); border-radius:12px; padding:3px;}
  .sb-seg button{min-height:38px; border:0; border-radius:9px; background:transparent; color:var(--text-dim); font-family:var(--sans); font-size:13px; cursor:pointer;}
  .sb-seg button[aria-pressed="true"]{background:var(--brass-dim); color:var(--brass); font-weight:700;}
  .sb-stat{background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:10px 12px;}
  .sb-stat b{display:block; font-family:var(--serif); font-size:22px; font-weight:500;}
  .sb-stat span{font-size:11.5px; color:var(--text-dim);}
  .sb-bars{display:grid; grid-template-columns:minmax(0,1fr) 92px 38px; gap:7px 10px; align-items:center; font-size:12.5px;}
  .sb-bars .lbl{overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
  .sb-bar{height:6px; border-radius:3px; background:var(--line); overflow:hidden;}
  .sb-bar i{display:block; height:6px; border-radius:3px; background:var(--brass);}
  .sb-bar i.ok{background:var(--ok);} .sb-bar i.bad{background:var(--err);} .sb-bar i.none{background:transparent;}
  .sb-num{text-align:right; font-variant-numeric:tabular-nums; color:var(--text-dim);}
  .sb-list{display:flex; flex-direction:column; gap:6px;}
  .sb-item{display:flex; justify-content:space-between; align-items:center; gap:10px; min-height:44px; padding:8px 12px; border-radius:10px; border:1px solid var(--line); background:var(--bg-2); color:var(--text); font-family:var(--sans); font-size:13px; text-align:left; cursor:pointer; width:100%;}
  .sb-item .meta{color:var(--text-dim); font-size:11.5px; flex-shrink:0; text-align:right;}
  .sb-item .main{min-width:0; display:flex; flex-direction:column; gap:2px;}
  .sb-item .main small{color:var(--text-dim); font-size:11.5px;}
  .sb-good{color:var(--ok); font-weight:700;} .sb-badc{color:var(--err); font-weight:700;}
  .sb-note{font-size:12px; color:var(--text-dim); background:var(--bg-2); border:1px dashed var(--line); border-radius:10px; padding:10px 12px; line-height:1.45;}
  .sb-note.bad{color:var(--err); border-color:var(--err);}
  .sb-progress{height:8px; border-radius:4px; background:var(--line); overflow:hidden;}
  .sb-progress i{display:block; height:8px; background:var(--brass); transition:width .3s;}
  .sb-progress.busy i{width:35%; animation:sbSlide 1.4s ease-in-out infinite;}
  @keyframes sbSlide{0%{transform:translateX(-100%)} 100%{transform:translateX(290%)}}
  @media (prefers-reduced-motion: reduce){ .sb-progress.busy i{animation:none; width:100%; opacity:.5;} }
  .sb-sheet{position:fixed; inset:0; z-index:80; display:flex; flex-direction:column; background:var(--bg); color:var(--text); font-family:var(--sans);}
  .sb-sheet[hidden]{display:none;}
  .sb-bar-top{display:flex; align-items:center; gap:8px; padding:8px 10px; padding-top:calc(8px + env(safe-area-inset-top, 0px)); border-bottom:1px solid var(--line); background:var(--panel);}
  .sb-back{width:44px; height:44px; border:0; background:none; color:var(--brass); cursor:pointer; display:flex; align-items:center; justify-content:center; border-radius:10px; flex-shrink:0;}
  .sb-bar-title{flex:1; min-width:0; font-family:var(--serif); font-size:19px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;}
  .sb-scroll{flex:1; overflow-y:auto; -webkit-overflow-scrolling:touch;}
  .sb-body{max-width:640px; margin:0 auto; padding:16px 18px 32px; display:flex; flex-direction:column; gap:14px;}
  .sb-foot{border-top:1px solid var(--line); background:var(--bg-2); padding:10px 18px; padding-bottom:calc(10px + env(safe-area-inset-bottom, 0px));}
  .sb-foot-in{max-width:640px; margin:0 auto; display:flex; align-items:center; gap:12px;}
  .sb-check{display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:10px; align-items:center; min-height:44px; padding:6px 12px; border-bottom:1px solid var(--line); font-size:13px; cursor:pointer;}
  .sb-check:last-child{border-bottom:0;}
  .sb-check input{width:18px; height:18px; accent-color:var(--brass); margin:0;}
  .sb-checks{border:1px solid var(--line); border-radius:12px; background:var(--panel); max-height:340px; overflow-y:auto;}
  .sb-checks .grp{padding:8px 12px 4px; font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:var(--brass); font-weight:700; background:var(--bg-2); position:sticky; top:0;}
  .sb-q-stem{font-size:16.5px; line-height:1.5; margin:0; white-space:pre-wrap;}
  .sb-scenario{background:var(--bg-2); border:1px solid var(--line); border-left:3px solid var(--brass); border-radius:10px; padding:10px 12px; font-size:14px; line-height:1.5; white-space:pre-wrap;}
  .sb-opt{display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:10px; align-items:center; min-height:48px; padding:8px 12px; border-radius:11px; border:1px solid var(--line); background:var(--panel); font-size:14.5px; line-height:1.4; cursor:pointer;}
  .sb-opt input{width:18px; height:18px; accent-color:var(--brass); margin:0;}
  .sb-opt.sel{border:2px solid var(--brass); background:var(--brass-soft); padding:7px 11px;}
  .sb-opt.right{border:2px solid var(--ok); background:var(--ok-soft); padding:7px 11px;}
  .sb-opt.wrong{border:2px solid var(--err); background:var(--bad-soft); padding:7px 11px;}
  .sb-opt .tag{font-size:11px; font-weight:700;}
  .sb-input{min-height:46px; width:100%; padding:0 12px; border-radius:11px; border:1px solid var(--line); background:var(--panel); color:var(--text); font-family:var(--sans); font-size:15px;}
  .sb-input:focus{outline:2px solid var(--brass); outline-offset:1px;}
  textarea.sb-input{min-height:96px; padding:10px 12px; line-height:1.45; resize:vertical;}
  select.sb-input{font-size:14px;}
  .sb-match{display:grid; gap:6px; padding:10px 12px; border-radius:11px; border:1px solid var(--line); background:var(--panel);}
  .sb-match.right{border-color:var(--ok);} .sb-match.wrong{border-color:var(--err);}
  .sb-match .item{font-size:14px; font-weight:600;}
  .sb-order{display:grid; grid-template-columns:28px minmax(0,1fr) 44px 44px; gap:6px; align-items:center; min-height:52px; padding:4px 6px 4px 12px; border-radius:11px; border:1px solid var(--line); background:var(--panel); font-size:14px;}
  .sb-order.right{border-color:var(--ok);} .sb-order.wrong{border-color:var(--err);}
  .sb-order b{color:var(--brass); font-variant-numeric:tabular-nums;}
  .sb-order button{width:44px; height:44px; border:1px solid var(--line); background:var(--bg-2); color:var(--text); border-radius:10px; cursor:pointer; font-size:15px;}
  .sb-order button[disabled]{opacity:.35; cursor:default;}
  .sb-feedback{border-radius:12px; padding:12px 14px; display:flex; flex-direction:column; gap:8px; border:1px solid var(--line); background:var(--panel);}
  .sb-feedback.right{border-color:var(--ok); background:var(--ok-soft);}
  .sb-feedback.wrong{border-color:var(--err); background:var(--bad-soft);}
  .sb-feedback .verdict{font-weight:700; font-size:15px;}
  .sb-quote{margin:0; padding:8px 12px; border-left:3px solid var(--brass); background:var(--bg-2); border-radius:0 8px 8px 0; font-size:13px; line-height:1.45; font-style:italic;}
  .sb-explain{font-size:14px; line-height:1.5; white-space:pre-wrap;}
  .sb-cells{display:grid; grid-template-columns:repeat(10, minmax(0,1fr)); gap:4px;}
  .sb-cell{height:30px; border-radius:6px; border:1px solid var(--line); background:transparent; color:var(--text-dim); font-family:var(--sans); font-size:11px; cursor:pointer; padding:0;}
  .sb-cell.done{background:var(--brass-dim); color:var(--brass); border-color:var(--brass-dim);}
  .sb-cell.flag{border:2px solid var(--err); color:var(--text); font-weight:700;}
  .sb-cell.cur{border:2px solid var(--brass); color:var(--text); font-weight:700;}
  .sb-timer{display:flex; align-items:center; gap:6px; padding:6px 10px; border-radius:10px; border:1px solid var(--brass-dim); background:var(--brass-soft); color:var(--brass); font-weight:700; font-variant-numeric:tabular-nums; font-size:14px;}
  .sb-timer.low{border-color:var(--err); color:var(--err); background:var(--bad-soft);}
  .sb-big{font-family:var(--serif); font-size:44px; font-weight:500; line-height:1; margin:0;}
  .sb-target{position:relative; height:8px; border-radius:4px; background:var(--line);}
  .sb-target i{display:block; height:8px; border-radius:4px; background:var(--brass);}
  .sb-target b{position:absolute; top:-4px; width:2px; height:16px; background:var(--text);}
  .sb-reader p{font-size:15px; line-height:1.6; margin:0 0 12px;}
  .sb-flash{min-height:220px; border-radius:16px; border:1px solid var(--line); background:var(--panel); padding:18px; display:flex; flex-direction:column; gap:12px; justify-content:center;}
  .sb-toast{position:fixed; left:50%; bottom:calc(24px + env(safe-area-inset-bottom, 0px)); transform:translateX(-50%) translateY(20px); opacity:0; pointer-events:none; z-index:120; background:var(--text); color:var(--bg); padding:10px 16px; border-radius:12px; font-size:13px; font-weight:600; max-width:min(92vw, 460px); transition:opacity .2s, transform .2s;}
  .sb-toast.show{opacity:1; transform:translateX(-50%) translateY(0);}
  .sb-toast.bad{background:var(--err); color:#fff;}
  .sb-ring text{font-family:var(--serif);}
  .sb-hr{border:0; border-top:1px solid var(--line); margin:2px 0;}
  details.sb-more{border:1px solid var(--line); border-radius:12px; background:var(--panel);}
  details.sb-more summary{min-height:44px; padding:0 12px; display:flex; align-items:center; font-size:13px; font-weight:700; cursor:pointer; list-style:none;}
  details.sb-more summary::-webkit-details-marker{display:none;}
  details.sb-more > div{padding:0 12px 12px; display:flex; flex-direction:column; gap:10px;}
  .sb-toggle{display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:40px; font-size:13px;}
  .sb-toggle input{width:20px; height:20px; accent-color:var(--brass);}
  .sb-pill{display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:10px; background:var(--bg-2); border:1px solid var(--line); font-size:11px; color:var(--text-dim);}
  .sb-pill-btn{font:inherit; font-size:11px; font-weight:700; color:var(--brass); border-color:var(--brass-dim); cursor:pointer; min-height:26px;}
  .sb-pill-btn:hover{border-color:var(--brass);}
  .sb-pill-btn:focus-visible{outline:2px solid var(--brass); outline-offset:2px;}
  .sb-conf{display:flex; gap:6px; align-items:center; flex-wrap:wrap;}
  .sb-sr{position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;}
  `;

  // ======================================================================================
  // State
  // ======================================================================================

  const S = {
    loaded: false, loading: null, error: null, unavailable: null,
    courses: [], course: null,
    bank: [], bankById: new Map(),
    stats: { facts: [], questionStats: [], quota: {} },
    attempts: [],
    A: null            // analysis (see analyze)
  };
  let root = null;     // the tab's container (#studyRoot)

  /** The current course's lectures, flattened, with section numbers, titles and lesson links. */
  function lectures(course){
    const out = [];
    ((course && course.sections) || []).forEach(sec => (sec.lectures || []).forEach(l => {
      const lesson = lessonOf(l);
      out.push({
        number: l.number, title: l.title, section: sec.number, sectionTitle: sec.title, objective: l.objective || null,
        domain: l.domain || null, durationMin: l.durationMin || 0, url: lesson.url || null, lesson, hasText: l.transcriptStatus !== "missing"
      });
    }));
    return out;
  }

  // ======================================================================================
  // Lesson links: the original lesson behind a lecture (video, page, audio...)
  // ======================================================================================

  const LESSON_FORMATS = ["video", "audio", "page", "article", "slides", "file", "image", "live", "other"];

  /** An https link, or null. Course files are checked by the relay, but older imports weren't. */
  function safeHttps(v, max){
    if (typeof v !== "string") return null;
    const t = v.trim();
    if (t.length > (max || 500) || !/^https:\/\/[^\s<>"']+$/i.test(t)) return null;
    try{ return new URL(t).protocol === "https:" ? t : null; } catch(e){ return null; }
  }
  /** A one-line string of at most max characters. */
  const oneLine = (v, max) => (typeof v === "string" || typeof v === "number") ? String(v).replace(/\s+/g, " ").trim().slice(0, max) : "";

  /** A lecture's lesson links, cleaned the same way the relay's cleanLesson does. */
  function lessonOf(l){
    const o = {};
    const url = safeHttps(l && l.url);
    if (url) o.url = url;
    const format = oneLine(l && l.format, 20).toLowerCase();
    if (LESSON_FORMATS.includes(format)) o.format = format;
    const tl = safeHttps(l && l.timeLink, 600);
    if (tl && tl.includes("{s}")) o.timeLink = tl;
    o.chapters = (Array.isArray(l && l.chapters) ? l.chapters : []).map(c => {
      const x = { title: oneLine(c && c.title, 120) };
      if (Number.isFinite(c && c.start) && c.start >= 0) x.start = Math.floor(c.start);
      const a = oneLine(c && c.anchor, 120).replace(/^#/, "");
      if (a && /^[A-Za-z0-9_\-:.]+$/.test(a)) x.anchor = a;
      const u = safeHttps(c && c.url);
      if (u) x.url = u;
      return x;
    }).filter(c => c.title && (c.start !== undefined || c.anchor || c.url)).slice(0, 60);
    o.resources = (Array.isArray(l && l.resources) ? l.resources : []).map(r => ({
      title: oneLine(r && r.title, 120), url: safeHttps(r && r.url), note: oneLine(r && r.note, 200),
      kind: LESSON_FORMATS.includes(oneLine(r && r.kind, 20).toLowerCase()) ? oneLine(r.kind, 20).toLowerCase() : ""
    })).filter(r => r.title && r.url).slice(0, 20);
    o.timed = !!(l && l.timed === true);
    return o;
  }

  /** The kind of lesson a link is, from its format or, failing that, its address. */
  function lessonKind(lesson){
    if (lesson.format) return lesson.format;
    const u = lesson.url || "";
    if (/^https:\/\/([a-z0-9-]+\.)*(udemy\.com|youtube\.com|youtu\.be|vimeo\.com)\//i.test(u) || /\.(mp4|m4v|webm|mov)(\?|#|$)/i.test(u)) return "video";
    if (/\.(mp3|m4a|aac|ogg|wav)(\?|#|$)/i.test(u)) return "audio";
    if (/\.pdf(\?|#|$)/i.test(u)) return "file";
    return "";
  }
  /** The button text for opening a lesson ("Watch the lesson", "Read the lesson"...). */
  function lessonLabel(lesson){
    const k = lessonKind(lesson);
    return ({ video: "▶ Watch the lesson", live: "▶ Watch the lesson", audio: "🎧 Listen to the lesson", page: "📖 Read the lesson", article: "📖 Read the lesson",
      slides: "Open the slides", file: "Open the lesson file", image: "Open the figure" })[k] || "Open the lesson";
  }

  /**
   * The lesson's link at a time in seconds, or null when the link can't take one. Uses the
   * course file's timeLink when there is one, otherwise what each site understands: Udemy's
   * ?start=, YouTube's t=, Vimeo's #t= and a media file's #t= (media fragments).
   */
  function lessonAt(lesson, sec){
    if (!Number.isFinite(sec) || sec < 0) return null;
    sec = Math.floor(sec);
    if (lesson.timeLink) return safeHttps(lesson.timeLink.split("{s}").join(String(sec)), 700);
    if (!lesson.url) return null;
    let u;
    try{ u = new URL(lesson.url); } catch(e){ return null; }
    const host = u.hostname.toLowerCase();
    if (/(^|\.)udemy\.com$/.test(host)) u.searchParams.set("start", String(sec));
    else if (/(^|\.)youtube\.com$/.test(host) || host === "youtu.be") u.searchParams.set("t", `${sec}s`);
    else if (/(^|\.)vimeo\.com$/.test(host)) u.hash = `t=${sec}s`;
    else if (/\.(mp4|m4v|webm|mov|mp3|m4a|aac|ogg|wav)$/i.test(u.pathname)) u.hash = `t=${sec}`;
    else return null;
    return u.toString();
  }

  /** Text squeezed to lowercase words separated by single spaces (for finding a quote). */
  const squeeze = t => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /**
   * Where a quote starts in a squeezed text, as a character offset, or -1. Tries the whole
   * quote, then runs of 6 and 4 words from its start (captions are imperfect).
   */
  function findQuote(sq, quote){
    const words = squeeze(quote).split(" ").filter(Boolean);
    if (!words.length || !sq) return -1;
    const whole = sq.indexOf(words.join(" "));
    if (whole >= 0) return whole;
    for (const n of [6, 4]){
      for (let i = 0; i + n <= words.length; i++){
        const at = sq.indexOf(words.slice(i, i + n).join(" "));
        // Step back over the words skipped, so the position lands at the quote's start.
        if (at >= 0) return Math.max(0, at - (i ? words.slice(0, i).join(" ").length + 1 : 0));
      }
    }
    return -1;
  }

  /**
   * The moment in a lesson where a quote is spoken: { sec, exact }.
   * - With caption cues (the course file's "cues"): the cue the quote starts in, exact.
   * - Without: where the quote sits in the transcript times the lecture's length, rounded
   *   and moved back a little (an estimate, shown as "about").
   * Returns null when the quote can't be found or the lecture has no length.
   */
  function momentOf(full, quote, durationMin){
    if (!full || !quote) return null;
    if (Array.isArray(full.cues) && full.cues.length){
      const starts = [];
      let text = "";
      full.cues.forEach(c => { const t = squeeze(Array.isArray(c) ? c[1] : ""); if (!t) return; starts.push([text.length, Number(c[0]) || 0]); text += t + " "; });
      const at = findQuote(text, quote);
      if (at >= 0){
        let sec = 0;
        for (const [off, st] of starts){ if (off <= at) sec = st; else break; }
        return { sec: Math.max(0, sec - 2), exact: true };
      }
    }
    if (full.transcript && durationMin > 0){
      const sq = squeeze(full.transcript);
      const at = findQuote(sq, quote);
      if (at < 0) return null;
      const est = (at / Math.max(1, sq.length)) * durationMin * 60;
      return { sec: Math.max(0, Math.floor((est - 10) / 5) * 5), exact: false };
    }
    return null;
  }

  /** Full lectures (transcript and cues), fetched once each while the page is open. */
  const lectureCache = new Map();
  function fullLecture(n){
    const key = `${S.course.id}|${n}`;
    if (!lectureCache.has(key)){
      if (lectureCache.size > 40) lectureCache.delete(lectureCache.keys().next().value);
      const p = api(`/study/lectures/${encodeURIComponent(S.course.id)}/${n}`).then(r => r.lecture);
      p.catch(() => lectureCache.delete(key));
      lectureCache.set(key, p);
    }
    return lectureCache.get(key);
  }

  /** A link that opens outside My PD (a new tab), with nothing passed back to this page. */
  const outLink = (href, text, cls) => h("a", { class: cls || "sb-btn small", href, target: "_blank", rel: "noopener noreferrer", text });

  /**
   * The lesson links under an answer: open the lesson (then, once the lecture's text is in,
   * "Watch from 3:42" at the quote's moment), plus up to three of its materials.
   * @param {object} lec The lecture (from lectures()).
   * @param {string} quote The question's source quote, if any.
   */
  function lessonLinks(lec, quote){
    const row = h("div", { class: "sb-row sb-lesson-links", style: "flex-wrap:wrap; gap:6px" });
    if (!lec || !lec.lesson) return row;
    const L = lec.lesson;
    if (L.url){
      const a = outLink(L.url, `${lessonLabel(L)} ↗`);
      row.appendChild(a);
      // Upgrade to the quote's moment when the link can take a time.
      if (quote && lessonAt(L, 0)){
        fullLecture(lec.number).then(full => {
          const m = momentOf(full, quote, lec.durationMin);
          const href = m && lessonAt(L, m.sec);
          if (!href) return;
          a.href = href;
          const verb = lessonKind(L) === "audio" ? "🎧 Listen" : "▶ Watch";
          a.textContent = `${verb} from ${m.exact ? "" : "about "}${clock(m.sec)} ↗`;
          a.title = m.exact ? "Opens the lesson where this is said" : "Opens the lesson near where this is said (estimated from the transcript)";
        }).catch(() => {});
      }
    }
    L.resources.slice(0, 3).forEach(r => row.appendChild(outLink(r.url, `${r.title} ↗`)));
    return row;
  }
  /** The certification block, or null for courses without one. */
  const cert = c => (c && c.certification && Array.isArray(c.certification.domains) && c.certification.domains.length) ? c.certification : null;
  /** Objective titles by id. */
  function objectiveTitles(c){
    const m = new Map();
    const ce = cert(c);
    if (ce) ce.domains.forEach(d => (d.objectives || []).forEach(o => m.set(String(o.id), o.title)));
    return m;
  }

  /** Loads (or reloads) everything the tab needs for the current course. */
  async function load(force){
    if (S.loading && !force) return S.loading;
    S.loading = (async () => {
      S.error = null; S.unavailable = null;
      try{
        const { courses } = await api("/study/courses");
        S.courses = courses || [];
        const want = lsGet(LS_COURSE, null);
        S.course = S.courses.find(c => c.id === want) || S.courses[0] || null;
        if (S.course) await loadCourseData();
        S.loaded = true;
      } catch(e){
        if (e.status === 404) S.unavailable = "update";
        else if (e.status === 501) S.unavailable = "database";
        else S.error = e.message;
      } finally {
        S.loading = null;
      }
    })();
    return S.loading;
  }

  /** Loads the bank index, stats and attempts for the current course. */
  async function loadCourseData(){
    const id = S.course.id;
    const bank = [];
    let offset = 0;
    for (;;){
      const page = await api(`/study/questions?course=${encodeURIComponent(id)}&fields=index&status=active,flagged,retired&offset=${offset}`);
      bank.push(...page.questions);
      if (!page.more) break;
      offset += page.limit;
    }
    const [stats, att] = await Promise.all([
      api(`/study/stats?course=${encodeURIComponent(id)}`),
      api(`/study/attempts?course=${encodeURIComponent(id)}&limit=200`)
    ]);
    S.bank = bank;
    S.bankById = new Map(bank.map(q => [q.id, q]));
    S.stats = stats;
    S.attempts = att.attempts || [];
    S.A = analyze();
  }

  // ======================================================================================
  // Analytics (one definition each, used on every screen)
  // ======================================================================================

  /** Mastery: share correct over the last 20 answers, newer weighted more; null under 5 answers. */
  function mastery(factsDesc){
    const last = factsDesc.slice(0, 20);
    if (last.length < 5) return null;
    let w = 1, sw = 0, sc = 0;
    for (const f of last){ sc += w * (f.is_correct ? 1 : 0); sw += w; w *= 0.93; }
    return sc / sw;
  }
  /** Mastery band for colours and words. */
  const band = (m, target) => m === null ? "none" : m < 0.6 ? "bad" : m >= (target || 0.85) ? "ok" : "mid";

  /**
   * Works out everything the screens show from the answer facts, the bank and the attempts.
   * @returns {object} analysis
   */
  function analyze(){
    const c = S.course;
    const now = Date.now();
    const target = (c.target_pct || 85) / 100;
    const facts = (S.stats.facts || []).slice().sort((a, b) => a.answered_at < b.answered_at ? 1 : -1); // newest first
    const lecs = lectures(c);
    const lecByNo = new Map(lecs.map(l => [l.number, l]));
    const objTitles = objectiveTitles(c);
    const ce = cert(c);

    // Per question: answers oldest first, accuracy, last seen, and the spaced-review due date.
    const perQ = new Map();
    for (let i = facts.length - 1; i >= 0; i--){
      const f = facts[i];
      if (!perQ.has(f.question_id)) perQ.set(f.question_id, []);
      perQ.get(f.question_id).push(f);
    }
    const qinfo = new Map();
    perQ.forEach((list, qid) => {
      const right = list.filter(f => f.is_correct).length;
      let lastMiss = -1;
      list.forEach((f, i) => { if (!f.is_correct) lastMiss = i; });
      let due = null;
      if (lastMiss >= 0){
        const after = list.length - 1 - lastMiss;          // correct answers since the last miss
        if (after < REVIEW_DAYS.length) due = Date.parse(list[list.length - 1].answered_at) + REVIEW_DAYS[after] * DAY;
      }
      const last = list[list.length - 1];
      qinfo.set(qid, { n: list.length, right, acc: right / list.length, lastSeen: Date.parse(last.answered_at), lastCorrect: last.is_correct, lastConfidence: last.confidence, due });
    });
    const active = S.bank.filter(q => q.status === "active");
    const dueList = active.filter(q => { const i = qinfo.get(q.id); return i && i.due !== null && i.due <= now; });

    // Subjects: facts grouped by domain, objective, section and lecture (newest first).
    const group = key => { const m = new Map(); facts.forEach(f => { const k = f[key]; if (k === null || k === undefined) return; const kk = String(k); if (!m.has(kk)) m.set(kk, []); m.get(kk).push(f); }); return m; };
    const byDomain = group("domain"), byObjective = group("objective"), bySection = group("section"), byLecture = group("lecture");

    const domains = ce ? ce.domains.map(d => {
      const fs = byDomain.get(String(d.id)) || [];
      return { id: String(d.id), name: d.name, weight: d.weight || 0, n: fs.length, m: mastery(fs), lectures: lecs.filter(l => String(l.domain) === String(d.id)).map(l => l.number) };
    }) : [];
    const sections = ((c.sections) || []).map(sec => {
      const fs = bySection.get(String(sec.number)) || [];
      return { id: String(sec.number), name: sec.title, n: fs.length, m: mastery(fs), lectures: (sec.lectures || []).map(l => l.number) };
    });
    const objectives = [];
    byObjective.forEach((fs, id) => objectives.push({ id, name: objTitles.get(id) || `Objective ${id}`, n: fs.length, m: mastery(fs), domain: (lecs.find(l => String(l.objective) === id) || {}).domain, lectures: lecs.filter(l => String(l.objective) === id).map(l => l.number) }));

    // Weak spots: lowest mastery with at least 5 answers; ties go to the heavier domain.
    const weightOf = dom => { const d = domains.find(x => x.id === String(dom)); return d ? d.weight : 0; };
    const subjects = ce ? objectives : sections;
    const weak = subjects.filter(x => x.m !== null).sort((a, b) => (a.m - b.m) || (weightOf(b.domain) - weightOf(a.domain))).slice(0, 3).filter(x => x.m < target);

    // Coverage: lectures (with text) that have at least one answered question.
    const withText = lecs.filter(l => l.hasText);
    const covered = withText.filter(l => byLecture.has(String(l.number)));
    const coverage = withText.length ? covered.length / withText.length : 0;

    // Readiness: domain mastery weighted by exam weight (unstudied domains count as 0).
    let readiness = null;
    if (ce && facts.length >= 10){
      const tw = domains.reduce((a, d) => a + d.weight, 0) || 1;
      readiness = domains.reduce((a, d) => a + (d.m || 0) * d.weight, 0) / tw;
    }

    // Streak: consecutive days with answers, ending today (or yesterday if not yet today).
    const days = new Set(facts.map(f => dayKey(Date.parse(f.answered_at))));
    let streak = 0;
    let d = new Date(); d.setHours(12, 0, 0, 0);
    if (!days.has(dayKey(d))) d = new Date(d.getTime() - DAY);
    while (days.has(dayKey(d))){ streak++; d = new Date(d.getTime() - DAY); }
    const answeredToday = facts.filter(f => dayKey(Date.parse(f.answered_at)) === dayKey(now)).length;

    // By type: accuracy and median time; questions over twice the median are "slow".
    const byType = ALL_TYPES.map(t => {
      const fs = facts.filter(f => f.type === t);
      const times = fs.map(f => f.time_sec).filter(x => typeof x === "number").sort((a, b) => a - b);
      const median = times.length ? times[Math.floor(times.length / 2)] : null;
      return { type: t, n: fs.length, acc: fs.length ? fs.filter(f => f.is_correct).length / fs.length : null, median, slow: median ? times.filter(x => x > 2 * median).length : 0 };
    });

    const mostMissed = [];
    qinfo.forEach((i, qid) => { const q = S.bankById.get(qid); if (q && q.status === "active" && i.n >= 3) mostMissed.push({ q, info: i }); });
    mostMissed.sort((a, b) => a.info.acc - b.info.acc || b.info.n - a.info.n);
    const sureWrong = [];
    qinfo.forEach((i, qid) => { const q = S.bankById.get(qid); if (q && q.status === "active" && !i.lastCorrect && i.lastConfidence === "sure") sureWrong.push({ q, info: i }); });

    const finished = S.attempts.filter(a => a.finished_at).slice().sort((a, b) => a.finished_at < b.finished_at ? -1 : 1);
    const weekly = new Map();
    finished.forEach(a => { const t = Date.parse(a.started_at); const wk = dayKey(t - ((new Date(t).getDay() + 6) % 7) * DAY); weekly.set(wk, (weekly.get(wk) || 0) + (a.duration_sec || 0)); });
    const last4w = finished.filter(a => Date.parse(a.started_at) > now - 28 * DAY).reduce((x, a) => x + (a.duration_sec || 0), 0);

    const examDays = c.exam_date ? Math.ceil((Date.parse(c.exam_date + "T12:00:00") - now) / DAY) : null;
    const uncovered = withText.length - covered.length;

    return {
      target, facts, qinfo, dueList, domains, sections, objectives, weak, coverage, covered, withText, readiness,
      streak, answeredToday, byType, mostMissed: mostMissed.slice(0, 20), sureWrong, finished, weekly, last4w,
      examDays, uncovered, lecByNo, objTitles, byLecture, active,
      overall: facts.length ? facts.filter(f => f.is_correct).length / facts.length : null
    };
  }

  // ======================================================================================
  // Grading (same rules as the brief: exact for right/wrong, partial credit kept)
  // ======================================================================================

  /**
   * Grades a response. Returns { correct, partial, answered }.
   * @param {object} q Full question (with body).
   * @param {any} r The learner's response.
   */
  function grade(q, r){
    const b = q.body || {};
    const none = { correct: false, partial: 0, answered: false };
    switch (q.type){
      case "single": case "scenario":
        return r ? { correct: r === b.correct, partial: r === b.correct ? 1 : 0, answered: true } : none;
      case "multi": {
        if (!Array.isArray(r) || !r.length) return none;
        const C = new Set(b.correct || []);
        const hit = r.filter(x => C.has(x)).length, miss = r.length - hit;
        const exact = hit === C.size && miss === 0;
        return { correct: exact, partial: clamp((hit - miss) / C.size, 0, 1), answered: true };
      }
      case "truefalse":
        return typeof r === "boolean" ? { correct: r === b.correct, partial: r === b.correct ? 1 : 0, answered: true } : none;
      case "fill": {
        if (!r || !String(r).trim()) return none;
        const ok = (b.accepted || []).some(a => norm(a) === norm(r));
        return { correct: ok, partial: ok ? 1 : 0, answered: true };
      }
      case "matching": {
        if (!r || typeof r !== "object") return none;
        const items = b.items || [];
        const filled = items.filter(i => r[i.id]).length;
        if (!filled) return none;
        const good = items.filter(i => r[i.id] === (b.correct || {})[i.id]).length;
        return { correct: good === items.length, partial: items.length ? good / items.length : 0, answered: filled === items.length };
      }
      case "ordering": {
        if (!Array.isArray(r) || !r.length) return none;
        const key = b.correct || (b.steps || []).map(x => x.id);
        const good = r.filter((id, i) => key[i] === id).length;
        return { correct: good === key.length, partial: key.length ? good / key.length : 0, answered: true };
      }
    }
    return none;
  }

  /** The correct answer in words (for feedback, review, flashcards and the Vault). */
  function answerText(q){
    const b = q.body || {};
    const opt = id => ((b.options || []).find(o => o.id === id) || {}).text || "";
    switch (q.type){
      case "single": case "scenario": return opt(b.correct);
      case "multi": return (b.correct || []).map(opt).join("; ");
      case "truefalse": return b.correct ? "True" : "False";
      case "fill": return (b.accepted || []).join(" / ");
      case "matching": return (b.items || []).map(i => `${i.text} → ${((b.matches || []).find(m => m.id === (b.correct || {})[i.id]) || {}).text || ""}`).join("; ");
      case "ordering": return (b.steps || []).map((x, i) => `${i + 1}. ${x.text}`).join("  ");
    }
    return "";
  }
  /** The learner's response in words. */
  function responseText(q, r){
    const b = q.body || {};
    if (r === null || r === undefined) return "No answer";
    const opt = id => ((b.options || []).find(o => o.id === id) || {}).text || id;
    switch (q.type){
      case "single": case "scenario": return opt(r);
      case "multi": return (r || []).map(opt).join("; ");
      case "truefalse": return r ? "True" : "False";
      case "fill": return String(r);
      case "matching": return (b.items || []).map(i => `${i.text} → ${((b.matches || []).find(m => m.id === r[i.id]) || {}).text || "—"}`).join("; ");
      case "ordering": return (r || []).map((id, i) => `${i + 1}. ${((b.steps || []).find(x => x.id === id) || {}).text || id}`).join("  ");
    }
    if (r && typeof r === "object" && "knew" in r) return r.knew ? "Knew it" : "Didn't know it";
    return String(r);
  }

  // ======================================================================================
  // Sheets: full-screen screens with a back button, stacked
  // ======================================================================================

  let sheetEl = null;
  const stack = [];   // [{ title, render, onLeave }]

  /** Creates the sheet element once. */
  function ensureSheet(){
    if (sheetEl) return sheetEl;
    sheetEl = h("div", { class: "sb-sheet", id: "studySheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sbSheetTitle", hidden: true });
    document.body.appendChild(sheetEl);
    window.addEventListener("popstate", () => {
      if (ignorePops > 0){ ignorePops--; return; }   // our own history.back()/go()
      if (spare > 0){ spare--; return; }               // an entry no screen uses any more
      if (stack.length) pop(true);
    });
    return sheetEl;
  }
  // History entries mirror the screen stack so a phone's back gesture closes a screen.
  let ignorePops = 0;  // popstate events we caused ourselves
  let spare = 0;       // history entries left behind by screens removed without going back

  /**
   * Opens a screen on top of the stack.
   * @param {string} title Bar title.
   * @param {(body: HTMLElement, ctx: object) => void} render Fills the screen.
   * @param {{onLeave?: Function, bare?: boolean}} [opts] bare: the screen draws its own bar.
   */
  function push(title, render, opts){
    ensureSheet();
    const entry = Object.assign({ title, render }, opts || {});
    stack.push(entry);
    try{
      if (spare > 0){ spare--; history.replaceState({ studyDepth: stack.length }, ""); }
      else history.pushState({ studyDepth: stack.length }, "");
    } catch(e){}
    paintTop();
  }
  /** Replaces the top screen (no new history entry). */
  function replace(title, render, opts){
    if (!stack.length) return push(title, render, opts);
    const old = stack.pop();
    if (old.onLeave) old.onLeave();
    stack.push(Object.assign({ title, render }, opts || {}));
    paintTop();
  }
  /** Closes the top screen. fromHistory: the browser's back already moved history. */
  function pop(fromHistory){
    const old = stack.pop();
    if (old && old.onLeave) old.onLeave();
    if (!fromHistory){ try{ ignorePops++; history.back(); } catch(e){ ignorePops--; } }
    if (stack.length) paintTop();
    else { sheetEl.hidden = true; sheetEl.replaceChildren(); document.body.style.overflow = ""; renderHome(); }
  }
  /** Closes every screen. */
  function closeAll(){
    const n = stack.length;
    while (stack.length){ const o = stack.pop(); if (o.onLeave) o.onLeave(); }
    if (n + spare){ try{ ignorePops++; history.go(-(n + spare)); } catch(e){ ignorePops--; } spare = 0; }
    if (sheetEl){ sheetEl.hidden = true; sheetEl.replaceChildren(); }
    document.body.style.overflow = "";
    renderHome();
  }
  /**
   * Draws the top screen. keep: a redraw of the same screen, so the scroll position and
   * the focused control (matched by tag, label and text) are kept.
   */
  function paintTop(keep){
    const top = stack[stack.length - 1];
    const oldScroll = keep && sheetEl.querySelector(".sb-scroll") ? sheetEl.querySelector(".sb-scroll").scrollTop : 0;
    const a = keep ? document.activeElement : null;
    const focusKey = a && sheetEl.contains(a) ? [a.tagName, a.getAttribute("aria-label"), a.textContent].join("|") : null;
    sheetEl.hidden = false;
    document.body.style.overflow = "hidden";
    sheetEl.replaceChildren();
    const body = h("div", { class: "sb-body" });
    const scroll = h("div", { class: "sb-scroll" }, body);
    if (!top.bare){
      sheetEl.appendChild(h("div", { class: "sb-bar-top" },
        h("button", { class: "sb-back", type: "button", "aria-label": "Back", onclick: () => pop() }, backIcon()),
        h("div", { class: "sb-bar-title", id: "sbSheetTitle", text: top.title })));
    }
    sheetEl.appendChild(scroll);
    top.render(body, { sheet: sheetEl, scroll, repaint: k => paintTop(k !== false) });
    scroll.scrollTop = oldScroll;
    let target = null;
    if (focusKey) target = Array.from(sheetEl.querySelectorAll("button, input, select, textarea, a")).find(x => [x.tagName, x.getAttribute("aria-label"), x.textContent].join("|") === focusKey);
    if (!target && !keep) target = sheetEl.querySelector(".sb-back, button, [href], input, select");
    if (target) target.focus({ preventScroll: true });
  }
  /** A chevron for back buttons. */
  function backIcon(){
    return s("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "aria-hidden": "true" }, s("path", { d: "M15 6l-6 6 6 6" }));
  }

  /** A row of toggle chips. onPick(value) on click; selected(value) → bool. */
  function chips(values, label, selected, onPick, opts){
    return h("div", { class: "sb-wrap", role: "group", "aria-label": opts && opts.aria || null },
      values.map(v => h("button", { class: "sb-chip", type: "button", "aria-pressed": selected(v) ? "true" : "false", onclick: () => onPick(v), text: label(v) })));
  }
  /** A segmented control (one choice). */
  function seg(values, label, current, onPick, aria){
    return h("div", { class: "sb-seg", role: "group", "aria-label": aria || null },
      values.map(v => h("button", { type: "button", "aria-pressed": v === current ? "true" : "false", onclick: () => onPick(v), text: label(v) })));
  }

  // ======================================================================================
  // Home (the tab)
  // ======================================================================================

  /** Shows the tab and loads data the first time. */
  async function show(){
    root = document.getElementById("studyRoot");
    if (!root) return;
    root.hidden = false;
    if (!S.loaded && !S.loading){
      root.replaceChildren(h("div", { class: "loading", text: "Loading Study Buddy…" }));
      await load();
    }
    renderHome();
  }
  /** Hides the tab. */
  function hide(){ if (root) root.hidden = true; }

  /** Redraws the home screen from state. */
  function renderHome(){
    if (!root || root.hidden) return;
    root.replaceChildren();
    if (S.unavailable === "update"){
      root.appendChild(h("div", { class: "sb-card" }, h("h2", { class: "sb-h2", text: "Study Buddy needs the relay update" }),
        h("p", { class: "sb-dim", text: "This relay doesn't have Study Buddy's routes yet. Run the pdl-relay workflow in GitHub (Actions → pdl-relay → Run workflow), then reload." })));
      return;
    }
    if (S.unavailable === "database"){
      root.appendChild(h("div", { class: "sb-card" }, h("h2", { class: "sb-h2", text: "Study Buddy needs its database" }),
        h("p", { class: "sb-dim", text: "The relay has no Supabase settings, so there's nowhere to keep courses and quiz history." })));
      return;
    }
    if (S.error){
      root.appendChild(h("div", { class: "sb-card" }, h("h2", { class: "sb-h2", text: "Couldn't load Study Buddy" }),
        h("p", { class: "sb-dim", text: S.error }),
        h("button", { class: "sb-btn soft", type: "button", onclick: () => { S.loaded = false; show(); }, text: "Try again" })));
      return;
    }
    if (!S.course){
      root.appendChild(h("div", { class: "sb-card accent" },
        h("div", { class: "sb-eyebrow", text: "Study Buddy" }),
        h("h2", { class: "sb-title", text: "Quizzes from your courses" }),
        h("p", { class: "sb-dim", text: "Import a course and Study Buddy writes practice questions from its own lectures, tracks what you get wrong, and brings it back until it sticks." }),
        window.MyPD.organizing()
          ? h("button", { class: "sb-btn primary", type: "button", onclick: openImport, text: "Import a course" })
          : h("p", { class: "sb-note", text: "No course yet. An admin imports courses with Organize on." })));
      return;
    }
    const c = S.course, A = S.A;
    const progress = lsGet(LS_PROGRESS, null);
    const ce = cert(c);

    // Course header and switcher.
    root.appendChild(h("div", { class: "sb-row between" },
      h("div", { style: "min-width:0" },
        h("div", { class: "sb-eyebrow", text: ce ? `${ce.name}${ce.exam ? " · " + ce.exam : ""}` : (c.provider || "Course") }),
        h("h2", { class: "sb-title", text: c.title })),
      S.courses.length > 1 ? h("select", { class: "sb-input", style: "width:auto; min-height:40px; max-width:44%", "aria-label": "Course", onchange: async e => { lsSet(LS_COURSE, e.target.value); S.course = S.courses.find(x => x.id === e.target.value); root.replaceChildren(h("div", { class: "loading", text: "Loading…" })); try{ await loadCourseData(); } catch(err){ S.error = err.message; } renderHome(); } },
        S.courses.map(x => h("option", { value: x.id, selected: x.id === c.id, text: x.title }))) : null));

    if (progress && progress.courseId === c.id){
      root.appendChild(h("div", { class: "sb-card accent" },
        h("div", { class: "sb-row between" },
          h("div", null, h("div", { class: "sb-eyebrow", text: "Quiz in progress" }),
            h("div", { style: "font-weight:700; margin-top:3px", text: `${progress.title || "Quiz"} · ${MODE_NAMES[progress.mode]}` }),
            h("div", { class: "sb-dim", text: `${Object.keys(progress.responses || {}).length} of ${progress.total} answered` })),
          h("button", { class: "sb-btn primary", type: "button", onclick: () => resumeAttempt(progress), text: "Resume" }))));
    }

    // Today.
    const due = A.dueList.length;
    const todayBits = [];
    if (A.streak) todayBits.push(`${plural(A.streak, "day")} in a row`);
    if (A.answeredToday) todayBits.push(`${A.answeredToday} answered today`);
    if (A.examDays !== null) todayBits.push(A.examDays > 0 ? `exam in ${plural(A.examDays, "day")}` : A.examDays === 0 ? "exam today" : "exam date passed");
    root.appendChild(h("section", { class: "sb-card accent", "aria-label": "Today" },
      h("div", { class: "sb-eyebrow", text: "Today" }),
      h("div", { class: "sb-row between" },
        h("div", null,
          h("div", { style: "font-family:var(--serif); font-size:26px", text: due ? `${due} review${due === 1 ? "" : "s"} due` : S.bank.length ? "You're up to date" : "No questions yet" }),
          h("div", { class: "sb-dim", text: todayBits.join(" · ") || (S.bank.length ? "Missed questions come back after 1, 3 and 7 days." : "Build the starter bank, or start a quiz and Study Buddy writes questions as you go.") })),
        h("button", { class: "sb-btn primary", type: "button", onclick: () => due ? startPreset("due") : startPreset("quick"), text: due ? "Start" : "Quick 10" })),
      A.examDays !== null && A.examDays > 0 && A.uncovered > 0
        ? h("div", { class: "sb-dim", text: `${A.uncovered} lectures not practised yet: about ${Math.max(1, Math.ceil(A.uncovered / A.examDays))} a day to cover them before the exam.` }) : null));

    // Readiness (certification courses) and mastery.
    if (ce){
      const ring = readinessRing(A.readiness, A.target);
      root.appendChild(h("section", { class: "sb-card", "aria-label": "Readiness" },
        h("div", { class: "sb-row", style: "gap:14px; align-items:center" }, ring,
          h("div", { style: "flex:1; min-width:0; display:flex; flex-direction:column; gap:4px" },
            h("h3", { class: "sb-h2", text: "Readiness estimate" }),
            h("div", { class: "sb-dim", text: A.readiness === null ? "Answer 10 questions to see an estimate." : `From practice, weighted by the exam's domains. Coverage: ${pct(A.coverage)} of lectures practised.` }),
            h("div", { class: "sb-dim", style: "font-size:11.5px", text: `Not an exam score. ${ce.passingScore ? `The exam passes at ${ce.passingScore} on a ${ce.scale || "100-900"} scale.` : ""}` }))),
        masteryBars(A.domains.map(d => ({ label: `${d.id} · ${d.name}`, m: d.m, n: d.n, onclick: () => openBuilder({ subjects: { by: "domain", ids: [d.id] } }) })), A.target)));
    } else {
      root.appendChild(h("section", { class: "sb-card", "aria-label": "Mastery by section" },
        h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: "Mastery by section" }), h("span", { class: "sb-dim", text: `Coverage ${pct(A.coverage)}` })),
        masteryBars(A.sections.map(x => ({ label: x.name, m: x.m, n: x.n, onclick: () => openBuilder({ subjects: { by: "section", ids: [x.id] } }) })), A.target)));
    }

    // Weak spots.
    if (A.weak.length){
      root.appendChild(h("section", { class: "sb-card", "aria-label": "Weak spots" },
        h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: "Weak spots" }),
          h("button", { class: "sb-link", type: "button", onclick: () => startPreset("weak"), text: "Practice all" })),
        h("div", { class: "sb-list" }, A.weak.map(w => h("button", { class: "sb-item", type: "button", onclick: () => startQuick({ lectures: w.lectures, count: 10, title: `Weak spot: ${w.id} ${w.name}` }) },
          h("span", { class: "main" }, h("span", { text: ce ? `${w.id} · ${w.name}` : w.name }), h("small", { text: `${w.n} answers` })),
          h("span", { class: "sb-badc", text: pct(w.m) }))))));
    }

    // Quick actions.
    const missedLast = lastMissedIds();
    root.appendChild(h("section", { class: "sb-grid2", "aria-label": "Quick actions" },
      h("button", { class: "sb-btn soft", type: "button", onclick: () => startPreset("quick"), text: "⚡ Quick 10" }),
      h("button", { class: "sb-btn soft", type: "button", onclick: () => openBuilder(), text: "＋ New quiz" }),
      ce ? h("button", { class: "sb-btn soft", type: "button", onclick: () => startPreset("exam"), text: "⏱ Exam simulation" }) : null,
      missedLast.length ? h("button", { class: "sb-btn soft", type: "button", onclick: () => startPreset("missed"), text: `↻ Retry missed (${missedLast.length})` }) : null));

    // Recent attempts.
    const recent = S.attempts.filter(a => a.finished_at).slice(0, 5);
    root.appendChild(h("section", { class: "sb-card", "aria-label": "Recent quizzes" },
      h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: "Recent quizzes" }),
        h("button", { class: "sb-link", type: "button", onclick: () => openProgress("attempts"), text: "History" })),
      recent.length ? h("div", { class: "sb-list" }, recent.map(attemptRow)) : h("p", { class: "sb-dim", style: "margin:0", text: "Finished quizzes show here." })));

    // More.
    root.appendChild(h("div", { class: "sb-grid3" },
      h("button", { class: "sb-btn", type: "button", onclick: () => openProgress("trends"), text: "📈 Progress" }),
      h("button", { class: "sb-btn", type: "button", onclick: () => openProgress("bank"), text: `🗂 Bank · ${A.active.length}` }),
      h("button", { class: "sb-btn", type: "button", onclick: openLectures, text: "📄 Lectures" })));
    root.appendChild(h("div", { class: "sb-row between" },
      h("span", { class: "sb-dim", text: `Target ${c.target_pct}%${c.exam_date ? ` · exam ${shortDate(c.exam_date + "T12:00:00")}` : ""}` }),
      h("button", { class: "sb-link", type: "button", onclick: openSettings, text: "Course settings" })));

    if (window.MyPD.organizing()) root.appendChild(toolsCard());
  }

  /** The readiness ring (SVG). */
  function readinessRing(r, target){
    const R = 30, C = 2 * Math.PI * R;
    const v = r === null ? 0 : r;
    return s("svg", { class: "sb-ring", width: 78, height: 78, viewBox: "0 0 78 78", role: "img", "aria-label": r === null ? "Readiness: not enough answers yet" : `Readiness estimate ${Math.round(v * 100)} percent` },
      s("circle", { cx: 39, cy: 39, r: R, fill: "none", stroke: "var(--line)", "stroke-width": 7 }),
      s("circle", { cx: 39, cy: 39, r: R, fill: "none", stroke: v >= target ? "var(--ok)" : "var(--brass)", "stroke-width": 7, "stroke-linecap": "round", "stroke-dasharray": `${C * v} ${C}`, transform: "rotate(-90 39 39)" }),
      s("text", { x: 39, y: 45, "text-anchor": "middle", "font-size": 19, fill: "var(--text)", text: r === null ? "–" : `${Math.round(v * 100)}%` }));
  }

  /** Labelled mastery bars; rows can be tapped to practise that subject. */
  function masteryBars(rows, target){
    return h("div", { class: "sb-bars" }, rows.map(r => {
      const b = band(r.m, target);
      return [
        h("button", { class: "lbl sb-link", style: "color:var(--text); font-weight:500; text-align:left; font-size:12.5px; min-height:28px", type: "button", onclick: r.onclick, text: r.label, title: r.label }),
        h("div", { class: "sb-bar", "aria-hidden": "true" }, h("i", { class: b === "ok" ? "ok" : b === "bad" ? "bad" : b === "none" ? "none" : "", style: `width:${r.m === null ? 0 : Math.round(r.m * 100)}%` })),
        h("span", { class: "sb-num", text: r.m === null ? (r.n ? `${r.n}/5` : "–") : pct(r.m), title: r.m === null ? "Shown after 5 answers" : null })
      ];
    }));
  }

  /** One attempt as a list row (opens its review). */
  function attemptRow(a){
    const z = a.quiz || {};
    return h("button", { class: "sb-item", type: "button", onclick: () => openReview(a.id) },
      h("span", { class: "main" }, h("span", { text: z.title || "Quiz" }), h("small", { text: `${MODE_NAMES[a.mode]} · ${shortDate(a.started_at)} · ${duration(a.duration_sec)}` })),
      h("span", { class: Number(a.score_pct) >= (S.course.target_pct || 85) ? "sb-good" : "", text: a.total ? `${a.correct}/${a.total} · ${Math.round(Number(a.score_pct))}%` : "—" }));
  }

  /** Question ids missed in the most recent finished attempt. */
  function lastMissedIds(){
    const last = S.attempts.find(a => a.finished_at && a.mode !== "flashcards");
    if (!last) return [];
    const ids = new Set(S.A.facts.filter(f => f.attempt_id === last.id && !f.is_correct).map(f => f.question_id));
    return Array.from(ids).filter(id => { const q = S.bankById.get(id); return q && q.status === "active"; });
  }

  // ======================================================================================
  // Building quizzes
  // ======================================================================================

  /** Default builder settings. */
  function defaultConfig(){
    return { subjects: { by: cert(S.course) ? "domain" : "section", ids: [] }, count: 10, types: ["single", "scenario"], difficulty: "mixed",
      source: "mix", mode: "practice", timer: "off", minutes: 15, shuffleQ: true, shuffleO: true, onlyMissed: false, onlyUnseen: false, preset: null };
  }

  /** Lecture numbers chosen by a config's subjects (all lectures with text when none chosen). */
  function lecturesFor(cfg){
    const lecs = lectures(S.course).filter(l => l.hasText);
    const ids = (cfg.subjects && cfg.subjects.ids) || [];
    if (!ids.length) return lecs.map(l => l.number);
    const by = cfg.subjects.by;
    return lecs.filter(l => by === "domain" ? ids.includes(String(l.domain)) : by === "section" ? ids.includes(String(l.section)) : by === "objective" ? ids.includes(String(l.objective)) : ids.includes(String(l.number))).map(l => l.number);
  }

  /**
   * Ranks bank questions: unseen first, then least recently seen, then most missed, spread
   * round-robin across lectures so one long lecture doesn't fill the quiz.
   */
  function rankPool(pool, rand){
    const qi = S.A.qinfo;
    const keyed = shuffle(pool, rand).map(q => ({ q, i: qi.get(q.id) }));
    keyed.sort((a, b) => {
      if (!a.i !== !b.i) return a.i ? 1 : -1;                // unseen first
      if (!a.i) return 0;
      if (a.i.lastSeen !== b.i.lastSeen) return a.i.lastSeen - b.i.lastSeen;
      return a.i.acc - b.i.acc;
    });
    // Round-robin by lecture within the ranked order.
    const buckets = new Map();
    keyed.forEach(k => { if (!buckets.has(k.q.lecture)) buckets.set(k.q.lecture, []); buckets.get(k.q.lecture).push(k.q); });
    const order = Array.from(buckets.values());
    const out = [];
    for (let round = 0; out.length < keyed.length; round++){
      order.forEach(list => { if (list[round]) out.push(list[round]); });
    }
    return out;
  }

  /**
   * Asks the relay for new questions, a batch at a time (two at once), spread over the
   * given lectures. Returns the saved questions; stops early on the daily limit.
   */
  async function generateFor(lectureNos, count, types, difficulty, onProgress, origin, isCancelled){
    // Small requests (each is one Gemini call) finish sooner and show progress as they land.
    const per = 5;
    const batches = [];
    // Prefer lectures with fewer questions so new ones fill the gaps.
    const counts = new Map();
    S.bank.forEach(q => counts.set(q.lecture, (counts.get(q.lecture) || 0) + 1));
    const ordered = shuffle(lectureNos, Math.random).sort((a, b) => (counts.get(a) || 0) - (counts.get(b) || 0));
    let left = count, cursor = 0;
    while (left > 0){
      const n = Math.min(per, left);
      const k = Math.min(ordered.length, Math.max(1, Math.min(6, n)));
      const lecs = [];
      for (let i = 0; i < k; i++) lecs.push(ordered[(cursor + i) % ordered.length]);
      cursor += k;
      // Each batch gets the types in a rotated order (and no more types than questions), so a
      // quiz asking for all seven types gets all seven across its batches.
      const shift = (batches.length * per) % types.length;
      const rotated = types.slice(shift).concat(types.slice(0, shift));
      batches.push({ lectures: Array.from(new Set(lecs)), count: n, types: rotated.slice(0, Math.max(1, Math.min(types.length, n))) });
      left -= n;
    }
    const saved = [];
    const reasons = [];
    let done = 0, stop = null;
    const run = async b => {
      if (stop || (isCancelled && isCancelled())) return;
      // A batch that times out (or hits a gateway error) gets one more try before it counts as failed.
      for (let attempt = 0; attempt < 2; attempt++){
        try{
          const out = await api("/study/generate", { method: "POST", timeout: WRITE_TIMEOUT_MS, body: { course: S.course.id, lectures: b.lectures, count: b.count, types: b.types, difficulty, origin: origin || "generated" } });
          saved.push(...(out.questions || []));
          if (!(out.questions || []).length && (out.errors || []).length) reasons.push(out.errors[0]);
          const qk = S.stats.quota && S.stats.quota.generate;
          if (qk) qk.used += b.count;   // the relay counts what was asked for
          break;
        } catch(e){
          if (attempt === 0 && (e.status === 504 || e.status === 502) && !(isCancelled && isCancelled())) continue;
          if (e.status === 429) stop = e.message;
          else if (!stop) stop = e.message;
          break;
        }
      }
      done++;
      if (onProgress) onProgress(saved.length, count, done, batches.length);
    };
    for (let i = 0; i < batches.length; i += 3) await Promise.all(batches.slice(i, i + 3).map(run));
    saved.forEach(q => { const idx = indexOf(q); S.bank.push(idx); S.bankById.set(idx.id, idx); });
    // Nothing usable and no error: pass on the relay's reason (e.g. a question that failed its checks).
    if (!saved.length && !stop && reasons.length) stop = `Study Buddy couldn't write usable questions this time (${reasons[0]}). Try again.`;
    return { saved, stop };
  }

  /** A full question reduced to the bank index shape. */
  function indexOf(q){
    return { id: q.id, section: q.section, lecture: q.lecture, objective: q.objective, domain: q.domain, type: q.type, difficulty: q.difficulty, status: q.status, origin: q.origin, parent_id: q.parent_id, created_at: q.created_at, stem: q.body && q.body.stem };
  }

  /**
   * Picks questions for a config (and writes new ones when the source allows), then saves
   * the quiz, starts an attempt and opens the player.
   * @param {object} cfg Builder config.
   * @param {object} [fixed] { ids: [...] } to use exactly these questions.
   */
  async function buildAndStart(cfg, fixed){
    const busy = busyScreen("Building your quiz…");
    try{
      const seed = Math.floor(Math.random() * 2147483647);
      const rand = rng(seed);
      let ids;
      let why = null;   // the relay's reason when new questions didn't come back
      if (fixed && fixed.ids){
        ids = cfg.shuffleQ ? shuffle(fixed.ids, rand) : fixed.ids.slice();
      } else {
        const lecs = new Set(fixed && fixed.lectures ? fixed.lectures : lecturesFor(cfg));
        const types = cfg.types.length ? cfg.types : ALL_TYPES;
        let pool = S.A.active.filter(q => lecs.has(q.lecture) && types.includes(q.type) && (cfg.difficulty === "mixed" || q.difficulty === cfg.difficulty));
        const qi = S.A.qinfo;
        if (cfg.onlyMissed) pool = pool.filter(q => qi.get(q.id) && !qi.get(q.id).lastCorrect);
        if (cfg.onlyUnseen) pool = pool.filter(q => !qi.get(q.id));
        const ranked = rankPool(pool, rand);
        const unseen = ranked.filter(q => !qi.get(q.id));
        let chosen;
        if (cfg.source === "bank") chosen = ranked.slice(0, cfg.count);
        else if (cfg.source === "ai") chosen = [];
        else chosen = unseen.slice(0, cfg.count);
        const gap = cfg.count - chosen.length;
        if (gap > 0 && cfg.source !== "bank" && !cfg.onlyMissed){
          busy.say(`Writing ${plural(gap, "new question")} from the lectures…`);
          busy.tick();
          const { saved, stop } = await generateFor(Array.from(lecs), gap, types, cfg.difficulty, (n, total) => busy.say(`Writing new questions… ${n} of ${total} ready`), cfg.preset === "regenerated" ? "regenerated" : "generated", busy.cancelled);
          if (busy.cancelled()) return;
          chosen = chosen.concat(saved.map(indexOf));
          why = stop;
        }
        if (chosen.length < cfg.count){
          const have = new Set(chosen.map(q => q.id));
          chosen = chosen.concat(ranked.filter(q => !have.has(q.id)).slice(0, cfg.count - chosen.length));
        }
        ids = chosen.slice(0, cfg.count).map(q => q.id);
        if (cfg.shuffleQ) ids = shuffle(ids, rand);
      }
      if (busy.cancelled()) return;
      if (!ids.length){
        busy.close();
        toast(why || "No questions match. Try more subjects or types, or let Study Buddy write new ones.", "bad");
        return;
      }
      if (why) toast(why, "bad");
      busy.say("Saving the quiz…");
      const title = cfg.title || quizTitle(cfg);
      const { quiz, questions } = await api("/study/quizzes", { method: "POST", body: { course: S.course.id, title, origin: cfg.preset || "builder", config: Object.assign({}, cfg, { title }), question_ids: ids, seed } });
      const { attempt } = await api("/study/attempts", { method: "POST", body: { quiz_id: quiz.id, mode: cfg.mode } });
      if (busy.cancelled()) return;
      busy.close(true);
      openPlayer({ attempt, quiz, questions, answers: [] });
    } catch(e){
      if (busy.cancelled()) return;
      busy.close();
      toast(e.message, "bad");
    }
  }

  /** A readable quiz title from a config. */
  function quizTitle(cfg){
    const ids = (cfg.subjects && cfg.subjects.ids) || [];
    const by = cfg.subjects && cfg.subjects.by;
    let what = "All subjects";
    if (ids.length){
      const names = { domain: "Domain", section: "Section", objective: "Objective", lecture: "Lecture" };
      what = ids.length === 1 ? `${names[by] || ""} ${ids[0]}`.trim() : `${names[by] || ""}s ${ids.slice(0, 3).join(", ")}${ids.length > 3 ? "…" : ""}`;
    }
    return `${cfg.count} questions · ${what}`;
  }

  /** A covering "working…" screen with a message. */
  function busyScreen(msg){
    let said = msg;
    let lineEl = null, timeEl = null, timer = null, cancelled = false, closed = false;
    const started = Date.now();
    push("Working", body => {
      lineEl = h("p", { class: "sb-dim", role: "status", "aria-live": "polite", style: "margin:0", text: said });
      timeEl = h("p", { class: "sb-dim", style: "margin:0; font-size:11.5px", hidden: true });
      body.appendChild(h("div", { class: "sb-card", style: "margin-top:20vh; align-items:center; text-align:center" },
        h("div", { class: "sb-progress busy", style: "width:100%", "aria-hidden": "true" }, h("i")), lineEl, timeEl,
        h("p", { class: "sb-dim", style: "margin:0; font-size:11.5px", text: "Back cancels." })));
    }, { bare: false, onLeave: () => { clearInterval(timer); if (!closed) cancelled = true; } });
    return {
      say(m){ said = m; if (lineEl) lineEl.textContent = m; },
      /** Shows seconds so far (writing questions takes a while). */
      tick(){
        clearInterval(timer);
        timer = setInterval(() => {
          if (!timeEl) return;
          const sec = Math.round((Date.now() - started) / 1000);
          timeEl.hidden = sec < 3;
          timeEl.textContent = `${sec}s · new questions usually take 10–40 seconds`;
        }, 1000);
      },
      /** True once the person pressed Back: the caller stops and opens nothing. */
      cancelled(){ return cancelled; },
      close(keepHistory){
        closed = true;
        clearInterval(timer);
        if (!stack.length || stack[stack.length - 1].title !== "Working") return;
        // keepHistory: the next screen reuses this history entry (see spare).
        if (keepHistory){ stack.pop(); spare++; } else pop();
      }
    };
  }

  /** Quick starts from home: due reviews, quick 10, exam simulation, retry missed, weak spots. */
  function startPreset(kind){
    const base = defaultConfig();
    const A = S.A;
    if (kind === "due"){
      const ids = A.dueList.slice(0, 30).map(q => q.id);
      return buildAndStart(Object.assign(base, { preset: "due", title: `Reviews · ${ids.length} due`, count: ids.length, source: "bank" }), { ids });
    }
    if (kind === "missed"){
      const ids = lastMissedIds();
      return buildAndStart(Object.assign(base, { preset: "retry", title: `Retry missed · ${ids.length}`, count: ids.length, source: "bank" }), { ids });
    }
    if (kind === "weak"){
      const lecs = Array.from(new Set(A.weak.flatMap(w => w.lectures)));
      return buildAndStart(Object.assign(base, { preset: "weak", title: "Weak spots", count: 10, types: ALL_TYPES }), { lectures: lecs.length ? lecs : undefined });
    }
    if (kind === "exam") return startExamSim();
    // Quick 10: all subjects, the common types, mix.
    return buildAndStart(Object.assign(base, { preset: "quick", title: "Quick 10", count: 10, types: ["single", "scenario", "multi", "truefalse"] }));
  }

  /** Starts a short practice on given lectures (weak spot rows, the reader's Quiz me). */
  function startQuick(o){
    const cfg = Object.assign(defaultConfig(), { preset: "quick", title: o.title, count: o.count || 10, types: o.types || ["single", "scenario", "multi", "truefalse", "fill"] });
    return buildAndStart(cfg, { lectures: o.lectures });
  }

  /**
   * Exam simulation: the exam's question count and minutes, drawn across domains in
   * proportion to their weights, from the bank (no waiting for AI).
   */
  async function startExamSim(){
    const ce = cert(S.course);
    const total = ce.maxQuestions || 90;
    const minutes = ce.minutes || 90;
    const seed = Math.floor(Math.random() * 2147483647);
    const rand = rng(seed);
    const tw = ce.domains.reduce((a, d) => a + (d.weight || 0), 0) || 1;
    const quotas = ce.domains.map(d => ({ id: String(d.id), n: Math.round(total * (d.weight || 0) / tw) }));
    let diff = total - quotas.reduce((a, q) => a + q.n, 0);
    for (let i = 0; diff !== 0 && quotas.length; i = (i + 1) % quotas.length){ quotas[i].n += diff > 0 ? 1 : -1; diff += diff > 0 ? -1 : 1; }
    const chosen = [];
    const used = new Set();
    quotas.forEach(qt => {
      const pool = rankPool(S.A.active.filter(q => String(q.domain) === qt.id), rand);
      pool.slice(0, qt.n).forEach(q => { chosen.push(q.id); used.add(q.id); });
    });
    if (chosen.length < total){
      rankPool(S.A.active.filter(q => !used.has(q.id)), rand).slice(0, total - chosen.length).forEach(q => chosen.push(q.id));
    }
    if (chosen.length < 10){ toast("The question bank needs at least 10 questions for an exam simulation. Build the starter bank first.", "bad"); return; }
    const cfg = Object.assign(defaultConfig(), { preset: "exam", mode: "exam", timer: "minutes", minutes: chosen.length < total ? Math.round(minutes * chosen.length / total) : minutes,
      count: chosen.length, types: ALL_TYPES, source: "bank", title: `Exam simulation · ${chosen.length} questions` });
    if (chosen.length < total) toast(`The bank has ${chosen.length} questions for this, so the simulation is shorter than the real exam.`);
    return buildAndStart(cfg, { ids: chosen });
  }

  // ======================================================================================
  // Builder screen
  // ======================================================================================

  /** Opens New quiz. preset: partial config to start from. instead: replace the top screen. */
  function openBuilder(preset, instead){
    const saved = lsGet(LS_BUILDER, null);
    const cfg = Object.assign(defaultConfig(), saved || {}, preset || {});
    if (preset && preset.subjects) cfg.subjects = preset.subjects;
    if (!cert(S.course) && (cfg.subjects.by === "domain")) cfg.subjects = { by: "section", ids: [] };
    cfg.preset = null;
    (instead ? replace : push)("New quiz", body => renderBuilder(body, cfg));
  }

  /** Draws the builder; every change re-draws (the screen is small). */
  function renderBuilder(body, cfg){
    const A = S.A, c = S.course, ce = cert(c);
    const redraw = () => { const sc = body.parentNode.scrollTop; body.replaceChildren(); renderBuilder(body, cfg); body.parentNode.scrollTop = sc; };
    const lecs = lectures(c).filter(l => l.hasText);

    // Start from.
    const dueN = A.dueList.length;
    body.appendChild(h("div", { class: "sb-list" },
      h("span", { class: "sb-dim", style: "font-weight:600", text: "Start from" }),
      chips(["due", "weak", "new", "missed"], v => ({ due: `Due reviews · ${dueN}`, weak: "Weak spots", new: "Not yet studied", missed: "Missed last time" })[v], () => false, v => {
        if (v === "due"){ if (!dueN) return toast("Nothing is due right now."); return startPreset("due"); }
        if (v === "missed"){ if (!lastMissedIds().length) return toast("Nothing missed last time."); return startPreset("missed"); }
        if (v === "weak"){ if (!A.weak.length) return toast("No weak spots yet: they show after 5 answers on a subject."); cfg.subjects = { by: "lecture", ids: Array.from(new Set(A.weak.flatMap(w => w.lectures))).map(String) }; }
        if (v === "new"){ cfg.subjects = { by: "lecture", ids: lecs.filter(l => !A.byLecture.has(String(l.number))).map(l => String(l.number)) }; cfg.onlyUnseen = false; }
        redraw();
      }, { aria: "Presets" })));

    // Subjects.
    const bys = (ce ? ["domain"] : []).concat(["section", "lecture"]);
    const groups = { domain: ce ? ce.domains.map(d => ({ id: String(d.id), label: `${d.id} · ${d.name}`, n: lecs.filter(l => String(l.domain) === String(d.id)).length })) : [],
      section: (c.sections || []).map(x => ({ id: String(x.number), label: `${x.number} · ${x.title}`, n: (x.lectures || []).length })) };
    const ids = new Set(cfg.subjects.ids.map(String));
    const toggle = id => { if (ids.has(id)) ids.delete(id); else ids.add(id); cfg.subjects.ids = Array.from(ids); redraw(); };
    let list;
    if (cfg.subjects.by === "lecture"){
      list = h("div", { class: "sb-checks" }, (c.sections || []).map(sec => [
        h("div", { class: "grp", text: `${sec.number} · ${sec.title}` }),
        (sec.lectures || []).filter(l => l.transcriptStatus !== "missing").map(l => h("label", { class: "sb-check" },
          h("input", { type: "checkbox", checked: ids.has(String(l.number)), onchange: () => toggle(String(l.number)) }),
          h("span", { text: `${l.number} · ${l.title}` }), h("span", { class: "sb-dim", text: l.objective || "" })))
      ]));
    } else {
      list = h("div", { class: "sb-checks" }, groups[cfg.subjects.by].map(g => h("label", { class: "sb-check" },
        h("input", { type: "checkbox", checked: ids.has(g.id), onchange: () => toggle(g.id) }),
        h("span", { text: g.label }), h("span", { class: "sb-dim", text: plural(g.n, "lecture") }))));
    }
    body.appendChild(h("section", { class: "sb-list" },
      h("div", { class: "sb-row between" }, h("h2", { class: "sb-h2", text: "Subjects" }),
        seg(bys, v => ({ domain: "Domains", section: "Sections", lecture: "Lectures" })[v], cfg.subjects.by, v => { cfg.subjects = { by: v, ids: [] }; redraw(); }, "Pick subjects by")),
      list,
      h("div", { class: "sb-row between" },
        h("span", { class: "sb-dim", text: ids.size ? `${plural(lecturesFor(cfg).length, "lecture")} chosen` : "None ticked = all subjects" }),
        ids.size ? h("button", { class: "sb-link", type: "button", onclick: () => { cfg.subjects.ids = []; redraw(); }, text: "Clear" }) : null)));

    // Count.
    const counts = [5, 10, 20, 30, 50, 90];
    body.appendChild(h("section", { class: "sb-list" },
      h("h2", { class: "sb-h2", text: "Questions" }),
      h("div", { class: "sb-row" },
        seg(counts, String, cfg.count, v => { cfg.count = v; redraw(); }, "Number of questions"),
        h("input", { class: "sb-input", style: "width:72px", type: "number", min: 1, max: 200, inputmode: "numeric", "aria-label": "Custom number of questions", value: counts.includes(cfg.count) ? "" : String(cfg.count), placeholder: "Other",
          onchange: e => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= 200){ cfg.count = n; redraw(); } } }))));

    // Types.
    body.appendChild(h("section", { class: "sb-list" },
      h("div", { class: "sb-row between" }, h("h2", { class: "sb-h2", text: "Question types" }),
        h("button", { class: "sb-link", type: "button", onclick: () => { cfg.types = cfg.types.length === ALL_TYPES.length ? ["single", "scenario"] : ALL_TYPES.slice(); redraw(); }, text: cfg.types.length === ALL_TYPES.length ? "Fewer" : "All types" })),
      chips(ALL_TYPES, t => TYPE_SHORT[t], t => cfg.types.includes(t), t => { cfg.types = cfg.types.includes(t) ? cfg.types.filter(x => x !== t) : cfg.types.concat(t); redraw(); }, { aria: "Question types" })));

    // Difficulty and mode.
    body.appendChild(h("section", { class: "sb-list" },
      h("h2", { class: "sb-h2", text: "Difficulty" }),
      seg(["mixed", "easy", "medium", "hard"], v => v[0].toUpperCase() + v.slice(1), cfg.difficulty, v => { cfg.difficulty = v; redraw(); }, "Difficulty")));
    const modeHelp = { practice: "Feedback after every answer, with its lecture.", exam: "Timed, with feedback at the end. Flag questions and come back to them.", flashcards: "Question on the front, answer on the back. Mark whether you knew it." };
    body.appendChild(h("section", { class: "sb-list" },
      h("h2", { class: "sb-h2", text: "Mode" }),
      seg(["practice", "exam", "flashcards"], v => MODE_NAMES[v], cfg.mode, v => { cfg.mode = v; if (v === "exam" && cfg.timer === "off") cfg.timer = "exam"; if (v !== "exam" && cfg.timer === "exam") cfg.timer = "off"; redraw(); }, "Mode"),
      h("span", { class: "sb-dim", text: modeHelp[cfg.mode] })));

    // More options.
    const q = S.course.target_pct;
    const more = h("details", { class: "sb-more" },
      h("summary", null, h("span", null, h("b", { text: "More options" }), h("span", { class: "sb-dim", text: ` · ${({ mix: "bank first, then new", bank: "bank only", ai: "all new" })[cfg.source]} · ${cfg.timer === "off" ? "no timer" : cfg.timer === "exam" ? "1 min a question" : cfg.minutes + " min"}` }))),
      h("div", null,
        h("span", { class: "sb-dim", style: "font-weight:600", text: "Where questions come from" }),
        seg(["mix", "bank", "ai"], v => ({ mix: "Mix", bank: "Bank only", ai: "New from AI" })[v], cfg.source, v => { cfg.source = v; redraw(); }, "Source"),
        h("span", { class: "sb-dim", text: ({ mix: "Unseen bank questions first; Study Buddy writes new ones for the rest.", bank: "Only questions already in the bank: unseen first, then least recently seen, then most missed.", ai: "All new questions from the lectures (uses today's AI allowance)." })[cfg.source] }),
        h("span", { class: "sb-dim", style: "font-weight:600", text: "Timer" }),
        seg(["off", "minutes", "exam"], v => ({ off: "Off", minutes: "Minutes", exam: "1 min each" })[v], cfg.timer, v => { cfg.timer = v; redraw(); }, "Timer"),
        cfg.timer === "minutes" ? h("input", { class: "sb-input", type: "number", min: 1, max: 300, inputmode: "numeric", "aria-label": "Minutes", value: String(cfg.minutes), onchange: e => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= 300) cfg.minutes = n; } }) : null,
        toggleRow("Shuffle questions", cfg.shuffleQ, v => { cfg.shuffleQ = v; }),
        toggleRow("Shuffle answer options", cfg.shuffleO, v => { cfg.shuffleO = v; }),
        toggleRow("Only questions I've missed", cfg.onlyMissed, v => { cfg.onlyMissed = v; redraw(); }),
        toggleRow("Only questions I haven't seen", cfg.onlyUnseen, v => { cfg.onlyUnseen = v; redraw(); }),
        h("span", { class: "sb-dim", text: `Reported questions are left out until they're reviewed. Target score: ${q}%.` })));
    body.appendChild(more);

    // Availability and the start bar.
    const chosenLecs = new Set(lecturesFor(cfg));
    const types = cfg.types.length ? cfg.types : ALL_TYPES;
    const avail = A.active.filter(x => chosenLecs.has(x.lecture) && types.includes(x.type) && (cfg.difficulty === "mixed" || x.difficulty === cfg.difficulty));
    const unseen = avail.filter(x => !A.qinfo.get(x.id)).length;
    const quota = (S.stats.quota && S.stats.quota.generate) || { used: 0, limit: 0 };
    body.appendChild(h("p", { class: "sb-note", text: `The bank has ${avail.length} matching questions (${unseen} unseen). New questions left today: ${Math.max(0, quota.limit - quota.used)}.` }));

    const minutes = cfg.timer === "minutes" ? cfg.minutes : Math.round(cfg.count * (cfg.mode === "flashcards" ? 0.4 : 0.8));
    const foot = h("div", { class: "sb-foot" }, h("div", { class: "sb-foot-in" },
      h("div", { style: "flex:1; min-width:0; font-size:12.5px; color:var(--text-dim); line-height:1.35" },
        h("b", { style: "color:var(--text); font-size:14px", text: plural(cfg.count, "question") }), h("br"),
        `${ids.size ? plural(chosenLecs.size, "lecture") : "All subjects"} · about ${minutes} min`),
      h("button", { class: "sb-btn primary", type: "button", disabled: !types.length, onclick: () => { lsSet(LS_BUILDER, Object.assign({}, cfg, { subjects: { by: cfg.subjects.by, ids: [] } })); buildAndStart(Object.assign({}, cfg)); }, text: "Start quiz" })));
    const sheet = body.closest(".sb-sheet");
    const oldFoot = sheet.querySelector(".sb-foot");
    if (oldFoot) oldFoot.remove();
    sheet.appendChild(foot);
  }

  /** A labelled switch row. */
  function toggleRow(label, on, onChange){
    return h("label", { class: "sb-toggle" }, h("span", { text: label }), h("input", { type: "checkbox", checked: on, onchange: e => onChange(e.target.checked) }));
  }

  // ======================================================================================
  // Player
  // ======================================================================================

  /**
   * Opens the player for an attempt.
   * @param {{attempt, quiz, questions, answers}} data
   * @param {object} [restore] Saved local progress (index, responses, elapsed).
   */
  function openPlayer(data, restore){
    const { attempt, quiz, questions } = data;
    const cfg = quiz.config || {};
    const mode = attempt.mode;
    const byId = new Map(questions.map(q => [q.id, q]));
    const order = quiz.question_ids.filter(id => byId.has(id));
    const P = {
      attempt, quiz, cfg, mode, order, byId,
      index: 0,
      responses: {},       // qid → { r, conf, flag, t, checked, correct, partial, saved }
      started: Date.now(), elapsedBefore: 0, qStart: Date.now(),
      limitSec: cfg.timer === "minutes" ? (cfg.minutes || 15) * 60 : cfg.timer === "exam" ? order.length * 60 : null,
      shown: {}, timerId: null, finished: false
    };
    // Answers already saved (resume after reload).
    (data.answers || []).forEach(a => {
      P.responses[a.question_id] = { r: a.response, conf: a.confidence, flag: a.flagged, t: a.time_sec || 0, checked: mode !== "exam", correct: a.is_correct, partial: a.partial, saved: true };
    });
    if (restore){
      P.index = clamp(restore.index || 0, 0, order.length - 1);
      P.elapsedBefore = restore.elapsed || 0;
      Object.keys(restore.responses || {}).forEach(qid => { if (!P.responses[qid] || !P.responses[qid].saved) P.responses[qid] = restore.responses[qid]; });
    } else if (data.answers && data.answers.length && mode !== "exam"){
      P.index = Math.min(order.length - 1, data.answers.length);
    }
    // Option orders from the quiz seed, so a review shows what was seen.
    order.forEach((qid, i) => { P.shown[qid] = shownOrder(byId.get(qid), quiz.seed, cfg.shuffleO !== false); });
    persist(P);
    push(quiz.title || "Quiz", (body, ctx) => renderPlayer(body, ctx, P), { bare: true, player: P, onLeave: () => { clearInterval(P.timerId); if (!P.finished){ persist(P); flushAnswers(P); } } });
  }

  /** Elapsed seconds for an attempt. */
  const elapsed = P => P.elapsedBefore + (Date.now() - P.started) / 1000;

  /** Remembers the attempt locally so a reload resumes it. */
  function persist(P){
    if (P.finished) return lsSet(LS_PROGRESS, null);
    lsSet(LS_PROGRESS, { attemptId: P.attempt.id, courseId: P.attempt.course_id, mode: P.mode, title: P.quiz.title, total: P.order.length, index: P.index, elapsed: Math.round(elapsed(P)), responses: P.responses });
  }

  /** The order options/items/steps were shown in for one question. */
  function shownOrder(q, seed, shuffleOpts){
    const b = q.body || {};
    const rand = rng((seed ^ strHash(q.id)) >>> 0);
    const ids = list => (list || []).map(x => x.id);
    if (q.type === "single" || q.type === "scenario" || q.type === "multi") return { options: shuffleOpts ? shuffle(ids(b.options), rand) : ids(b.options) };
    if (q.type === "matching") return { matches: shuffle(ids(b.matches), rand) };
    if (q.type === "ordering"){
      let o = shuffle(ids(b.steps), rand);
      if (o.join() === ids(b.steps).join() && o.length > 1) o = o.slice(1).concat(o[0]);   // never start solved
      return { steps: o };
    }
    return {};
  }

  /** Resumes a saved attempt from home. */
  async function resumeAttempt(progress){
    const busy = busyScreen("Opening your quiz…");
    try{
      const data = await api(`/study/attempts/${progress.attemptId}`);
      busy.close(true);
      if (data.attempt.finished_at){ lsSet(LS_PROGRESS, null); openResults(data.attempt.id); return; }
      openPlayer(data, progress);
    } catch(e){
      busy.close();
      if (e.status === 404){ lsSet(LS_PROGRESS, null); renderHome(); }
      toast(e.message, "bad");
    }
  }

  /** Saves answers that changed since the last save (one request). */
  async function flushAnswers(P){
    const rows = [];
    P.order.forEach((qid, i) => {
      const x = P.responses[qid];
      if (!x || x.saved) return;
      const q = P.byId.get(qid);
      let g;
      if (P.mode === "flashcards"){ if (!x.r) return; g = { correct: !!x.r.knew, partial: x.r.knew ? 1 : 0, answered: true }; }
      else g = grade(q, x.r);
      if (!g.answered && !x.flag) return;
      x.correct = g.correct; x.partial = g.partial;
      rows.push({ question_id: qid, position: i, shown_order: P.shown[qid], response: x.r === undefined ? null : x.r, is_correct: g.correct, partial: g.partial,
        time_sec: Math.round(x.t || 0), flagged: !!x.flag, confidence: x.conf || null });
    });
    if (!rows.length) return true;
    try{
      await api("/study/answers", { method: "POST", body: { attempt_id: P.attempt.id, answers: rows } });
      rows.forEach(r => { P.responses[r.question_id].saved = true; });
      persist(P);
      return true;
    } catch(e){
      toast(`Couldn't save your answer: ${e.message}`, "bad");
      return false;
    }
  }

  /** Draws the player for the current question. */
  function renderPlayer(body, ctx, P){
    const sheet = ctx.sheet;
    clearInterval(P.timerId);
    const qid = P.order[P.index];
    const q = P.byId.get(qid);
    const x = P.responses[qid] || (P.responses[qid] = { r: undefined, conf: null, flag: false, t: 0, checked: false, saved: false });
    P.qStart = Date.now();
    const timeAdd = () => { x.t = (x.t || 0) + (Date.now() - P.qStart) / 1000; P.qStart = Date.now(); };
    const go = i => { timeAdd(); if (x.r !== undefined && !x.saved && P.mode === "exam") flushAnswers(P); P.index = i; persist(P); ctx.repaint(false); };

    // Top bar: mode, position, timer, close.
    const timerEl = P.limitSec ? h("div", { class: "sb-timer", role: "timer", "aria-live": "off" }) : null;
    const tick = () => {
      if (!timerEl) return;
      const left = P.limitSec - elapsed(P);
      timerEl.textContent = `${clock(left)} left`;
      timerEl.classList.toggle("low", left < 300);
      if (left <= 0 && !P.finished){ clearInterval(P.timerId); toast("Time's up."); finish(P); }
    };
    sheet.insertBefore(h("div", { class: "sb-bar-top" },
      h("button", { class: "sb-back", type: "button", "aria-label": "Close the quiz (answers are saved)", onclick: () => { timeAdd(); pop(); } }, s("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "aria-hidden": "true" }, s("path", { d: "M6 6l12 12M18 6L6 18" }))),
      h("div", { style: "flex:1; min-width:0; display:flex; flex-direction:column" },
        h("span", { class: "sb-eyebrow", text: P.mode === "exam" ? (P.cfg.preset === "exam" ? "Exam simulation" : "Exam") : MODE_NAMES[P.mode] }),
        h("span", { id: "sbSheetTitle", style: "font-size:13.5px; font-weight:700", text: `Question ${P.index + 1} of ${P.order.length}` })),
      timerEl), ctx.scroll);
    if (timerEl){ tick(); P.timerId = setInterval(tick, 1000); }
    const done = P.order.filter(id => P.responses[id] && (P.responses[id].r !== undefined && P.responses[id].r !== null)).length;
    body.appendChild(h("div", { class: "sb-progress", "aria-hidden": "true" }, h("i", { style: `width:${Math.round(100 * done / P.order.length)}%` })));

    if (P.mode === "flashcards") return renderFlashcard(body, P, q, x, go);

    const locked = P.mode === "practice" && x.checked;
    const lec = S.A.lecByNo.get(q.lecture);
    body.appendChild(h("div", { class: "sb-row", style: "gap:6px; flex-wrap:wrap" },
      h("span", { class: "sb-pill", text: TYPE_NAMES[q.type] }),
      // Practice: the lecture pill opens the lesson. Exams keep it plain (no looking it up).
      P.mode === "exam"
        ? h("span", { class: "sb-pill", text: `Lecture ${q.lecture}${q.objective ? " · " + q.objective : ""}` })
        : h("button", { class: "sb-pill sb-pill-btn", type: "button", onclick: () => openReader(q.lecture), "aria-label": `Open lecture ${q.lecture}${lec ? ": " + lec.title : ""}: the lesson and its transcript`, text: `📖 Lecture ${q.lecture}${q.objective ? " · " + q.objective : ""}` }),
      h("span", { class: "sb-pill", text: q.difficulty })));
    if (q.body.scenario) body.appendChild(h("div", { class: "sb-scenario", text: q.body.scenario }));
    body.appendChild(h("p", { class: "sb-q-stem", text: q.type === "truefalse" ? `True or false: ${q.body.stem}` : q.body.stem }));
    if (q.type === "multi") body.appendChild(h("p", { class: "sb-dim", style: "margin:-6px 0 0", text: `Choose ${q.body.selectCount}.` }));

    let checkBtn = null;   // Practice: enabled once there's an answer to check
    const onChange = r => {
      x.r = r; x.saved = false; persist(P);
      if (P.mode === "exam") paintCells();
      if (checkBtn) checkBtn.disabled = !grade(q, x.r).answered && q.type !== "ordering";
    };
    body.appendChild(answerArea(q, x, P.shown[qid], locked, onChange, () => ctx.repaint()));

    // Confidence and flag.
    if (!locked){
      body.appendChild(h("div", { class: "sb-conf" },
        h("span", { class: "sb-dim", text: "How sure?" }),
        chips(["sure", "unsure", "guess"], v => ({ sure: "Sure", unsure: "Unsure", guess: "Guess" })[v], v => x.conf === v, v => { x.conf = x.conf === v ? null : v; x.saved = false; persist(P); ctx.repaint(); }, { aria: "Confidence" })));
    }

    // Practice: check, then feedback.
    if (P.mode === "practice"){
      if (!x.checked){
        const g = grade(q, x.r);
        body.appendChild(h("div", { class: "sb-row between" },
          flagBtn(P, x, ctx),
          checkBtn = h("button", { class: "sb-btn primary", type: "button", disabled: !g.answered && q.type !== "ordering", onclick: async () => {
            if (q.type === "ordering" && !Array.isArray(x.r)) x.r = P.shown[qid].steps.slice();
            timeAdd(); x.checked = true; x.saved = false; const gg = grade(q, x.r); x.correct = gg.correct; x.partial = gg.partial;
            persist(P); ctx.repaint(); flushAnswers(P);
          }, text: "Check answer" })));
      } else {
        body.appendChild(feedback(q, x, lec, P));
        const last = P.index === P.order.length - 1;
        body.appendChild(h("div", { class: "sb-row between" },
          flagBtn(P, x, ctx),
          h("button", { class: "sb-btn primary", type: "button", onclick: () => last ? finish(P) : go(P.index + 1), text: last ? "See results" : "Next question" })));
      }
      return;
    }

    // Exam: navigation, navigator grid, finish.
    body.appendChild(h("div", { class: "sb-row between" },
      flagBtn(P, x, ctx),
      h("div", { class: "sb-row", style: "gap:6px" },
        h("button", { class: "sb-btn", type: "button", disabled: P.index === 0, onclick: () => go(P.index - 1), text: "Previous" }),
        h("button", { class: "sb-btn primary", type: "button", onclick: () => P.index < P.order.length - 1 ? go(P.index + 1) : confirmFinish(), text: P.index < P.order.length - 1 ? "Next" : "Finish" }))));
    const cells = h("div", { class: "sb-cells", role: "group", "aria-label": "All questions" });
    const sumEl = h("span", { class: "sb-dim" });
    function paintCells(){
      cells.replaceChildren();
      let answered = 0, flagged = 0;
      P.order.forEach((id, i) => {
        const y = P.responses[id];
        const isDone = y && y.r !== undefined && y.r !== null && grade(P.byId.get(id), y.r).answered;
        if (isDone) answered++;
        if (y && y.flag) flagged++;
        const cls = "sb-cell" + (i === P.index ? " cur" : y && y.flag ? " flag" : isDone ? " done" : "");
        cells.appendChild(h("button", { class: cls, type: "button", "aria-label": `Question ${i + 1}${isDone ? ", answered" : ""}${y && y.flag ? ", flagged" : ""}`, "aria-current": i === P.index ? "true" : null, onclick: () => go(i), text: String(i + 1) }));
      });
      sumEl.textContent = `${answered} answered · ${flagged} flagged · ${P.order.length - answered} to go`;
      P._counts = { answered, flagged };
    }
    paintCells();
    const firstFlag = () => P.order.findIndex(id => P.responses[id] && P.responses[id].flag);
    function confirmFinish(){
      timeAdd();
      paintCells();
      const left = P.order.length - P._counts.answered;
      if (!left && !P._counts.flagged) return finish(P);
      const box = h("div", { class: "sb-note bad", role: "alert" },
        h("div", { style: "margin-bottom:8px", text: `${left ? plural(left, "question") + " unanswered" : ""}${left && P._counts.flagged ? " and " : ""}${P._counts.flagged ? plural(P._counts.flagged, "flagged question") : ""}. Unanswered questions count as wrong.` }),
        h("div", { class: "sb-row" },
          h("button", { class: "sb-btn small", type: "button", onclick: () => box.remove(), text: "Keep going" }),
          h("button", { class: "sb-btn small primary", type: "button", onclick: () => finish(P), text: "Finish now" })));
      body.appendChild(box);
      box.scrollIntoView({ block: "nearest" });
    }
    body.appendChild(h("section", { class: "sb-card", "aria-label": "All questions" },
      h("div", { class: "sb-row between" }, h("h2", { class: "sb-h2", text: "All questions" }), sumEl),
      cells,
      h("div", { class: "sb-grid2" },
        h("button", { class: "sb-btn soft", type: "button", onclick: () => { const i = firstFlag(); if (i < 0) toast("No flagged questions."); else go(i); }, text: "Review flagged" }),
        h("button", { class: "sb-btn primary", type: "button", onclick: confirmFinish, text: "Finish exam" }))));
  }

  /** Flag-for-review toggle. */
  function flagBtn(P, x, ctx){
    return h("button", { class: "sb-btn", type: "button", "aria-pressed": x.flag ? "true" : "false", style: x.flag ? "border-color:var(--err); color:var(--err)" : null, onclick: () => { x.flag = !x.flag; x.saved = false; persist(P); ctx.repaint(); } },
      s("svg", { width: 15, height: 15, viewBox: "0 0 24 24", fill: x.flag ? "currentColor" : "none", stroke: "currentColor", "stroke-width": 2, "stroke-linejoin": "round", "aria-hidden": "true" }, s("path", { d: "M5 21V4h11l-2 4 2 4H5" })),
      x.flag ? "Flagged" : "Flag");
  }

  /**
   * The answer controls for one question.
   * @param {object} q Question.
   * @param {object} x Its response record ({ r }).
   * @param {object} shown Option/match/step order.
   * @param {boolean} locked Show the marked answer, no changes.
   * @param {(r) => void} onChange
   * @param {() => void} repaint Redraw after a structural change (ordering moves).
   */
  function answerArea(q, x, shown, locked, onChange, repaint){
    const b = q.body;
    const wrap = h("div", { class: "sb-list", role: q.type === "single" || q.type === "scenario" || q.type === "truefalse" ? "radiogroup" : "group", "aria-label": "Answer" });
    const optText = id => (b.options.find(o => o.id === id) || {}).text;
    if (q.type === "single" || q.type === "scenario" || q.type === "multi"){
      const multi = q.type === "multi";
      const cur = multi ? new Set(x.r || []) : x.r;
      const correct = multi ? new Set(b.correct) : b.correct;
      (shown.options || b.options.map(o => o.id)).forEach((id, i) => {
        const picked = multi ? cur.has(id) : cur === id;
        const isRight = multi ? correct.has(id) : correct === id;
        let cls = "sb-opt" + (picked ? " sel" : "");
        let tag = null;
        if (locked){ if (isRight){ cls = "sb-opt right"; tag = h("span", { class: "tag sb-good", text: picked ? "Your answer ✓" : "Right answer" }); } else if (picked){ cls = "sb-opt wrong"; tag = h("span", { class: "tag sb-badc", text: "Your answer" }); } }
        wrap.appendChild(h("label", { class: cls },
          h("input", { type: multi ? "checkbox" : "radio", name: `q-${q.id}`, checked: picked, disabled: locked, onchange: e => {
            if (multi){ const next = new Set(x.r || []); if (e.target.checked) next.add(id); else next.delete(id); onChange(Array.from(next)); }
            else onChange(id);
            wrap.querySelectorAll(".sb-opt").forEach(l => l.classList.toggle("sel", l.querySelector("input").checked));
          } }),
          h("span", { text: optText(id) }), tag));
      });
    } else if (q.type === "truefalse"){
      [true, false].forEach(v => {
        const picked = x.r === v;
        let cls = "sb-opt" + (picked ? " sel" : "");
        let tag = null;
        if (locked){ if (v === b.correct){ cls = "sb-opt right"; tag = h("span", { class: "tag sb-good", text: picked ? "Your answer ✓" : "Right answer" }); } else if (picked){ cls = "sb-opt wrong"; tag = h("span", { class: "tag sb-badc", text: "Your answer" }); } }
        wrap.appendChild(h("label", { class: cls },
          h("input", { type: "radio", name: `q-${q.id}`, checked: picked, disabled: locked, onchange: () => { onChange(v); wrap.querySelectorAll(".sb-opt").forEach(l => l.classList.toggle("sel", l.querySelector("input").checked)); } }),
          h("span", { text: v ? "True" : "False" }), tag));
      });
    } else if (q.type === "fill"){
      const ok = locked ? grade(q, x.r).correct : null;
      const input = h("input", { class: "sb-input", type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "Your answer", value: x.r || "", disabled: locked, placeholder: "Type the missing term",
        style: locked ? `border:2px solid var(${ok ? "--ok" : "--err"})` : null,
        oninput: e => onChange(e.target.value), onkeydown: e => { if (e.key === "Enter"){ e.preventDefault(); const btn = document.querySelector(".sb-sheet .sb-btn.primary:not([disabled])"); if (btn) btn.click(); } } });
      wrap.appendChild(input);
      if (locked && !ok) wrap.appendChild(h("div", { class: "sb-dim", text: `Accepted: ${b.accepted.join(" / ")}` }));
    } else if (q.type === "matching"){
      const cur = Object.assign({}, x.r || {});
      const matchOrder = shown.matches || b.matches.map(m => m.id);
      b.items.forEach(it => {
        const right = b.correct[it.id];
        const state = locked ? (cur[it.id] === right ? " right" : " wrong") : "";
        const sel = h("select", { class: "sb-input", "aria-label": `Match for ${it.text}`, disabled: locked, onchange: e => { cur[it.id] = e.target.value || undefined; if (!cur[it.id]) delete cur[it.id]; onChange(Object.assign({}, cur)); } },
          h("option", { value: "", text: "Choose a match…" }),
          matchOrder.map(mid => h("option", { value: mid, selected: cur[it.id] === mid, text: (b.matches.find(m => m.id === mid) || {}).text })));
        wrap.appendChild(h("div", { class: "sb-match" + state },
          h("div", { class: "item", text: it.text }), sel,
          locked && cur[it.id] !== right ? h("div", { class: "sb-dim", text: `Right match: ${(b.matches.find(m => m.id === right) || {}).text}` }) : null));
      });
    } else if (q.type === "ordering"){
      // Untouched, the steps show in their shuffled order (never the right one) and count as unanswered.
      const cur = Array.isArray(x.r) && x.r.length ? x.r : (shown.steps || b.steps.map(st => st.id)).slice();
      const key = b.correct || b.steps.map(st => st.id);
      const stepText = id => (b.steps.find(st => st.id === id) || {}).text;
      const move = (i, d) => { const next = cur.slice(); [next[i], next[i + d]] = [next[i + d], next[i]]; onChange(next); repaint(); };
      cur.forEach((id, i) => {
        const state = locked ? (key[i] === id ? " right" : " wrong") : "";
        wrap.appendChild(h("div", { class: "sb-order" + state },
          h("b", { text: `${i + 1}.` }), h("span", { text: stepText(id) }),
          h("button", { type: "button", "aria-label": `Move "${stepText(id)}" up`, disabled: locked || i === 0, onclick: () => move(i, -1), text: "▲" }),
          h("button", { type: "button", "aria-label": `Move "${stepText(id)}" down`, disabled: locked || i === cur.length - 1, onclick: () => move(i, 1), text: "▼" })));
      });
      if (locked && !grade(q, cur).correct) wrap.appendChild(h("div", { class: "sb-dim", text: `Right order: ${answerText(q)}` }));
    }
    return wrap;
  }

  /** Practice feedback: verdict, explanation, source, Ask why, Another like this, Report. */
  function feedback(q, x, lec, P){
    const g = grade(q, x.r);
    const box = h("div", { class: "sb-feedback " + (g.correct ? "right" : "wrong"), role: "status" });
    const verdict = g.correct ? "Right." : g.partial > 0 && (q.type === "multi" || q.type === "matching" || q.type === "ordering") ? `Not quite: ${Math.round(g.partial * 100)}% of it.` : "Not quite.";
    box.appendChild(h("div", { class: "verdict " + (g.correct ? "sb-good" : "sb-badc"), text: verdict }));
    if (!g.correct && (q.type === "single" || q.type === "scenario" || q.type === "multi" || q.type === "truefalse")) box.appendChild(h("div", { style: "font-size:13.5px" }, h("b", { text: "Answer: " }), answerText(q)));
    box.appendChild(explanationBlock(q, lec, x, P));
    return box;
  }

  /** Explanation, quote, sources and the per-question actions (shared by feedback and review). */
  function explanationBlock(q, lec, x, P){
    const wrap = h("div", { class: "sb-list", style: "gap:8px" });
    const full = q.explanation !== undefined ? q : null;
    if (full && full.explanation) wrap.appendChild(h("div", { class: "sb-explain", text: full.explanation }));
    if (full && full.source_quote) wrap.appendChild(h("blockquote", { class: "sb-quote", text: `“${full.source_quote}”` }));
    wrap.appendChild(h("div", { class: "sb-row", style: "flex-wrap:wrap; gap:6px" },
      h("button", { class: "sb-btn small", type: "button", onclick: () => openReader(q.lecture), text: `📄 Lecture ${q.lecture}${lec ? ": " + lec.title : ""}` })));
    // The original lesson, opened at the quote's moment when possible.
    wrap.appendChild(lessonLinks(lec, full && full.source_quote));
    // Ask why.
    const thread = [];
    const out = h("div", { class: "sb-list", style: "gap:6px" });
    const ask = h("div", { class: "sb-list", hidden: true },
      h("textarea", { class: "sb-input", rows: 2, placeholder: "Optional: ask something specific", "aria-label": "Your question" }),
      h("button", { class: "sb-btn small soft", type: "button", onclick: async e => {
        const btn = e.currentTarget; const ta = ask.querySelector("textarea");
        btn.disabled = true; btn.textContent = "Thinking…";
        try{
          const res = await api("/study/explain", { method: "POST", body: { question_id: q.id, answerText: x ? responseText(q, x.r).slice(0, 590) : undefined, followup: ta.value.trim() || undefined, thread } });
          thread.push({ q: ta.value.trim() || "Why?", a: res.answer });
          out.appendChild(h("div", { class: "sb-note", style: "color:var(--text)" }, ta.value.trim() ? h("b", { text: ta.value.trim() + " " }) : null, res.answer));
          ta.value = "";
        } catch(err){ toast(err.message, "bad"); }
        btn.disabled = false; btn.textContent = "Ask";
      }, text: "Ask" }));
    wrap.appendChild(out);
    wrap.appendChild(ask);
    wrap.appendChild(h("div", { class: "sb-row", style: "flex-wrap:wrap; gap:6px" },
      h("button", { class: "sb-btn small soft", type: "button", onclick: e => { ask.hidden = false; e.currentTarget.remove(); ask.querySelector("button").click(); }, text: "💬 Ask why" }),
      h("button", { class: "sb-btn small", type: "button", onclick: async e => {
        const btn = e.currentTarget; btn.disabled = true; btn.textContent = "Writing…";
        try{
          const res = await api("/study/generate", { method: "POST", body: { course: S.course.id, like: q.id } });
          (res.questions || []).forEach(n => { const idx = indexOf(n); S.bank.push(idx); S.bankById.set(idx.id, idx); });
          btn.textContent = res.questions && res.questions.length ? "Added to the bank ✓" : "No new question this time";
        } catch(err){ toast(err.message, "bad"); btn.disabled = false; btn.textContent = "Another like this"; }
      }, text: "Another like this" }),
      h("button", { class: "sb-btn small", type: "button", onclick: async e => {
        const btn = e.currentTarget; btn.disabled = true;
        try{
          await api(`/study/questions/${q.id}`, { method: "PATCH", body: { status: "flagged" } });
          const idx = S.bankById.get(q.id); if (idx) idx.status = "flagged";
          btn.textContent = "Reported: out of rotation until reviewed";
        } catch(err){ toast(err.message, "bad"); btn.disabled = false; }
      }, text: "⚑ Report a problem" }),
      h("button", { class: "sb-btn small", type: "button", onclick: e => saveToVault(q, e.currentTarget), text: "Save to Vault" })));
    return wrap;
  }

  /** Saves a question's idea to the Vault as a Topic (the Vault shows it as plain text). */
  async function saveToVault(q, btn){
    const safe = t => String(t || "");
    const ans = answerText(q);
    const topic = (q.type === "fill" ? (q.body.accepted || [])[0] : (q.type === "single" || q.type === "scenario") ? ans : q.body.stem) || q.body.stem;
    const lec = S.A.lecByNo.get(q.lecture);
    btn.disabled = true;
    try{
      await api("/topics", { method: "POST", body: {
        topic: safe(topic).slice(0, 140),
        simple_explanation: safe(q.explanation || ans) || null,
        personal_notes: safe(`From Study Buddy (${S.course.title}), lecture ${q.lecture}${lec ? ": " + lec.title : ""}.\nQuestion: ${q.body.stem}\nAnswer: ${ans}`),
        subject: safe(cert(S.course) ? `${cert(S.course).name}` : S.course.title).slice(0, 80)
      } });
      btn.textContent = "Saved to Vault ✓";
    } catch(e){ toast(e.message, "bad"); btn.disabled = false; }
  }

  /** Flashcards: front, then back with Knew it / Didn't. */
  function renderFlashcard(body, P, q, x, go){
    const flipped = !!x._flip || !!x.r;
    const card = h("div", { class: "sb-flash", "aria-live": "polite" },
      h("span", { class: "sb-eyebrow", text: flipped ? "Answer" : `${TYPE_NAMES[q.type]} · lecture ${q.lecture}` }),
      q.body.scenario && !flipped ? h("div", { class: "sb-scenario", text: q.body.scenario }) : null,
      h("p", { class: "sb-q-stem", text: q.type === "truefalse" ? `True or false: ${q.body.stem}` : q.body.stem }),
      !flipped && (q.type === "single" || q.type === "scenario" || q.type === "multi") ? h("ul", { style: "margin:0; padding-left:18px; color:var(--text-dim); font-size:14px; line-height:1.5" }, q.body.options.map(o => h("li", { text: o.text }))) : null,
      flipped ? h("div", { style: "font-size:16px; font-weight:700; color:var(--brass)", text: answerText(q) }) : null,
      flipped && q.explanation ? h("div", { class: "sb-explain", text: q.explanation }) : null);
    body.appendChild(card);
    const last = P.index === P.order.length - 1;
    const mark = knew => { x.r = { knew }; x.saved = false; x.checked = true; persist(P); flushAnswers(P).then(() => { if (last) finish(P); else go(P.index + 1); }); };
    if (!flipped) body.appendChild(h("button", { class: "sb-btn primary block", type: "button", onclick: () => { x._flip = true; go(P.index); }, text: "Show answer" }));
    else body.appendChild(h("div", { class: "sb-grid2" },
      h("button", { class: "sb-btn", type: "button", onclick: () => mark(false), text: "Didn't know it" }),
      h("button", { class: "sb-btn primary", type: "button", onclick: () => mark(true), text: "Knew it" })));
    body.appendChild(h("div", { class: "sb-row between" },
      h("button", { class: "sb-link", type: "button", onclick: () => openReader(q.lecture), text: `📖 Lecture ${q.lecture}: the lesson` }),
      h("button", { class: "sb-link", type: "button", disabled: P.index === 0, onclick: () => go(P.index - 1), text: "Previous card" })));
  }

  /** Finishes an attempt: saves answers, totals and breakdown, then shows results. */
  async function finish(P){
    if (P.finished) return;
    clearInterval(P.timerId);
    const ok = await flushAnswers(P);
    if (!ok) return;
    const byObj = {}, byType = {};
    P.order.forEach(qid => {
      const q = P.byId.get(qid), x = P.responses[qid];
      const right = !!(x && x.correct);
      const k = q.objective || `S${q.section}`;
      byObj[k] = byObj[k] || [0, 0]; byObj[k][1]++; if (right) byObj[k][0]++;
      byType[q.type] = byType[q.type] || [0, 0]; byType[q.type][1]++; if (right) byType[q.type][0]++;
    });
    try{
      await api(`/study/attempts/${P.attempt.id}`, { method: "PATCH", body: { finish: true, duration_sec: Math.min(86400, Math.round(elapsed(P))), breakdown: { byObjective: byObj, byType } } });
    } catch(e){
      if (e.status !== 409){ toast(e.message, "bad"); return; }
    }
    P.finished = true;
    lsSet(LS_PROGRESS, null);
    // Results replace the player (and anything opened over it); home refreshes underneath.
    const id = P.attempt.id;
    const at = stack.findIndex(e => e.player === P);
    if (at >= 0){ const removed = stack.splice(at); spare += removed.length; removed.forEach(e => { if (e.onLeave && e.player !== P) e.onLeave(); }); }
    try{ await loadCourseData(); } catch(e){ /* results still load from the attempt */ }
    openResults(id, true);
  }

  // ======================================================================================
  // Results and review
  // ======================================================================================

  /** Opens an attempt's results. replacing: the player's history entry is reused. */
  async function openResults(attemptId, replacing){
    const draw = (body, data) => renderResults(body, data);
    let data;
    try{ data = await api(`/study/attempts/${attemptId}`); }
    catch(e){ toast(e.message, "bad"); if (replacing) closeAll(); return; }
    if (replacing && !sheetEl) ensureSheet();
    push("Results", b => draw(b, data));
  }

  /** Draws results for a finished attempt. */
  function renderResults(body, data){
    const { attempt, questions, answers, quiz } = data;
    const c = S.course, ce = cert(c);
    const byQ = new Map(answers.map(a => [a.question_id, a]));
    const total = attempt.total || questions.length;
    const correct = attempt.correct || 0;
    const score = total ? correct / total : 0;
    const target = (c.target_pct || 85) / 100;
    const flagged = answers.filter(a => a.flagged).length;
    const titles = objectiveTitles(c);

    body.appendChild(h("div", { class: "sb-list", style: "gap:6px" },
      h("div", { class: "sb-eyebrow", text: `${MODE_NAMES[attempt.mode]} · ${quiz.title || "Quiz"}` }),
      h("div", { class: "sb-row", style: "align-items:baseline; gap:12px" },
        h("h2", { class: "sb-big", text: `${correct} of ${total}` }),
        h("span", { style: `font-size:20px; font-weight:700; color:var(${score >= target ? "--ok" : "--brass"})`, text: pct(score) })),
      h("div", { class: "sb-target", role: "img", "aria-label": `Score ${pct(score)}, target ${pct(target)}` }, h("i", { style: `width:${Math.round(score * 100)}%` }), h("b", { style: `left:${Math.round(target * 100)}%` })),
      h("div", { class: "sb-row between sb-dim" }, h("span", { text: `${duration(attempt.duration_sec)}${flagged ? ` · ${flagged} flagged` : ""}` }), h("span", { text: `Your target: ${c.target_pct}%` }))));

    // By objective (or section).
    const groups = new Map();
    questions.forEach(q => {
      const k = q.objective ? String(q.objective) : `S${q.section}`;
      if (!groups.has(k)) groups.set(k, { k, name: q.objective ? (titles.get(String(q.objective)) || `Objective ${q.objective}`) : ((c.sections || []).find(x => x.number === q.section) || {}).title || `Section ${q.section}`, right: 0, n: 0, lectures: new Set() });
      const g = groups.get(k); g.n++; g.lectures.add(q.lecture);
      const a = byQ.get(q.id); if (a && a.is_correct) g.right++;
    });
    const gl = Array.from(groups.values()).sort((a, b) => a.k < b.k ? -1 : 1);
    body.appendChild(h("section", { class: "sb-card", "aria-label": ce ? "By objective" : "By section" },
      h("h3", { class: "sb-h2", text: ce ? "By objective" : "By section" }),
      h("div", { style: "display:grid; grid-template-columns:auto minmax(0,1fr) auto auto; gap:8px 10px; align-items:center; font-size:12.5px" },
        gl.map(g => [
          h("span", { class: "sb-dim", style: "font-weight:700", text: g.k.startsWith("S") ? g.k.slice(1) : g.k }),
          h("span", { text: g.name }),
          h("span", { class: "sb-dim", text: `${g.right}/${g.n}` }),
          h("b", { class: g.right / g.n >= target ? "sb-good" : g.right / g.n < 0.6 ? "sb-badc" : "", text: pct(g.right / g.n) })]))));

    // By type (only when several types).
    const types = new Map();
    questions.forEach(q => { const t = types.get(q.type) || [0, 0]; t[1]++; const a = byQ.get(q.id); if (a && a.is_correct) t[0]++; types.set(q.type, t); });
    if (types.size > 1) body.appendChild(h("section", { class: "sb-card", "aria-label": "By question type" },
      h("h3", { class: "sb-h2", text: "By question type" }),
      h("div", { class: "sb-bars" }, Array.from(types.entries()).map(([t, [r, n]]) => [
        h("span", { class: "lbl", text: TYPE_NAMES[t] }), h("div", { class: "sb-bar" }, h("i", { class: r / n >= target ? "ok" : r / n < 0.6 ? "bad" : "", style: `width:${Math.round(100 * r / n)}%` })), h("span", { class: "sb-num", text: `${r}/${n}` })]))));

    const missed = questions.filter(q => { const a = byQ.get(q.id); return !a || !a.is_correct; });
    const sure = missed.filter(q => { const a = byQ.get(q.id); return a && a.confidence === "sure"; });
    const other = missed.filter(q => !sure.includes(q));
    const qRow = q => h("button", { class: "sb-item", type: "button", onclick: () => openReview(attempt.id, q.id) },
      h("span", { class: "main" }, h("span", { text: q.body.stem })), h("span", { class: "meta", text: q.objective || TYPE_SHORT[q.type] }));
    if (sure.length) body.appendChild(h("section", { class: "sb-card", style: "border-color:var(--err); background:var(--bad-soft)", "aria-label": "Sure, but wrong" },
      h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: `Sure, but wrong · ${sure.length}` }), h("span", { class: "sb-dim", text: "likely misconceptions" })),
      h("div", { class: "sb-list" }, sure.map(qRow))));
    if (other.length) body.appendChild(h("section", { class: "sb-list", "aria-label": "Missed" },
      h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: `${sure.length ? "Also missed" : "Missed"} · ${other.length}` }),
        h("button", { class: "sb-link", type: "button", onclick: () => openReview(attempt.id), text: "Review every answer" })),
      other.slice(0, 12).map(qRow)));
    if (!missed.length) body.appendChild(h("p", { class: "sb-note", text: "Every answer right. Nice work." }));

    // Actions.
    const weakGroups = gl.filter(g => g.right / g.n < target);
    const acts = h("div", { class: "sb-list" });
    if (missed.length && attempt.mode !== "flashcards") acts.appendChild(h("button", { class: "sb-btn primary block", type: "button", onclick: () => {
      const cfg = Object.assign(defaultConfig(), { preset: "retry", mode: "practice", title: `Retry missed · ${missed.length}`, count: missed.length, source: "bank" });
      buildAndStart(cfg, { ids: missed.filter(q => (S.bankById.get(q.id) || {}).status !== "retired").map(q => q.id) });
    }, text: `Retry the ${plural(missed.length, "missed question")}` }));
    const row = h("div", { class: "sb-grid2" });
    if (weakGroups.length) row.appendChild(h("button", { class: "sb-btn soft", type: "button", onclick: async () => {
      const lecs = Array.from(new Set(weakGroups.flatMap(g => Array.from(g.lectures))));
      const cfg = Object.assign(defaultConfig(), { preset: "regenerated", mode: "practice", source: "ai", count: Math.min(10, Math.max(4, weakGroups.length * 3)), types: ["single", "scenario", "multi", "fill"], title: `New questions · ${weakGroups.map(g => g.k).slice(0, 3).join(", ")}` });
      buildAndStart(cfg, { lectures: lecs });
    }, text: `New questions on ${weakGroups.slice(0, 2).map(g => g.k.startsWith("S") ? "section " + g.k.slice(1) : g.k).join(" and ")}${weakGroups.length > 2 ? "…" : ""}` }));
    row.appendChild(h("button", { class: "sb-btn soft", type: "button", onclick: () => openReview(attempt.id), text: "Review answers" }));
    acts.appendChild(row);
    acts.appendChild(h("button", { class: "sb-btn block", type: "button", onclick: () => closeAll(), text: "Done" }));
    if (ce) acts.appendChild(h("p", { class: "sb-dim", style: "text-align:center; margin:0", text: `Practice scores aren't the exam's scaled score${ce.passingScore ? ` (${ce.passingScore} of ${(ce.scale || "100-900").split("-").pop()} passes)` : ""}.` }));
    body.appendChild(acts);
  }

  /** Review every answer of an attempt (optionally scrolled to one question). */
  async function openReview(attemptId, focusId){
    let data;
    try{ data = await api(`/study/attempts/${attemptId}`); } catch(e){ return toast(e.message, "bad"); }
    let filter = focusId ? "all" : "all";
    push("Review answers", (body, ctx) => {
      const { attempt, questions, answers, quiz } = data;
      const byQ = new Map(answers.map(a => [a.question_id, a]));
      body.appendChild(h("div", { class: "sb-dim", text: `${quiz.title || "Quiz"} · ${MODE_NAMES[attempt.mode]} · ${shortDate(attempt.started_at)}${attempt.finished_at ? ` · ${attempt.correct}/${attempt.total}` : " · not finished"}` }));
      body.appendChild(seg(["all", "missed", "flagged"], v => ({ all: "All", missed: "Missed", flagged: "Flagged" })[v], filter, v => { filter = v; ctx.repaint(); }, "Show"));
      const order = quiz.question_ids.map(id => questions.find(q => q.id === id)).filter(Boolean);
      order.forEach((q, i) => {
        const a = byQ.get(q.id);
        if (filter === "missed" && a && a.is_correct) return;
        if (filter === "flagged" && !(a && a.flagged)) return;
        const shown = (a && a.shown_order) || shownOrder(q, quiz.seed, (quiz.config || {}).shuffleO !== false);
        const card = h("section", { class: "sb-card", id: `rv-${q.id}`, style: a && a.is_correct ? "border-color:var(--ok)" : "border-color:var(--err)" },
          h("div", { class: "sb-row between" },
            h("span", { class: "sb-eyebrow", text: `Question ${i + 1} · ${TYPE_SHORT[q.type]}` }),
            h("span", { class: a && a.is_correct ? "sb-good" : "sb-badc", text: !a ? "Not answered" : a.is_correct ? "Right" : "Wrong" })),
          q.body.scenario ? h("div", { class: "sb-scenario", text: q.body.scenario }) : null,
          h("p", { class: "sb-q-stem", style: "font-size:15px", text: q.body.stem }),
          attempt.mode === "flashcards"
            ? h("div", null, h("div", { class: "sb-dim", text: a ? (a.response && a.response.knew ? "You knew it." : "You didn't know it.") : "Not answered" }), h("div", { style: "font-weight:700; margin-top:4px", text: answerText(q) }))
            : answerArea(q, { r: a ? a.response : undefined }, shown, true, () => {}, () => {}),
          a && a.confidence ? h("div", { class: "sb-dim", text: `You were ${({ sure: "sure", unsure: "unsure", guess: "guessing" })[a.confidence]}.${a.time_sec ? ` ${a.time_sec}s.` : ""}` }) : null,
          explanationBlock(q, S.A.lecByNo.get(q.lecture), { r: a ? a.response : undefined }, null));
        body.appendChild(card);
      });
      if (focusId) setTimeout(() => { const el = document.getElementById(`rv-${focusId}`); if (el) el.scrollIntoView({ block: "start" }); focusId = null; }, 30);
    });
  }

  // ======================================================================================
  // Progress: attempts, trends, question bank
  // ======================================================================================

  /** Opens Progress on a tab: "attempts", "trends" or "bank". */
  function openProgress(tab){
    let cur = tab || "trends";
    const bankState = { q: "", status: "active", type: "all", shown: 60 };
    let modeFilter = "all";
    push("Progress", (body, ctx) => {
      body.appendChild(seg(["attempts", "trends", "bank"], v => ({ attempts: "Attempts", trends: "Trends", bank: "Question bank" })[v], cur, v => { cur = v; ctx.repaint(); }, "Progress views"));
      if (cur === "trends") renderTrends(body);
      else if (cur === "attempts"){
        body.appendChild(chips(["all", "practice", "exam", "flashcards"], v => v === "all" ? "All" : MODE_NAMES[v], v => v === modeFilter, v => { modeFilter = v; ctx.repaint(); }, { aria: "Mode" }));
        const list = S.attempts.filter(a => modeFilter === "all" || a.mode === modeFilter);
        body.appendChild(list.length ? h("div", { class: "sb-list" }, list.map(a => a.finished_at ? attemptRow(a) : h("button", { class: "sb-item", type: "button", onclick: () => openReview(a.id) },
          h("span", { class: "main" }, h("span", { text: (a.quiz && a.quiz.title) || "Quiz" }), h("small", { text: `${MODE_NAMES[a.mode]} · ${shortDate(a.started_at)} · not finished` })), h("span", { class: "meta", text: "—" })))) : h("p", { class: "sb-dim", text: "No quizzes yet." }));
      } else renderBank(body, ctx, bankState);
    });
  }

  /** Trends: totals, score trend, mastery, accuracy and time by type, study time, most missed. */
  function renderTrends(body){
    const A = S.A, c = S.course, ce = cert(c);
    body.appendChild(h("div", { class: "sb-grid3" },
      h("div", { class: "sb-stat" }, h("b", { text: String(A.facts.length) }), h("span", { text: "answers" })),
      h("div", { class: "sb-stat" }, h("b", { text: A.overall === null ? "–" : pct(A.overall) }), h("span", { text: "right overall" })),
      h("div", { class: "sb-stat" }, h("b", { text: duration(A.last4w) }), h("span", { text: "in 4 weeks" }))));

    // Score trend.
    const fin = A.finished.filter(a => a.mode !== "flashcards" && a.total);
    const trend = h("section", { class: "sb-card", "aria-label": "Score trend" });
    if (fin.length >= 2){
      const prac = fin.filter(a => a.mode === "practice");
      const first = prac.length ? Math.round(Number(prac[0].score_pct)) : null, lastv = prac.length ? Math.round(Number(prac[prac.length - 1].score_pct)) : null;
      trend.appendChild(h("h3", { class: "sb-h2", text: prac.length >= 2 ? (lastv > first ? `Scores are climbing: ${first}% to ${lastv}%` : lastv < first ? `Scores dipped: ${first}% to ${lastv}%` : `Scores holding at ${lastv}%`) : "Score per quiz" }));
      trend.appendChild(trendChart(fin, c.target_pct || 85));
      trend.appendChild(h("div", { class: "sb-row sb-dim", style: "gap:14px; font-size:11.5px" },
        h("span", null, h("span", { style: "display:inline-block; width:14px; height:2px; background:var(--brass); vertical-align:middle; margin-right:5px" }), "Practice"),
        h("span", null, h("span", { style: "display:inline-block; width:8px; height:8px; border-radius:5px; border:2px solid var(--text); vertical-align:middle; margin-right:5px" }), "Exam"),
        h("span", null, h("span", { style: "display:inline-block; width:14px; border-top:2px dashed var(--text); vertical-align:middle; margin-right:5px; opacity:.6" }), `Target ${c.target_pct}%`)));
    } else trend.appendChild(h("p", { class: "sb-dim", style: "margin:0", text: "Your score trend shows after two finished quizzes." }));
    body.appendChild(trend);

    // Mastery.
    const rows = ce ? A.domains.map(d => ({ label: `${d.id} · ${d.name}`, m: d.m, n: d.n, onclick: () => openBuilder({ subjects: { by: "domain", ids: [d.id] } }, true) }))
      : A.sections.map(x => ({ label: x.name, m: x.m, n: x.n, onclick: () => openBuilder({ subjects: { by: "section", ids: [x.id] } }, true) }));
    body.appendChild(h("section", { class: "sb-card", "aria-label": "Mastery" },
      h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: ce ? "Mastery by domain" : "Mastery by section" }), h("span", { class: "sb-dim", text: "last 20 answers" })),
      masteryBars(rows, A.target),
      ce && A.objectives.length ? h("details", { class: "sb-more" }, h("summary", { text: "By objective" }), h("div", null, masteryBars(A.objectives.sort((a, b) => a.id < b.id ? -1 : 1).map(o => ({ label: `${o.id} · ${o.name}`, m: o.m, n: o.n, onclick: () => openBuilder({ subjects: { by: "lecture", ids: o.lectures.map(String) } }, true) })), A.target))) : null));

    // By type.
    const typed = A.byType.filter(t => t.n);
    if (typed.length){
      const worst = typed.filter(t => t.n >= 3).sort((a, b) => a.acc - b.acc).slice(0, 2);
      body.appendChild(h("section", { class: "sb-card", "aria-label": "Accuracy by type" },
        h("h3", { class: "sb-h2", text: worst.length === 2 ? `${TYPE_NAMES[worst[0].type]} and ${TYPE_NAMES[worst[1].type].toLowerCase()} lag behind` : "Accuracy by type" }),
        h("div", { class: "sb-bars", style: "grid-template-columns:minmax(0,1fr) 92px 38px 52px" },
          h("span", { class: "sb-dim", text: "Type" }), h("span", { class: "sb-dim", text: "Right" }), h("span"), h("span", { class: "sb-num", text: "Median" }),
          typed.sort((a, b) => b.acc - a.acc).map(t => [
            h("span", { class: "lbl", text: TYPE_NAMES[t.type] }),
            h("div", { class: "sb-bar" }, h("i", { class: t.acc >= A.target ? "ok" : t.acc < 0.6 ? "bad" : "", style: `width:${Math.round(t.acc * 100)}%` })),
            h("span", { class: "sb-num", text: pct(t.acc) }),
            h("span", { class: "sb-num", title: t.slow ? `${t.slow} slow answers (over twice the median)` : null, text: t.median === null ? "–" : `${t.median}s${t.slow ? " ·" + t.slow : ""}` })]))));
    }

    // Study time by week.
    const weeks = Array.from(A.weekly.entries()).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-8);
    if (weeks.length){
      const max = Math.max(...weeks.map(w => w[1]), 60);
      body.appendChild(h("section", { class: "sb-card", "aria-label": "Study time by week" },
        h("h3", { class: "sb-h2", text: "Study time by week" }),
        h("div", { style: "display:flex; align-items:flex-end; gap:6px; height:80px" }, weeks.map(([wk, sec]) => h("div", { style: "flex:1; display:flex; flex-direction:column; align-items:center; gap:4px; height:100%; justify-content:flex-end" },
          h("span", { class: "sb-dim", style: "font-size:10.5px", text: duration(sec) }),
          h("div", { style: `width:100%; max-width:34px; border-radius:4px 4px 0 0; background:var(--brass); height:${Math.max(3, Math.round(56 * sec / max))}px` }),
          h("span", { class: "sb-dim", style: "font-size:10.5px", text: shortDate(wk + "T12:00:00") })))) ));
    }

    // Most missed and sure-but-wrong.
    if (A.mostMissed.length){
      body.appendChild(h("section", { class: "sb-list", "aria-label": "Most missed" },
        h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: "Most missed" }),
          h("button", { class: "sb-link", type: "button", onclick: () => { const ids = A.mostMissed.slice(0, 10).map(m => m.q.id); buildAndStart(Object.assign(defaultConfig(), { preset: "retry", title: "Most missed", count: ids.length, source: "bank" }), { ids }); }, text: "Practice these" })),
        A.mostMissed.slice(0, 6).map(m => h("div", { class: "sb-item", style: "cursor:default" }, h("span", { class: "main" }, h("span", { text: m.q.stem || "" })), h("span", { class: "sb-badc", style: "font-size:12px", text: `${m.info.right} of ${m.info.n}` })))));
    }
    if (A.sureWrong.length){
      body.appendChild(h("section", { class: "sb-list", "aria-label": "Sure but wrong" },
        h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: `Sure, but wrong · ${A.sureWrong.length}` }),
          h("button", { class: "sb-link", type: "button", onclick: () => { const ids = A.sureWrong.slice(0, 10).map(m => m.q.id); buildAndStart(Object.assign(defaultConfig(), { preset: "retry", title: "Sure, but wrong", count: ids.length, source: "bank" }), { ids }); }, text: "Review these first" })),
        A.sureWrong.slice(0, 5).map(m => h("div", { class: "sb-item", style: "cursor:default" }, h("span", { class: "main" }, h("span", { text: m.q.stem || "" })), h("span", { class: "meta", text: m.q.objective || "" })))));
    }
  }

  /** The score-per-quiz chart: practice line, exam dots, dashed target. */
  function trendChart(fin, targetPct){
    const W = 326, H = 146, L = 28, R = 318, T = 18, B = 118;
    const vals = fin.map(a => Number(a.score_pct));
    const lo = Math.max(0, Math.min(50, Math.floor(Math.min(...vals) / 10) * 10)), hi = 100;
    const y = v => B - (B - T) * (v - lo) / (hi - lo);
    const x = i => fin.length === 1 ? (L + R) / 2 : L + (R - L) * i / (fin.length - 1);
    const svg = s("svg", { width: "100%", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Score per quiz over ${fin.length} quizzes, from ${Math.round(vals[0])}% to ${Math.round(vals[vals.length - 1])}%; target ${targetPct}%` });
    [lo, Math.round((lo + hi) / 2), hi].forEach(v => {
      svg.appendChild(s("line", { x1: L, x2: R, y1: y(v), y2: y(v), stroke: "var(--line)" }));
      svg.appendChild(s("text", { x: 0, y: y(v) + 4, "font-size": 10.5, fill: "var(--text-dim)", "font-family": "sans-serif", text: String(v) }));
    });
    svg.appendChild(s("line", { x1: L, x2: R, y1: y(targetPct), y2: y(targetPct), stroke: "var(--text)", "stroke-dasharray": "4 4", opacity: 0.6 }));
    const pts = [];
    fin.forEach((a, i) => { if (a.mode === "practice") pts.push(`${x(i).toFixed(1)},${y(Number(a.score_pct)).toFixed(1)}`); });
    if (pts.length > 1) svg.appendChild(s("polyline", { points: pts.join(" "), fill: "none", stroke: "var(--brass)", "stroke-width": 2.5, "stroke-linejoin": "round" }));
    fin.forEach((a, i) => {
      if (a.mode === "exam") svg.appendChild(s("circle", { cx: x(i), cy: y(Number(a.score_pct)), r: 5, fill: "var(--bg)", stroke: "var(--text)", "stroke-width": 2 }));
      else svg.appendChild(s("circle", { cx: x(i), cy: y(Number(a.score_pct)), r: 3, fill: "var(--brass)" }));
    });
    const last = fin[fin.length - 1];
    svg.appendChild(s("text", { x: R - 4, y: y(Number(last.score_pct)) + (Number(last.score_pct) > hi - 12 ? 16 : -8), "text-anchor": "end", "font-size": 11, "font-weight": 700, fill: "var(--brass)", "font-family": "sans-serif", text: String(Math.round(Number(last.score_pct))) }));
    svg.appendChild(s("text", { x: L, y: 140, "font-size": 10.5, fill: "var(--text-dim)", "font-family": "sans-serif", text: shortDate(fin[0].started_at) }));
    svg.appendChild(s("text", { x: R, y: 140, "text-anchor": "end", "font-size": 10.5, fill: "var(--text-dim)", "font-family": "sans-serif", text: shortDate(last.started_at) }));
    return svg;
  }

  /** The question bank list with search and filters. */
  function renderBank(body, ctx, st){
    const A = S.A;
    const search = h("input", { class: "sb-input", type: "search", placeholder: "Search questions", "aria-label": "Search questions", value: st.q,
      oninput: e => { st.q = e.target.value; clearTimeout(st._t); st._t = setTimeout(() => { ctx.repaint(); const el = document.querySelector(".sb-sheet input[type=search]"); if (el){ el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250); } });
    body.appendChild(search);
    const counts = { active: 0, flagged: 0, retired: 0 };
    S.bank.forEach(q => { counts[q.status] = (counts[q.status] || 0) + 1; });
    body.appendChild(h("div", { class: "sb-row", style: "gap:8px; flex-wrap:wrap" },
      chips(["active", "flagged", "retired"], v => `${v[0].toUpperCase() + v.slice(1)} · ${counts[v] || 0}`, v => st.status === v, v => { st.status = v; st.shown = 60; ctx.repaint(); }, { aria: "Status" }),
      h("select", { class: "sb-input", style: "width:auto; min-height:36px", "aria-label": "Type", onchange: e => { st.type = e.target.value; ctx.repaint(); } },
        h("option", { value: "all", text: "All types" }), ALL_TYPES.map(t => h("option", { value: t, selected: st.type === t, text: TYPE_NAMES[t] })))));
    const needle = norm(st.q);
    const list = S.bank.filter(q => q.status === st.status && (st.type === "all" || q.type === st.type) && (!needle || norm(q.stem).includes(needle) || String(q.lecture) === needle || norm(q.objective) === needle))
      .sort((a, b) => a.lecture - b.lecture || (a.created_at < b.created_at ? -1 : 1));
    body.appendChild(h("div", { class: "sb-dim", text: `${plural(list.length, "question")}${st.status === "flagged" ? " · reported, out of rotation until you unflag or retire them" : ""}` }));
    body.appendChild(h("div", { class: "sb-list" }, list.slice(0, st.shown).map(q => {
      const i = A.qinfo.get(q.id);
      return h("button", { class: "sb-item", type: "button", onclick: () => openQuestion(q.id) },
        h("span", { class: "main" }, h("span", { text: q.stem || "" }), h("small", { text: `L${q.lecture}${q.objective ? " · " + q.objective : ""} · ${TYPE_SHORT[q.type]} · ${q.difficulty}${q.origin === "edited" ? " · edited" : ""}` })),
        h("span", { class: "meta", text: i ? `${i.right}/${i.n}` : "new" }));
    })));
    if (list.length > st.shown) body.appendChild(h("button", { class: "sb-btn block", type: "button", onclick: () => { st.shown += 100; ctx.repaint(); }, text: `Show more (${list.length - st.shown} left)` }));
  }

  /** One bank question: full view, stats, and Edit / Unflag / Retire / Another like this. */
  async function openQuestion(id){
    let q;
    try{ q = (await api(`/study/questions?course=${encodeURIComponent(S.course.id)}&ids=${id}&status=active,flagged,retired`)).questions[0]; } catch(e){ return toast(e.message, "bad"); }
    if (!q) return toast("That question isn't in the bank anymore.", "bad");
    let editing = false;
    push("Question", (body, ctx) => {
      const i = S.A.qinfo.get(q.id);
      body.appendChild(h("div", { class: "sb-row", style: "gap:6px; flex-wrap:wrap" },
        h("span", { class: "sb-pill", text: TYPE_NAMES[q.type] }), h("span", { class: "sb-pill", text: q.difficulty }),
        h("span", { class: "sb-pill", text: `Lecture ${q.lecture}${q.objective ? " · " + q.objective : ""}` }),
        h("span", { class: "sb-pill", text: q.status }), h("span", { class: "sb-pill", text: i ? `${i.right} of ${i.n} right` : "not answered yet" })));
      if (!editing){
        if (q.body.scenario) body.appendChild(h("div", { class: "sb-scenario", text: q.body.scenario }));
        body.appendChild(h("p", { class: "sb-q-stem", text: q.body.stem }));
        body.appendChild(h("div", { class: "sb-card" }, h("div", { class: "sb-eyebrow", text: "Answer" }), h("div", { style: "font-weight:700", text: answerText(q) }),
          (q.type === "single" || q.type === "scenario" || q.type === "multi") ? h("ul", { style: "margin:0; padding-left:18px; font-size:13.5px; line-height:1.5" }, q.body.options.map(o => h("li", { style: (Array.isArray(q.body.correct) ? q.body.correct.includes(o.id) : q.body.correct === o.id) ? "color:var(--ok); font-weight:700" : null, text: o.text }))) : null));
        body.appendChild(explanationBlock(q, S.A.lecByNo.get(q.lecture), null, null));
        const setStatus = async st => {
          try{ const res = await api(`/study/questions/${q.id}`, { method: "PATCH", body: { status: st } }); q = res.question; const idx = S.bankById.get(q.id); if (idx) idx.status = st; S.A = analyze(); ctx.repaint(); toast(st === "retired" ? "Retired: kept for past reviews, out of new quizzes." : st === "active" ? "Back in rotation." : "Flagged."); }
          catch(e){ toast(e.message, "bad"); }
        };
        body.appendChild(h("div", { class: "sb-grid2" },
          q.status !== "retired" ? h("button", { class: "sb-btn", type: "button", onclick: () => { editing = true; ctx.repaint(); }, text: "Edit" }) : null,
          q.status === "flagged" ? h("button", { class: "sb-btn soft", type: "button", onclick: () => setStatus("active"), text: "Unflag" }) : null,
          q.status === "retired" ? h("button", { class: "sb-btn soft", type: "button", onclick: () => setStatus("active"), text: "Restore" }) : h("button", { class: "sb-btn danger", type: "button", onclick: () => setStatus("retired"), text: "Retire" })));
        return;
      }
      // Edit form: texts only (ids and the answer key stay), saved as a new version.
      const f = {};
      const field = (label, value, key, multiline) => { const el = multiline ? h("textarea", { class: "sb-input", rows: 3, "aria-label": label }) : h("input", { class: "sb-input", type: "text", "aria-label": label }); el.value = value || ""; f[key] = el; return h("label", { class: "sb-list", style: "gap:4px" }, h("span", { class: "sb-dim", style: "font-weight:600", text: label }), el); };
      if (q.type === "scenario") body.appendChild(field("Scenario", q.body.scenario, "scenario", true));
      body.appendChild(field(q.type === "fill" ? "Question (keep one ____)" : "Question", q.body.stem, "stem", true));
      (q.body.options || []).forEach(o => body.appendChild(field(`Option ${o.id.toUpperCase()}${(Array.isArray(q.body.correct) ? q.body.correct.includes(o.id) : q.body.correct === o.id) ? " (right answer)" : ""}`, o.text, `opt_${o.id}`)));
      (q.body.items || []).forEach(it => body.appendChild(field(`Item ${it.id.slice(1)}`, it.text, `item_${it.id}`)));
      (q.body.matches || []).forEach(m => body.appendChild(field(`Match ${m.id.slice(1)}`, m.text, `match_${m.id}`)));
      (q.body.steps || []).forEach((st, k) => body.appendChild(field(`Step ${k + 1}`, st.text, `step_${st.id}`)));
      if (q.type === "fill") body.appendChild(field("Accepted answers (separate with /)", (q.body.accepted || []).join(" / "), "accepted"));
      body.appendChild(field("Explanation", q.explanation, "explanation", true));
      body.appendChild(h("p", { class: "sb-dim", text: "Saving makes a new version and retires this one, so past quizzes still show what was asked." }));
      body.appendChild(h("div", { class: "sb-grid2" },
        h("button", { class: "sb-btn", type: "button", onclick: () => { editing = false; ctx.repaint(); }, text: "Cancel" }),
        h("button", { class: "sb-btn primary", type: "button", onclick: async e => {
          const edit = { stem: f.stem.value, explanation: f.explanation.value };
          if (f.scenario) edit.scenario = f.scenario.value;
          if (f.accepted) edit.accepted = f.accepted.value.split("/").map(x => x.trim()).filter(Boolean);
          const pick = (prefix, list) => { const o = {}; (list || []).forEach(x => { if (f[prefix + x.id]) o[x.id] = f[prefix + x.id].value; }); return o; };
          edit.options = pick("opt_", q.body.options); edit.items = pick("item_", q.body.items); edit.matches = pick("match_", q.body.matches); edit.steps = pick("step_", q.body.steps);
          e.currentTarget.disabled = true;
          try{
            const res = await api(`/study/questions/${q.id}`, { method: "PATCH", body: { edit } });
            const old = S.bankById.get(q.id); if (old) old.status = "retired";
            const idx = indexOf(res.question); S.bank.push(idx); S.bankById.set(idx.id, idx);
            S.A = analyze();
            q = res.question; editing = false; ctx.repaint(); toast("Saved as a new version.");
          } catch(err){ toast(err.message, "bad"); e.currentTarget.disabled = false; }
        }, text: "Save" })));
    });
  }

  // ======================================================================================
  // Lectures and the reader
  // ======================================================================================

  /** The lecture list, by section, with question counts and mastery. */
  function openLectures(){
    push("Lectures", body => {
      const A = S.A;
      const qcount = new Map();
      A.active.forEach(q => qcount.set(q.lecture, (qcount.get(q.lecture) || 0) + 1));
      (S.course.sections || []).forEach(sec => {
        body.appendChild(h("h3", { class: "sb-h2", style: "margin-top:6px", text: `${sec.number} · ${sec.title}` }));
        body.appendChild(h("div", { class: "sb-list" }, (sec.lectures || []).map(l => {
          const fs = A.byLecture.get(String(l.number)) || [];
          const m = mastery(fs);
          return h("button", { class: "sb-item", type: "button", onclick: () => openReader(l.number) },
            h("span", { class: "main" }, h("span", { text: `${l.number} · ${l.title}` }),
              h("small", { text: `${l.objective ? "OB " + l.objective + " · " : ""}${l.durationMin ? l.durationMin + " min · " : ""}${l.transcriptStatus === "missing" ? "no transcript" : plural(qcount.get(l.number) || 0, "question")}` })),
            h("span", { class: m === null ? "meta" : m >= A.target ? "sb-good" : m < 0.6 ? "sb-badc" : "meta", text: m === null ? (fs.length ? `${fs.length} ans.` : "") : pct(m) }));
        })));
      });
    });
  }

  /** The lecture reader: transcript, links, Quiz me, previous / next. */
  function openReader(number){
    const all = lectures(S.course);
    let idx = all.findIndex(l => l.number === number);
    if (idx < 0) return toast("That lecture isn't in this course.", "bad");
    const cache = new Map();
    push(`Lecture ${number}`, async (body, ctx) => {
      const l = all[idx];
      const bar = document.getElementById("sbSheetTitle");
      if (bar) bar.textContent = `Lecture ${l.number}`;
      body.appendChild(h("div", { class: "sb-eyebrow", text: `Section ${l.section} · ${l.sectionTitle}` }));
      body.appendChild(h("h2", { class: "sb-title", text: l.title }));
      body.appendChild(h("div", { class: "sb-row", style: "gap:6px; flex-wrap:wrap" },
        l.objective ? h("span", { class: "sb-pill", text: `Objective ${l.objective}` }) : null,
        l.durationMin ? h("span", { class: "sb-pill", text: `${l.durationMin} min` }) : null,
        l.lesson.url ? outLink(l.lesson.url, `${lessonLabel(l.lesson)} ↗`) : null,
        l.hasText ? h("button", { class: "sb-btn small soft", type: "button", onclick: () => startQuick({ lectures: [l.number], count: 5, title: `Lecture ${l.number}: ${l.title}` }), text: "Quiz me on this" }) : null));
      // Chapters: named points in the lesson, each opening the lesson there.
      if (l.lesson.chapters.length){
        body.appendChild(h("h3", { class: "sb-h2", style: "margin-top:4px", text: "In this lesson" }));
        body.appendChild(h("div", { class: "sb-list sb-chapters", style: "gap:2px" }, l.lesson.chapters.map(c => {
          const href = c.url || (c.start !== undefined ? lessonAt(l.lesson, c.start) : null) || (c.anchor && l.lesson.url ? l.lesson.url.split("#")[0] + "#" + c.anchor : null);
          const label = `${c.start !== undefined ? clock(c.start) + " · " : ""}${c.title}`;
          return href ? outLink(href, `${label} ↗`, "sb-link") : h("span", { class: "sb-dim", text: label });
        })));
      }
      // Materials: slides, files, articles and the like that go with the lesson.
      if (l.lesson.resources.length){
        body.appendChild(h("h3", { class: "sb-h2", style: "margin-top:4px", text: "Materials" }));
        body.appendChild(h("div", { class: "sb-list sb-materials", style: "gap:4px" }, l.lesson.resources.map(r =>
          h("div", null, outLink(r.url, `${r.title} ↗`, "sb-link"), r.note ? h("div", { class: "sb-dim", style: "font-size:12px", text: r.note }) : null))));
      }
      const text = h("div", { class: "sb-reader", "aria-live": "polite" }, h("p", { class: "sb-dim", text: "Loading the transcript…" }));
      body.appendChild(text);
      body.appendChild(h("div", { class: "sb-grid2" },
        h("button", { class: "sb-btn", type: "button", disabled: idx === 0, onclick: () => { idx--; ctx.repaint(); }, text: "‹ Previous" }),
        h("button", { class: "sb-btn", type: "button", disabled: idx === all.length - 1, onclick: () => { idx++; ctx.repaint(); }, text: "Next ›" })));
      try{
        let lec = cache.get(l.number);
        if (!lec){ lec = await fullLecture(l.number); cache.set(l.number, lec); }
        text.replaceChildren();
        if (!lec.transcript){ text.appendChild(h("p", { class: "sb-note", text: "This lecture has no transcript (the captions weren't available when the course was imported)." })); return; }
        text.appendChild(h("p", { class: "sb-dim", style: "font-size:12px", text: "Automatic captions, lightly tidied. Expect the odd misheard word." }));
        lec.transcript.split(/\n\s*\n/).forEach(p => text.appendChild(h("p", { text: p.trim() })));
      } catch(e){ text.replaceChildren(h("p", { class: "sb-note bad", text: e.message })); }
    });
  }

  // ======================================================================================
  // Settings, import and the starter bank
  // ======================================================================================

  /** Course settings: exam date and target, today's AI allowance. */
  function openSettings(){
    push("Course settings", body => {
      const c = S.course;
      const date = h("input", { class: "sb-input", type: "date", value: c.exam_date || "", "aria-label": "Exam date" });
      const target = h("select", { class: "sb-input", "aria-label": "Target score" }, [60, 65, 70, 75, 80, 85, 90, 95, 100].map(v => h("option", { value: String(v), selected: v === c.target_pct, text: `${v}%` })));
      const q = S.stats.quota || {};
      const line = k => q[k] ? `${q[k].used} of ${q[k].limit}` : "—";
      body.appendChild(h("label", { class: "sb-list", style: "gap:4px" }, h("span", { class: "sb-h2", text: "Exam date" }), date, h("span", { class: "sb-dim", text: "Home counts down to it and paces the lectures you haven't practised." })));
      body.appendChild(h("label", { class: "sb-list", style: "gap:4px" }, h("span", { class: "sb-h2", text: "Target score" }), target, h("span", { class: "sb-dim", text: "Results and charts compare against it. Subjects below it count as weak." })));
      body.appendChild(h("button", { class: "sb-btn primary", type: "button", onclick: async e => {
        e.currentTarget.disabled = true;
        try{
          const res = await api(`/study/courses/${encodeURIComponent(c.id)}`, { method: "PATCH", body: { exam_date: date.value || null, target_pct: Number(target.value) } });
          Object.assign(c, res.course); S.A = analyze(); toast("Saved."); pop();
        } catch(err){ toast(err.message, "bad"); e.currentTarget.disabled = false; }
      }, text: "Save" }));
      body.appendChild(h("hr", { class: "sb-hr" }));
      body.appendChild(h("div", { class: "sb-list" }, h("h3", { class: "sb-h2", text: "Today's AI allowance" }),
        h("div", { class: "sb-dim", text: `New questions: ${line("generate")} · Ask why: ${line("explain")} · Starter bank: ${line("starter")}. It resets at midnight UTC.` })));
      body.appendChild(h("div", { class: "sb-list" }, h("h3", { class: "sb-h2", text: "About this course" }),
        h("div", { class: "sb-dim", text: `${c.provider || ""}${c.extracted_on ? ` · captured ${c.extracted_on}` : ""} · ${lectures(c).length} lectures · ${S.bank.filter(x => x.status !== "retired").length} questions in the bank.` }),
        (c.notes || []).length ? h("ul", { class: "sb-dim", style: "margin:0; padding-left:18px" }, c.notes.map(n => h("li", { text: n }))) : null,
        c.course_url ? h("a", { class: "sb-link", href: c.course_url, target: "_blank", rel: "noopener", text: "Course page ↗" }) : null));
    });
  }

  /** The Organize-only tools card on home. */
  function toolsCard(){
    const c = S.course;
    const lecs = lectures(c).filter(l => l.hasText);
    const per = new Map();
    S.bank.forEach(q => per.set(q.lecture, (per.get(q.lecture) || 0) + 1));
    const need = lecs.filter(l => (per.get(l.number) || 0) < 3);
    const quota = (S.stats.quota && S.stats.quota.starter) || { used: 0, limit: 0 };
    return h("section", { class: "sb-card", style: "border-style:dashed", "aria-label": "Course tools" },
      h("div", { class: "sb-row between" }, h("h3", { class: "sb-h2", text: "Course tools" }), h("span", { class: "sb-pill", text: "Organize" })),
      h("p", { class: "sb-dim", style: "margin:0", text: need.length ? `${plural(need.length, "lecture")} ${need.length === 1 ? "has" : "have"} fewer than 3 questions. The starter bank writes about ${need.reduce((a, l) => a + 3 - (per.get(l.number) || 0), 0)} questions, 3 per lecture (${quota.limit - quota.used} left today).` : "Every lecture has its starter questions." }),
      h("div", { class: "sb-grid2" },
        h("button", { class: "sb-btn", type: "button", onclick: openImport, text: "Import course" }),
        h("button", { class: "sb-btn soft", type: "button", disabled: !need.length, onclick: () => openStarter(), text: "Build starter bank" })));
  }

  /** Import course: pick a package, preview it, then upload the course and its lectures. */
  function openImport(){
    let pkg = null, info = null, err = null, busy = null;
    push("Import course", (body, ctx) => {
      body.appendChild(h("p", { class: "sb-dim", text: "Choose a My PD course package (a .json file in the mypd.course/v1 format). The course and its transcripts go to Study Buddy's private tables, which only the relay can read. Nothing is added to the public library." }));
      body.appendChild(h("input", { class: "sb-input", style: "padding-top:10px", type: "file", accept: ".json,application/json,.txt", "aria-label": "Course package", onchange: async e => {
        const file = e.target.files[0]; if (!file) return;
        err = null; pkg = null;
        try{
          const text = await file.text();
          pkg = JSON.parse(text);
          if (pkg.schema !== "mypd.course/v1") throw new Error("This file isn't a My PD course package (schema mypd.course/v1).");
          if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(pkg.id || "")) throw new Error("The package's id must be lowercase letters, digits and dashes.");
          const ls = (pkg.sections || []).flatMap(sx => sx.lectures || []);
          info = { size: text.length, sections: (pkg.sections || []).length, lectures: ls.length, missing: ls.filter(l => !l.transcript || l.transcriptStatus === "missing"),
            chars: ls.reduce((a, l) => a + (l.transcript || "").length, 0), exists: S.courses.some(x => x.id === pkg.id) };
        } catch(ex){ err = ex.message; pkg = null; }
        ctx.repaint();
      } }));
      if (err) body.appendChild(h("p", { class: "sb-note bad", text: err }));
      if (pkg && info){
        const ce = cert(pkg);
        body.appendChild(h("section", { class: "sb-card" },
          h("div", { class: "sb-eyebrow", text: info.exists ? "Update an imported course" : "New course" }),
          h("h3", { class: "sb-title", style: "font-size:19px", text: pkg.title }),
          h("div", { class: "sb-dim", text: `${pkg.provider || ""}${pkg.extractedOn ? ` · captured ${pkg.extractedOn}` : ""}` }),
          h("div", { class: "sb-grid3" },
            h("div", { class: "sb-stat" }, h("b", { text: String(info.sections) }), h("span", { text: "sections" })),
            h("div", { class: "sb-stat" }, h("b", { text: String(info.lectures) }), h("span", { text: "lectures" })),
            h("div", { class: "sb-stat" }, h("b", { text: `${Math.round(info.chars / 1000)}k` }), h("span", { text: "transcript characters" }))),
          ce ? h("div", { class: "sb-dim", text: `Certification: ${ce.name}${ce.exam ? " " + ce.exam : ""}, ${ce.domains.length} domains.` }) : null,
          info.missing.length ? h("div", { class: "sb-dim", text: `No transcript: ${info.missing.map(l => `lecture ${l.number}`).join(", ")}. Those lectures get no questions.` }) : null,
          info.exists ? h("div", { class: "sb-dim", text: "Re-importing keeps the question bank, quiz history, exam date and target." }) : null));
        const bar = h("div", { class: "sb-progress", hidden: true }, h("i", { style: "width:0%" }));
        const line = h("p", { class: "sb-dim", role: "status", "aria-live": "polite" });
        const go = h("button", { class: "sb-btn primary block", type: "button", onclick: async () => {
          go.disabled = true; bar.hidden = false;
          try{
            busy = true;
            const meta = JSON.parse(JSON.stringify(pkg));
            meta.transcriptsSeparate = true;
            // Text travels in the lecture batches: transcripts and caption cues. A lecture with
            // cues is marked timed so the course list knows (the cues stay private).
            meta.sections.forEach(sx => (sx.lectures || []).forEach(l => { delete l.transcript; if (Array.isArray(l.cues) && l.cues.length) l.timed = true; delete l.cues; }));
            line.textContent = "Saving the course…";
            await api("/study/courses", { method: "POST", body: meta });
            const all = pkg.sections.flatMap(sx => (sx.lectures || []).map(l => Object.assign({ section: sx.number }, l)));
            // Caption cues roughly double a lecture's size, so those batches are smaller.
            const step = all.some(l => Array.isArray(l.cues) && l.cues.length) ? 10 : 20;
            for (let i = 0; i < all.length; i += step){
              line.textContent = `Saving lectures ${i + 1}–${Math.min(all.length, i + step)} of ${all.length}…`;
              await api(`/study/courses/${encodeURIComponent(pkg.id)}/lectures`, { method: "POST", body: { lectures: all.slice(i, i + step) } });
              bar.firstChild.style.width = `${Math.round(100 * Math.min(all.length, i + step) / all.length)}%`;
            }
            lsSet(LS_COURSE, pkg.id);
            line.textContent = "Imported. Loading…";
            await load(true);
            busy = false;
            toast(`Imported ${pkg.title}.`);
            closeAll();
            if (window.MyPD.organizing()) setTimeout(() => toast("Next: Build starter bank, under Course tools."), 4000);
          } catch(ex){ busy = false; line.textContent = ex.message; line.className = "sb-note bad"; go.disabled = false; }
        }, text: info.exists ? "Update course" : "Import course" });
        body.appendChild(go); body.appendChild(bar); body.appendChild(line);
      }
    }, { onLeave: () => { if (busy) toast("The import keeps going only while this screen is open.", "bad"); } });
  }

  /**
   * Build starter bank: about 3 questions per lecture, written in batches of 3 lectures
   * (three batches at a time). Safe to stop and resume: it only targets lectures under 3.
   */
  function openStarter(){
    const run = { active: false, stop: false, done: 0, saved: 0, errors: [], total: 0 };
    push("Starter bank", (body, ctx) => {
      const per = new Map();
      S.bank.forEach(q => per.set(q.lecture, (per.get(q.lecture) || 0) + 1));
      const need = lectures(S.course).filter(l => l.hasText && (per.get(l.number) || 0) < 3);
      const quota = (S.stats.quota && S.stats.quota.starter) || { used: 0, limit: 0 };
      body.appendChild(h("p", { class: "sb-dim", text: "Study Buddy writes about 3 questions for every lecture (single answer, scenario, multiple select, true or false, fill in the blank), each checked against its lecture's transcript. With the bank built, quizzes, reviews and exam simulations start straight away instead of waiting for new questions." }));
      body.appendChild(h("p", { class: "sb-dim", text: `It runs while this screen stays open (a long course takes several minutes). Stop any time: next time it carries on with the lectures that still need questions. It uses the starter allowance (${quota.limit} a day), not the everyday one.` }));
      const bar = h("div", { class: "sb-progress" }, h("i", { style: `width:${run.total ? Math.round(100 * run.done / run.total) : 0}%` }));
      const line = h("p", { class: "sb-dim", role: "status", "aria-live": "polite", text: run.active ? `Writing… ${run.saved} questions saved, ${run.done} of ${run.total} batches done.` : need.length ? `${plural(need.length, "lecture")} to go. Today's starter allowance: ${quota.limit - quota.used} questions.` : "Done: every lecture has its starter questions." });
      run.ui = { bar, line };   // the batch loop updates whichever drawing is current
      body.appendChild(bar); body.appendChild(line);
      if (run.errors.length) body.appendChild(h("p", { class: "sb-note bad", text: run.errors.slice(-3).join(" · ") }));
      const btn = h("button", { class: "sb-btn primary block", type: "button", disabled: !need.length && !run.active, onclick: async () => {
        if (run.active){ run.stop = true; btn.textContent = "Stopping after the current batches…"; btn.disabled = true; return; }
        run.active = true; run.stop = false; run.errors = [];
        const batches = [];
        for (let i = 0; i < need.length; i += 3) batches.push(need.slice(i, i + 3).map(l => l.number));
        run.total = batches.length; run.done = 0;
        ctx.repaint();
        const one = async lecs => {
          if (run.stop) return;
          const want = lecs.reduce((a, n) => a + 3 - (per.get(n) || 0), 0);
          for (let attempt = 0; attempt < 2; attempt++){
            try{
              const out = await api("/study/generate", { method: "POST", timeout: WRITE_TIMEOUT_MS, body: { course: S.course.id, lectures: lecs, count: Math.min(10, want), types: STARTER_TYPES, difficulty: "mixed", origin: "starter" } });
              (out.questions || []).forEach(n => { const idx = indexOf(n); S.bank.push(idx); S.bankById.set(idx.id, idx); });
              run.saved += (out.questions || []).length;
              break;
            } catch(e){
              if (e.status === 429){ run.stop = true; run.errors.push(e.message); break; }
              if (attempt === 1) run.errors.push(`Lectures ${lecs.join(", ")}: ${e.message}`);
            }
          }
          run.done++;
          run.ui.bar.firstChild.style.width = `${Math.round(100 * run.done / run.total)}%`;
          run.ui.line.textContent = `Writing… ${run.saved} questions saved, ${run.done} of ${run.total} batches done.`;
        };
        for (let i = 0; i < batches.length && !run.stop; i += 3) await Promise.all(batches.slice(i, i + 3).map(one));
        run.active = false;
        try{ S.stats = await api(`/study/stats?course=${encodeURIComponent(S.course.id)}`); } catch(e){}
        S.A = analyze();
        toast(`Starter bank: ${run.saved} questions added.`);
        if (stack.length && stack[stack.length - 1].title === "Starter bank") ctx.repaint(true);
      }, text: run.active ? "Stop" : need.length ? "Build starter bank" : "Nothing to do" });
      body.appendChild(btn);
    }, { onLeave: () => { if (run.active){ run.stop = true; toast("Starter bank paused. Open it again to carry on."); } } });
  }

  // ======================================================================================
  // Start-up
  // ======================================================================================

  /** Adds the styles and listens for Organize changes. */
  function init(){
    if (!window.MyPD) return;
    document.head.appendChild(h("style", { id: "studyBuddyCss", text: CSS }));
    const r = document.getElementById("studyRoot");
    if (r) r.classList.add("sb-root");
    window.MyPD.onOrganize(() => { if (root && !root.hidden) renderHome(); });
  }

  window.StudyBuddy = {
    show, hide,
    /** Test and guide hooks: the current analysis and a forced reload. */
    _state: S, _reload: async () => { S.loaded = false; await load(true); renderHome(); },
    _grade: grade
  };
  init();
})();
