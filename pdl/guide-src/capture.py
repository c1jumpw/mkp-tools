"""Photographs the real My PD app (live index.html) against the mock library in mockdata.py.

Every network request is answered locally; anything not explicitly mocked is aborted, so
nothing can reach the real repo or relay. Writes out PNG screenshots plus callout
positions (as % of the frame) in shots.json.

usage: python3 capture.py <app_html> <out_dir> [only_id ...]

VERSION HISTORY
  v1  2026-10-30  First capture of every screen for the guide.
  v2  2026-11-20  What's new shots; suppresses What's new elsewhere; range requests for media.
  v3  2026-11-22  Moved to c3jumpw/mkp-tools/pdl/guide-src.
  v4  2026-12-07  System map shots (system.html with healthy live checks) and its header button.
  v5  2026-12-07  Study Buddy shots: serves study.js and sends /study/ calls to a mock relay
                  (pdl-relay/test/mock-relay.mjs --demo) holding the invented sample course.
  v6  2026-12-08  Serves figure.js; Vault figure shots (a topic with a saved figure, From a chat).
  v7  2026-12-08  A topic with a marked table and cards (vault-figure-rich).
  v8  2026-12-08  Study lesson links: the player's lesson pill and Watch link; study-lesson.
"""
import json, os, sys, datetime
from urllib.parse import urlparse, unquote, parse_qs
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mockdata as M

APP_HTML, OUT = sys.argv[1], sys.argv[2]
ONLY = set(sys.argv[3:])
os.makedirs(OUT, exist_ok=True)
ASSETS = os.path.join(HERE, "assets")
COVER_DIR = os.path.join(ASSETS, "covers")
MP3 = open(os.path.join(ASSETS, "silence.mp3"), "rb").read()
WEBM = open(os.path.join(ASSETS, "sunrise.webm"), "rb").read()
APP_SRC = open(APP_HTML, "rb").read()
APP_DIR = os.path.dirname(os.path.abspath(APP_HTML))
SYSTEM_FILES = {"/pdl/system.html": "text/html; charset=utf-8", "/pdl/system-map.json": "application/json",
                "/pdl/study.js": "text/javascript; charset=utf-8", "/pdl/figure.js": "application/javascript"}
# Study Buddy's /study/ calls go to a mock relay started in run() (the real Worker code over
# fake Supabase and Gemini, with the invented sample course and a few weeks of history).
STUDY = {"port": None, "proc": None}
STUDY_NOW = datetime.datetime(2026, 12, 7, 13, 0, tzinfo=datetime.timezone(datetime.timedelta(hours=-5)))


def study_forward(route, request, u):
    """Sends one /study/ request to the mock relay with its test app key."""
    import urllib.request, urllib.error
    req = urllib.request.Request(f"http://127.0.0.1:{STUDY['port']}{u.path}{'?' + u.query if u.query else ''}",
                                 data=request.post_data_buffer if request.method not in ("GET", "HEAD") else None,
                                 method=request.method, headers={"X-App-Key": "app-key-test", "Content-Type": "application/json"})
    try:
        r = urllib.request.urlopen(req, timeout=30); status, body = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, body = e.code, e.read()
    return route.fulfill(status=status, headers=dict(CORS, **{"Content-Type": "application/json"}), body=body)


def start_study_relay():
    """Starts the mock relay (node) on a free port and waits for it."""
    import socket, subprocess, time, urllib.request
    sock = socket.socket(); sock.bind(("127.0.0.1", 0)); port = sock.getsockname()[1]; sock.close()
    script = os.path.join(HERE, "..", "..", "pdl-relay", "test", "mock-relay.mjs")
    STUDY["proc"] = subprocess.Popen(["node", script, str(port), "--demo", "--now=" + STUDY_NOW.isoformat()], stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    for _ in range(80):
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/health", headers={"X-App-Key": "app-key-test"}), timeout=1)
            STUDY["port"] = port
            return
        except Exception:
            time.sleep(0.25)
    raise SystemExit("the Study Buddy mock relay didn't start")
TECH_HASH = __import__("re").search(rb'TECH_HASH = "([0-9a-f]{64})"', open(os.path.join(APP_DIR, "system.html"), "rb").read()).group(1).decode()
GUIDE_SRC = None
CHANGELOG_SRC = open(os.environ["CHANGELOG_JSON"], "rb").read() if os.environ.get("CHANGELOG_JSON") else None
W, H = 390, 844
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS"}
UNHANDLED = []

ALL_FILES = {e["path"]: e for entries in M.FOLDERS.values() for e in entries}


def fulfill_json(route, obj, status=200):
    route.fulfill(status=status, headers=dict(CORS, **{"Content-Type": "application/json"}), body=json.dumps(obj))


def sort_rows(rows, sort, name_key):
    key, _, direction = (sort or "created_at.desc").partition(".")
    if key in ("term", "topic", "title"):
        key = name_key
    rows = sorted(rows, key=lambda r: (r.get(key) or "").lower() if isinstance(r.get(key), str) else r.get(key))
    return list(reversed(rows)) if direction == "desc" else rows


def media(route, request, data, ctype):
    rng = request.headers.get("range")
    base = dict(CORS, **{"Content-Type": ctype, "Accept-Ranges": "bytes"})
    if rng and rng.startswith("bytes="):
        a, _, b = rng[6:].partition("-")
        start = int(a or 0)
        end = min(int(b) if b else len(data) - 1, len(data) - 1)
        return route.fulfill(status=206, body=data[start:end + 1], headers=dict(base, **{
            "Content-Range": f"bytes {start}-{end}/{len(data)}", "Content-Length": str(end - start + 1)}))
    return route.fulfill(status=200, headers=base, body=data)


def handler(route, request):
    u = urlparse(request.url)
    host, method = u.hostname, request.method
    if method == "OPTIONS":
        return route.fulfill(status=204, headers=CORS)
    if host == "app.local":
        if u.path in ("/pdl/", "/pdl/index.html"):
            return route.fulfill(status=200, headers={"Content-Type": "text/html; charset=utf-8"}, body=APP_SRC)
        if u.path == "/pdl/changelog.json" and CHANGELOG_SRC:
            return route.fulfill(status=200, headers={"Content-Type": "application/json"}, body=CHANGELOG_SRC)
        if u.path in SYSTEM_FILES:
            return route.fulfill(status=200, headers={"Content-Type": SYSTEM_FILES[u.path]},
                                 body=open(os.path.join(APP_DIR, u.path.split("/")[-1]), "rb").read())
        if u.path == "/pdl/guide.html" and GUIDE_SRC:
            return route.fulfill(status=200, headers={"Content-Type": "text/html; charset=utf-8"}, body=GUIDE_SRC)
        return route.fulfill(status=404, body="nope")
    if host == "api.github.com" and u.path == "/repos/c1jumpw/mkp-tools":
        return route.fulfill(status=200, headers=dict(CORS, **{"Content-Type": "application/json", "x-ratelimit-remaining": "57",
                                                             "Access-Control-Expose-Headers": "x-ratelimit-remaining"}),
                             body=json.dumps({"full_name": "c1jumpw/mkp-tools"}))
    if host == "c1jumpw.github.io":
        return route.fulfill(status=200, headers=dict(CORS, **{"Content-Type": "text/html"}), body="<title>My PD has moved</title>My PD has moved")
    if host == "api.github.com":
        p = unquote(u.path[len("/repos/c1jumpw/mkp-tools/contents/"):])
        if p in M.FOLDERS:
            return fulfill_json(route, M.FOLDERS[p])
        if p in ALL_FILES:
            return fulfill_json(route, ALL_FILES[p])
        return fulfill_json(route, {"message": "Not Found"}, 404)
    if host == "raw.githubusercontent.com":
        p = unquote(u.path[len("/c1jumpw/mkp-tools/main/"):])
        if p in M.COVERS:
            return route.fulfill(status=200, headers=dict(CORS, **{"Content-Type": "image/jpeg"}),
                                 body=open(os.path.join(COVER_DIR, M.COVERS[p] + ".jpg"), "rb").read())
        if p.endswith(".collection-covers/morning-ritual.jpg"):
            return route.fulfill(status=200, headers=dict(CORS, **{"Content-Type": "image/jpeg"}),
                                 body=open(os.path.join(COVER_DIR, "banner.jpg"), "rb").read())
        name = p.split("/")[-1]
        if p.endswith(".summary.json"):
            base = name[: -len(".summary.json")]
            if base in M.SUMMARIES:
                return fulfill_json(route, {"text": M.SUMMARIES[base]})
        if p.endswith(".transcript.json") and name.startswith("B. The_High"):
            return fulfill_json(route, M.TRANSCRIPT_B)
        if p.endswith(".collections.json"):
            return fulfill_json(route, M.COLLECTIONS)
        if p.endswith(".md"):
            return route.fulfill(status=200, headers=dict(CORS, **{"Content-Type": "text/plain"}), body=M.MARKDOWN_DOC)
        return route.fulfill(status=404, headers=CORS, body="404")
    if host == "cdn.jsdelivr.net":
        p = unquote(u.path)
        if p.endswith(".mp4"):
            return media(route, request, WEBM, "video/webm")
        if p.endswith((".m4a", ".mp3")):
            return media(route, request, MP3, "audio/mpeg")
        if p.endswith(".collections.json"):
            return fulfill_json(route, M.COLLECTIONS)
        return route.fulfill(status=404, headers=CORS, body="404")
    if host == "purge.jsdelivr.net":
        return fulfill_json(route, {})
    if host == "pdl-relay.c1-jumpw.workers.dev":
        p = unquote(u.path)
        q = parse_qs(u.query)
        if p.startswith("/study/") and STUDY["port"]:
            return study_forward(route, request, u)
        if method == "GET" and p == "/study/courses":   # the System map's Study Buddy check
            return fulfill_json(route, {"courses": [{"id": "security-foundations-sample"}]})
        if method == "GET" and p == "/health":
            return fulfill_json(route, {"ok": True, "version": 3, "owner": "c1jumpw", "repo": "mkp-tools", "branch": "main",
                                        "allowed": ["pdl/media"], "vaultConfigured": True, "definitionsConfigured": True,
                                        "studyConfigured": True, "studyVersion": 1})
        if method == "GET" and p == "/contents/pdl/media/.collections.json":
            return fulfill_json(route, {"content": M.b64json(M.COLLECTIONS), "sha": "c0ffee"})
        if method == "GET" and p == "/contents/pdl/media/trash/.trash-meta.json":
            return fulfill_json(route, {"content": M.b64json(M.TRASH_META), "sha": "7ra54"})
        if method == "GET" and p in ("/vault", "/topics", "/ideas"):
            rows, key = {"/vault": (M.TERMS, "term"), "/topics": (M.TOPICS, "topic"), "/ideas": (M.IDEAS, "title")}[p]
            s = (q.get("search") or [""])[0].lower()
            if s:
                rows = [r for r in rows if s in json.dumps(r).lower()]
            return fulfill_json(route, sort_rows(rows, (q.get("sort") or [None])[0], key))
        if method == "POST" and p == "/figure/import":
            return fulfill_json(route, M.FIGURE_IMPORT)
        if method == "POST" and p == "/figure/generate":
            return fulfill_json(route, {"figure": M.TOPICS[0]["figure"]})
        if method == "POST" and p == "/define":
            return fulfill_json(route, M.DEFINE_KAIZEN)
        if method == "POST" and p == "/ask-followup":
            return fulfill_json(route, M.ASK_ANSWER)
        if p.startswith("/stream/"):
            return media(route, request, MP3, "audio/mpeg")
    UNHANDLED.append(f"{method} {request.url}")
    return route.abort()


INIT = """
(() => {
  const o = %s;
  const d = new Date();
  const today = `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
  try {
    if (o.unlocked) localStorage.setItem("pdl_unlocked_v1", "1");
    localStorage.setItem("pdl_theme_v1", o.theme);
    localStorage.setItem("pdl_layout_v1", o.layout);
    localStorage.setItem("pdl_speed_v1", "1");
    localStorage.setItem("pdl_practice_cache_v1", JSON.stringify({date: today, paths: ["pdl/media/B. The_High_Achiever_Operating_System.m4a"]}));
    // What's new would cover every other screenshot; it gets its own shots below.
    if (!o.whatsnew) localStorage.setItem("pdl_whatsnew_v1", JSON.stringify({everyone: "9999", admin: "9999"}));
    // The System map's technical-admin gate is passed by storing the code's hash, as a device that entered it would.
    if (o.tech) localStorage.setItem("pdl_techadmin_v1", o.tech);
  } catch (e) {}
  // Native dialogs can't be photographed and would block; accept them silently.
  window.alert = () => {};
  window.confirm = () => false;
  window.prompt = () => null;
})();
"""

RESULTS = {}


def new_page(browser, theme="dark", layout="list", unlocked=True, whatsnew=False):
    ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=2,
                              is_mobile=True, has_touch=True, timezone_id="America/New_York",
                              locale="en-US")
    ctx.route("**/*", handler)
    page = ctx.new_page()
    page.clock.set_fixed_time(datetime.datetime(2026, 10, 30, 8, 12, tzinfo=datetime.timezone(datetime.timedelta(hours=-4))))
    page.add_init_script(INIT % json.dumps({"theme": theme, "layout": layout, "unlocked": unlocked, "whatsnew": whatsnew, "tech": TECH_HASH}))
    page.goto("http://app.local/pdl/")
    page.wait_for_timeout(400)
    return page


def ready(page, selector=".item"):
    page.wait_for_selector(selector, timeout=8000)
    page.wait_for_timeout(500)


def scroll_to(page, selector, offset=12):
    page.evaluate("""([s, off]) => { const e = document.querySelector(s); window.scrollTo(0, window.scrollY + e.getBoundingClientRect().top - off); }""", [selector, offset])
    page.wait_for_timeout(250)


def point(box, at):
    x, y, w, h = box["x"], box["y"], box["width"], box["height"]
    if at == "l": return x + min(14, w / 2), y + h / 2
    if at == "r": return x + w - min(14, w / 2), y + h / 2
    if at == "t": return x + w / 2, y + min(12, h / 2)
    if at == "b": return x + w / 2, y + h - min(12, h / 2)
    if at == "tl": return x + min(16, w / 2), y + min(14, h / 2)
    if at == "tr": return x + w - min(16, w / 2), y + min(14, h / 2)
    return x + w / 2, y + h / 2


def cap(page, sid, callouts):
    if ONLY and sid not in ONLY:
        return
    page.wait_for_timeout(350)
    path = os.path.join(OUT, sid + ".png")
    page.screenshot(path=path)
    out = []
    for c in callouts:
        key, sel = c[0], c[1]
        at = c[2] if len(c) > 2 else "c"
        nth = c[3] if len(c) > 3 else 0
        loc = page.locator(sel).nth(nth)
        try:
            box = loc.bounding_box(timeout=1500)
        except Exception:
            box = None
        if not box:
            print(f"  ! {sid}: no box for {key} ({sel})")
            continue
        x, y = point(box, at)
        if not (0 <= x <= W and 0 <= y <= H):
            print(f"  ! {sid}: {key} off-frame ({x:.0f},{y:.0f})")
            continue
        out.append({"key": key, "x": round(x / W * 100, 2), "y": round(y / H * 100, 2), "at": at,
                    "box": [round(box["x"], 1), round(box["y"], 1), round(box["width"], 1), round(box["height"], 1)]})
    RESULTS[sid] = {"file": sid + ".png", "w": W, "h": H, "callouts": out}
    print(f"  ✓ {sid} ({len(out)}/{len(callouts)} callouts)")


def row(page, text):
    return page.locator(".item", has_text=text).first


def run(browser):
    # ---------- everyday ----------
    page = new_page(browser, unlocked=False)
    page.wait_for_selector("#lockOverlay.show")
    cap(page, "lock", [("code", "#lockInput"), ("unlock", "#lockSubmit")])
    page.context.close()

    page = new_page(browser)
    ready(page)
    page.wait_for_selector("#practiceCard", state="visible")
    cap(page, "home", [
        ("brand", "#greetingHeader", "!R"), ("guide", "#guideBtn"), ("theme", "#themeToggle"), ("organize", ".organize-toggle .switch"),
        ("practice", "#practiceCard .practice-label", "l"), ("play", "#practicePlay"),
        ("tabs", ".view-toggle"), ("search", "#search", "l"), ("filters", ".filters .filter-chip", "c", 2),
        ("upload", "#crumbs .pill-btn"), ("layout", "#crumbs .layout-toggle"),
        ("folder", ".item.folder", "r"),
    ])
    # file rows
    scroll_to(page, ".item:not(.folder)")
    cap(page, "files", [
        ("icon", ".item:not(.folder) .item-icon", "c", 0), ("title", ".item:not(.folder) .item-title", "l", 1),
        ("meta", ".item:not(.folder) .item-meta", "l", 2), ("badge", ".item-summary-badge", "c", 1),
        ("multipart", ".item:not(.folder) .item-meta", "l", 5),
    ])
    page.evaluate("window.scrollTo(0,0)")
    # grid
    page.locator('#crumbs .layout-btn[data-layout="grid"]').click()
    page.wait_for_timeout(1200)
    scroll_to(page, ".tile.folder:nth-child(3)", -40)
    cap(page, "grid", [
        ("folder", ".tile.folder", "c", 2),
        ("cover", ".tile:not(.folder) .tile-art", "c", 2), ("kind", ".tile:not(.folder) .tile-kind", "c", 1),
        ("summary", ".tile-summary", "c", 0),
    ])
    page.locator('#crumbs .layout-btn[data-layout="list"]').click()
    page.wait_for_timeout(500)

    # player + transcript
    scroll_to(page, "#crumbs")
    row(page, "High Achiever").click()
    page.wait_for_selector("#miniPlayer.show")
    page.locator("#miniSpeed").click()
    page.locator("#miniTranscript").click()
    page.wait_for_selector(".transcript-line")
    page.evaluate("document.getElementById('audioEl').currentTime = 82")
    page.wait_for_timeout(1300)
    scroll_to(page, ".item.playing", 300)
    cap(page, "player", [
        ("playing", ".item.playing", "!badge"), ("title", "#miniTitle", "!T"), ("scrub", "#miniProgress", "!c"),
        ("transport", "#miniPlayPause", "!T"), ("speed", "#miniSpeed", "!T"), ("transcript", "#miniTranscript", "!B"),
        ("summary", "#miniSummary", "!R"), ("close", "#miniClose", "!T"), ("line", ".transcript-line.active"),
    ])
    # summary (read)
    page.locator("#miniSummary").click()
    page.wait_for_selector("#suEditBtn")
    cap(page, "summary", [("file", "#suFileName", "l"), ("body", "#suBody", "tl"), ("edit", "#suEditBtn"), ("close", "#suClose")])
    page.locator("#suClose").click()
    page.locator("#miniClose").click()

    # video
    row(page, "Morning Visualization").click()
    page.wait_for_selector("#modalOverlay.show video")
    page.wait_for_function("document.querySelector('#modalContent video').readyState >= 2", timeout=8000)
    page.evaluate("const v=document.querySelector('#modalContent video'); v.pause(); v.currentTime = 3.2;")
    page.wait_for_timeout(700)
    cap(page, "video", [("video", "#modalContent video", "c"), ("speed", "#modalSpeed"), ("summary", "#modalSummary"), ("close", "#modalClose")])
    page.locator("#modalClose").click()

    # document
    row(page, "Weekly Reflection").click()
    page.wait_for_selector(".doc-text")
    cap(page, "doc", [("text", ".doc-text", "tl"), ("close", "#modalClose")])
    page.locator("#modalClose").click()

    # collections
    page.evaluate("window.scrollTo(0,0)")
    page.locator('.view-tab[data-view="collections"]').click()
    page.wait_for_timeout(400)
    page.locator("#collectionsBar .filter-chip", has_text="Morning Ritual").click()
    page.wait_for_selector(".coll-header.has-image", timeout=8000)
    page.locator('#collectionsBar .layout-btn[data-layout="grid"]').click()
    page.wait_for_timeout(1200)
    scroll_to(page, ".view-toggle")
    cap(page, "collections", [
        ("tab", '.view-tab[data-view="collections"]'), ("chips", "#collectionsBar .filter-chip", "c", 0),
        ("upload", "#collectionsBar .pill-btn", "c", 0), ("header", ".coll-header", "c"),
        ("item", "#listing .tile", "c", 0),
    ])
    page.locator('#collectionsBar .layout-btn[data-layout="list"]').click()

    # vault terms
    page.evaluate("window.scrollTo(0,0)")
    page.locator('.view-tab[data-view="vault"]').click()
    page.wait_for_selector(".vault-card")
    page.locator(".vault-card", has_text="Kaizen").click()
    page.wait_for_selector(".vault-detail")
    scroll_to(page, ".view-toggle")
    cap(page, "vault", [
        ("subtabs", ".vault-subtabs", "!tr"), ("new", "#vaultNewBtn"), ("sort", ".vault-sort-chip", "c", 1),
        ("card", ".vault-card .vault-term", "l", 0), ("subjects", ".vault-card .vault-subject", "c", 0),
        ("source", ".vault-card .vault-source", "l", 0), ("jump", ".vault-jump"), ("edit", ".vault-edit"),
        ("delete", ".vault-delete"), ("paste", "#vaultPasteBtn"), ("figure", ".fig-block .fig-btn", "l", 0),
    ])
    # by subject
    page.locator(".vault-card", has_text="Kaizen").first.click()
    page.locator('.vault-sort-chip[data-sort="subject.asc"]').click()
    page.wait_for_selector("#vaultSubjectFilterBar.show .subject-filter-chip")
    page.locator("#vaultSubjectFilterBar .subject-filter-chip", has_text="Mindset").click()
    page.wait_for_timeout(500)
    scroll_to(page, ".view-toggle")
    cap(page, "vault-subjects", [
        ("bysubject", '.vault-sort-chip[data-sort="subject.asc"]'),
        ("filter", "#vaultSubjectFilterBar .subject-filter-chip.active", "c", 0),
        ("none", "#vaultSubjectFilterBar .reset-chip"),
    ])
    page.locator('.vault-sort-chip[data-sort="created_at.desc"]').click()

    # a topic with a saved figure
    page.locator("#vaultSubtabTopics").click()
    page.wait_for_selector(".vault-card")
    page.locator(".vault-card", has_text="Second-order thinking").first.click()
    page.wait_for_selector(".fig-block .fig-flow")
    scroll_to(page, ".fig-block", 70)
    cap(page, "vault-figure", [
        ("fig", ".fig-block .fig-title", "l"), ("editfig", ".fig-block .fig-btn", "c", 0),
        ("redo", ".fig-block .fig-btn", "c", 1), ("remove", ".fig-block .fig-btn", "c", 2),
    ])
    # a topic with two richer figures: a marked table (one row at a time on a phone) and cards
    page.locator(".vault-card", has_text="Choosing how to learn").first.click()
    page.wait_for_selector(".fig-block .fig-one")
    page.locator(".fig-block .fig-one-row", has_text="Build the skill").click()
    scroll_to(page, ".vault-card .fig-block", 60)
    cap(page, "vault-figure-rich", [
        ("scale", ".fig-block .fig-scale", "!R"), ("rows", ".fig-block .fig-one-row.on", "c"), ("mark", ".fig-block .fig-one-cell.fig-mark", "!R"),
        ("switch", ".fig-block .fig-switch", "l"), ("card", ".fig-block .fig-card-icon", "l", 0), ("meter", ".fig-block .fig-meter", "c", 0),
    ])
    # From a chat: the check step, before the topic is saved
    page.evaluate("window.scrollTo(0,0)")
    page.locator("#vaultPasteBtn").click()
    page.locator(".fig-sheet textarea").fill("| Method | Best for | Watch out for |\n| Reading | The overall picture | Feeling ready too soon |\n| Practice | Building the skill | Repeating mistakes |\n| Teaching | Finding the gaps | Needs a listener |")
    page.locator(".fig-sheet .fig-btn-main").click()
    page.wait_for_selector(".fig-sheet .fig-table")
    cap(page, "vault-from-chat", [
        ("name", ".fig-sheet .fig-input", "tl"), ("figure", ".fig-sheet .fig-title", "l"),
        ("save", ".fig-sheet .fig-btn-main"),
    ])
    page.keyboard.press("Escape")
    page.context.close()

    # term editor (opened while a track plays, so it links back to it)
    page = new_page(browser)
    ready(page)
    row(page, "High Achiever").click()
    page.wait_for_selector("#miniPlayer.show")
    page.wait_for_timeout(600)
    page.evaluate("document.getElementById('audioEl').currentTime = 75")
    page.wait_for_timeout(500)
    page.evaluate("document.getElementById('audioEl').pause()")
    page.locator('.view-tab[data-view="vault"]').click()
    page.wait_for_selector(".vault-card")
    page.locator("#vaultNewBtn").click()
    page.wait_for_selector("#veOverlay.show")
    page.locator("#veTermInput").fill("Kaizen")
    page.locator("#veLookupBtn").click()
    page.wait_for_function("document.getElementById('veDefinition').value.length > 0")
    page.wait_for_timeout(300)
    cap(page, "term-editor", [
        ("term", "#veTermInput", "l"), ("lookup", "#veLookupBtn"), ("lang", ".ve-language-badge"),
        ("source", ".ve-source-chip", "!B"), ("definition", "#veDefinition", "tl"), ("example", "#veExample", "tl"),
        ("newexample", "#veRefreshExampleBtn"), ("suggested", ".ve-suggest-chip", "!R", 1),
    ])
    page.locator(".ve-suggest-chip", has_text="Productivity").click()
    page.locator(".ve-suggest-chip", has_text="Mindset").click()
    page.locator("#veAskToggle").click()
    page.locator("#veAskInput").fill("How do I actually start small with this?")
    page.locator("#veAskBtn").click()
    page.wait_for_selector(".ve-ask-a")
    page.evaluate("document.querySelector('#veOverlay .ve-card').scrollTop = 0; document.querySelector('#veAskToggle').scrollIntoView({block:'start'})")
    page.wait_for_timeout(300)
    cap(page, "term-ask", [
        ("ask", "#veAskToggle", "l"), ("q", ".ve-ask-q", "l"), ("a", ".ve-ask-a", "c"),
        ("addnotes", ".ve-ask-add"), ("notes", "#veNotes", "tl"), ("attach", "#veAttachBtn"), ("save", "#veSave"),
    ])
    page.locator("#veCancel").click()

    # topic editor
    page.locator("#vaultSubtabTopics").click()
    page.wait_for_selector(".vault-card")
    page.locator("#vaultNewBtn").click()
    page.wait_for_selector("#topicOverlay.show")
    page.locator("#topicNameInput").fill("Second-order thinking")
    page.locator("#topicSimple").fill(M.TOPICS[0]["simple_explanation"])
    page.locator("#topicFull").fill(
        "Most decisions are judged by their first effect: does this help right now? Second-order thinking keeps going. "
        "It asks what that first effect will cause, and what that will cause in turn.\n\n"
        "Example: skipping sleep to finish work looks productive today (first order), but tomorrow's focus drops "
        "and the work takes longer (second order)…")
    page.locator("#topicSubjectInput").fill("Decision-making")
    page.keyboard.press("Enter")
    page.evaluate("document.querySelector('#topicOverlay .ve-card').scrollTop = 0")
    page.wait_for_timeout(300)
    cap(page, "topic-editor", [
        ("name", "#topicNameInput", "l"), ("simple", "#topicExplainSimpleBtn", "!L"), ("full", "#topicExplainFullBtn", "!L"),
        ("fulltext", "#topicFull", "tl"), ("subject", "#topicSubjectChips .ve-subject-chip", "c", 0),
    ])
    page.locator("#topicCancel").click()

    # idea editor
    page.locator("#vaultSubtabIdeas").click()
    page.wait_for_selector(".vault-card")
    page.locator("#vaultNewBtn").click()
    page.wait_for_selector("#ideaOverlay.show")
    page.locator("#ideaTitleInput").fill("Sunday 20-minute review ritual")
    page.locator("#ideaOriginalNote").fill(M.IDEAS[0]["original_note"])
    page.locator("#ideaSummary").fill(M.IDEAS[0]["summary"])
    for s in ("Habits", "Reflection"):
        page.locator("#ideaSubjectInput").fill(s)
        page.keyboard.press("Enter")
    page.evaluate("document.querySelector('#ideaOverlay .ve-card').scrollTop = 0")
    page.wait_for_timeout(300)
    cap(page, "idea-editor", [
        ("title", "#ideaTitleInput", "l"), ("note", "#ideaOriginalNote", "!br"), ("summarize", "#ideaSummarizeBtn"),
        ("summary", "#ideaSummary", "!B"), ("subjects", "#ideaSubjectChips .ve-subject-chip", "c", 0),
    ])
    page.locator("#ideaCancel").click()
    page.context.close()

    # ---------- admin ----------
    page = new_page(browser)
    ready(page)
    page.locator(".organize-toggle .slider").click()
    page.wait_for_selector(".organize-controls")
    cap(page, "organize-top", [("organize", ".organize-toggle .switch"), ("system", "#systemBtn")])
    scroll_to(page, "#crumbs")
    first_file = '.item:not(.folder) .organize-controls'
    cap(page, "organize", [
        ("upload", "#crumbs .pill-btn", "c", 0), ("newfolder", "#crumbs .pill-btn", "c", 1),
        ("summary", first_file + ' [data-act="summary"]'), ("tag", first_file + ' [data-act="tag"]'),
        ("rename", first_file + ' [data-act="rename"]'), ("move", first_file + ' [data-act="move"]'),
        ("trash", first_file + ' [data-act="trash"]'),
    ])
    # rename
    row(page, "High Achiever").locator('[data-act="rename"]').click()
    page.wait_for_selector(".rename-row input")
    page.locator(".rename-row input").fill("B. The High Achiever Operating System")
    cap(page, "rename", [("input", ".rename-row input", "l"), ("ext", ".rename-ext"), ("save", ".rename-row button")])
    page.locator(".rename-row").evaluate("e => e.remove()")
    # tag modal
    row(page, "High Achiever").locator('[data-act="tag"]').click()
    page.wait_for_selector("#tagModalOverlay.show")
    cap(page, "tag-modal", [
        ("file", "#tagModalFile", "l"), ("list", ".tag-row", "!r", 0), ("new", "#newCollectionInput", "!r"),
        ("add", "#newCollectionBtn"), ("save", "#tagModalSave"),
    ])
    page.locator("#tagModalCancel").click()
    # summary edit
    row(page, "High Achiever").locator('[data-act="summary"]').click()
    page.wait_for_selector("#suAiBtn")
    page.wait_for_timeout(500)
    cap(page, "summary-edit", [("text", "#suInput", "tl"), ("ai", "#suAiBtn"), ("save", "#suSaveBtn")])
    page.locator("#suClose").click()
    # trash
    page.locator(".item.folder", has_text="Trash").click()
    page.wait_for_selector('[data-act="restore"]')
    page.wait_for_timeout(500)
    cap(page, "trash", [
        ("crumb", "#crumbs .seg.current"), ("meta", ".item .item-meta", "l", 0),
        ("restore", '[data-act="restore"]', "c", 0), ("delete", '[data-act="delete"]', "c", 0),
    ])
    page.locator("#crumbs .seg", has_text="Library").click()
    page.wait_for_timeout(600)
    # transcript editor (Organize on → the transcript panel offers Edit)
    row(page, "High Achiever").locator(".item-body").click()
    page.wait_for_selector("#miniPlayer.show")
    page.locator("#miniTranscript").click()
    page.wait_for_selector(".te-open-btn")
    page.locator(".te-open-btn").click()
    page.wait_for_selector("#teOverlay.show")
    page.evaluate("document.getElementById('audioEl').currentTime = 148; document.getElementById('audioEl').pause()")
    page.locator("#teLineInput").fill("Keep them short enough to remember without notes.")
    page.wait_for_timeout(400)
    cap(page, "transcript-editor", [
        ("tabs", ".te-tab", "c", 0), ("paste", ".te-tab", "c", 1), ("transport", "#tePlayPause", "!T"),
        ("time", "#teTime", "!R"), ("line", "#teLineInput", "!l"), ("add", "#teAddLine", "!T"), ("cues", ".te-cue-row", "l", 0),
        ("save", "#teSave"),
    ])
    page.locator('.te-tab[data-mode="paste"]').click()
    page.locator("#tePasteArea").fill("1\n00:00:00,000 --> 00:00:13,500\nEvery high achiever runs on a system, whether they designed it or not.\n\n2\n00:00:14,000 --> 00:00:30,000\nThe question is whether yours was chosen on purpose.\n")
    cap(page, "transcript-paste", [("area", "#tePasteArea", "tl")])
    page.locator("#teCancel").click()
    page.locator("#miniClose").click()
    # organize grid → cover editor
    page.locator('#crumbs .layout-btn[data-layout="grid"]').click()
    page.wait_for_timeout(1200)
    scroll_to(page, ".tile.folder:nth-child(3)", -40)
    cap(page, "organize-grid", [
        ("add", ".tile-cover-hint", "c", 0), ("change", ".tile-cover-hint", "c", 1),
    ])
    with page.expect_file_chooser() as fc:
        page.locator(".tile", has_text="Morning Visualization").click()
    fc.value.set_files(os.path.join(COVER_DIR, "sunrise.jpg"))
    page.wait_for_timeout(900)
    page.evaluate("const z=document.getElementById('ccZoom'); z.value=130; z.dispatchEvent(new Event('input'))")
    page.wait_for_timeout(300)
    cap(page, "cover-editor", [("stage", "#ccStage"), ("zoom", "#ccZoom"), ("remove", "#ccRemove"), ("save", "#ccSave")])
    page.locator("#ccCancel").click()
    page.locator('#crumbs .layout-btn[data-layout="list"]').click()
    # collections in organize mode
    page.evaluate("window.scrollTo(0,0)")
    page.locator('.view-tab[data-view="collections"]').click()
    page.locator("#collectionsBar .filter-chip", has_text="Morning Ritual").click()
    page.wait_for_selector(".coll-header.has-image", timeout=8000)
    page.wait_for_timeout(800)
    scroll_to(page, ".view-toggle")
    cap(page, "collections-organize", [
        ("newcoll", "#collectionsBar .pill-btn", "c", 1), ("cleanup", "#collCleanupBtn"),
        ("editheader", ".coll-header-edit"), ("tag", '.item [data-act="tag"]', "c", 0),
    ])
    # upload overlay (statuses are the app's own wording, filled in by hand)
    page.evaluate("""() => {
      document.getElementById('uploadDestLabel').textContent = 'Daily Affirmations';
      const rows = [
        ['Evening_wind_down.m4a', 'Done', 'ok'],
        ['Confidence_reset_long_form.m4a', 'Uploaded part 3 of 7 (43%)', ''],
        ['Breathwork_box_breathing.m4a', 'Waiting…', ''],
      ];
      document.getElementById('uploadList').innerHTML = rows.map(([n, s, c]) =>
        `<div class="upload-row"><span class="upload-row-name">${n}</span><span class="upload-row-status ${c}">${s}</span></div>`).join('');
      const b = document.getElementById('uploadDoneBtn'); b.textContent = 'Uploading…'; b.disabled = true;
      document.getElementById('uploadNote').style.display = 'block';
      document.getElementById('uploadOverlay').classList.add('show');
    }""")
    page.wait_for_timeout(300)
    cap(page, "upload", [("dest", "#uploadDestLabel", "l"), ("note", "#uploadNote", "l"),
                         ("done", ".upload-row-status.ok"), ("parts", ".upload-row-status", "c", 1)])
    page.context.close()

    # What's new (needs CHANGELOG_JSON)
    if CHANGELOG_SRC:
        page = new_page(browser, whatsnew=True)
        page.wait_for_selector("#wnOverlay.show", timeout=8000)
        page.wait_for_timeout(700)
        cap(page, "whatsnew", [
            ("kicker", "#wnKicker", "!R"), ("tag", ".wn-tag", "!B", 0),
            ("show", ".wn-show", "!R", 0), ("all", "#wnAll", "!T"), ("ok", "#wnOk", "!T"), ("close", "#wnClose", "!B"),
        ])
        page.locator("#wnOk").click()
        page.locator(".organize-toggle .slider").click()
        page.wait_for_selector("#wnOverlay.show", timeout=8000)
        page.wait_for_timeout(700)
        cap(page, "whatsnew-admin", [("kicker", "#wnKicker", "!R"), ("item", ".wn-tag", "!B", 0)])
        page.context.close()

    # System map (technical admins): the page on its own, as the app's sheet shows it
    page = new_page(browser)
    page.goto("http://app.local/pdl/system.html?embed=1&theme=dark")
    page.wait_for_selector("#verdict .dot.ok", timeout=10000)
    page.wait_for_timeout(400)
    cap(page, "system-map-top", [("verdict", "#verdict", "l"), ("check", "#checks li", "l", 2),
                                 ("run", "#runChecks", "!badge"), ("exports", "#exportPdf")])
    page.locator('#canvas [data-node="app"]').click()
    page.wait_for_timeout(300)
    # Bring the selected part and the relay beside it into the frame, as someone would by dragging.
    page.evaluate("""() => { const c = document.getElementById('canvas'), r = c.getBoundingClientRect(),
      g = c.querySelector('[data-node="app"]').getBoundingClientRect();
      c.scrollLeft += g.left - r.left - 24; c.scrollTop += g.top - r.top - 250; }""")
    page.wait_for_timeout(200)
    scroll_to(page, ".map-bar", 8)
    cap(page, "system-map-map", [("zoom", "#zoomFit"), ("node", '#canvas [data-node="app"]', "!T"),
                                 ("detail", "#detail h3", "l")])
    scroll_to(page, "#update", 8)
    cap(page, "system-map-ai", [("tabs", ".tabs", "l"), ("prompt", "#prompt", "tl"), ("copy", "#copyPrompt"),
                                ("preview", "#previewBox summary", "l")])
    page.context.close()

    # ---------- Study Buddy ----------
    if not ONLY or any(s.startswith("study") for s in ONLY):
        study_shots(browser)

    # light theme
    page = new_page(browser, theme="light")
    ready(page)
    cap(page, "light", [("theme", "#themeToggle")])
    page.context.close()


def study_page(browser, organize=False):
    """The app on the Study tab, its clock at the demo's "now" (7 Dec 2026, 1 pm)."""
    page = new_page(browser)
    page.clock.set_fixed_time(STUDY_NOW)
    # Repeatable shuffles and picks, so the same questions appear on every capture.
    page.add_init_script("""(() => { let a = 42; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();""")
    page.reload()
    ready(page)
    if organize:
        page.locator(".organize-toggle .slider").click()
    page.locator('.view-tab[data-view="study"]').click()
    page.wait_for_selector("#studyRoot .sb-card", timeout=10000)
    page.wait_for_timeout(400)
    return page


def study_shots(browser):
    """Study Buddy: home, builder, a practice answer, results, exam, progress, course tools."""
    start_study_relay()
    try:
        page = study_page(browser)
        scroll_to(page, ".view-toggle", 8)
        cap(page, "study-home", [("tab", '.view-tab[data-view="study"]'), ("today", "#studyRoot section[aria-label=Today] .sb-eyebrow", "l"),
                                 ("start", "#studyRoot section[aria-label=Today] .sb-btn"), ("ring", "#studyRoot .sb-ring"),
                                 ("domains", "#studyRoot section[aria-label=Readiness] .sb-bars .lbl", "l", 1)])
        scroll_to(page, "#studyRoot section[aria-label='Weak spots']", 8)
        cap(page, "study-home-2", [("weak", "#studyRoot section[aria-label='Weak spots'] .sb-item", "l"),
                                   ("quick", "#studyRoot section[aria-label='Quick actions'] .sb-btn", "c", 0),
                                   ("exam", "#studyRoot section[aria-label='Quick actions'] .sb-btn", "c", 2),
                                   ("recent", "#studyRoot section[aria-label='Recent quizzes'] .sb-item", "r", 0)])

        # Progress (before any new quiz, so the trend is the demo's three weeks)
        page.locator("#studyRoot button", has_text="Progress").click()
        page.wait_for_selector("#studySheet svg[aria-label^='Score per quiz']")
        cap(page, "study-progress", [("tabs", "#studySheet .sb-seg", "l"), ("trend", "#studySheet section[aria-label='Score trend'] svg", "!T"),
                                     ("mastery", "#studySheet section[aria-label=Mastery] h3", "l")])
        page.locator("#studySheet .sb-back").click()
        page.wait_for_timeout(300)

        # New quiz
        page.locator("#studyRoot button", has_text="New quiz").click()
        page.wait_for_selector("#studySheet .sb-checks")
        page.locator("#studySheet .sb-check").nth(1).click()
        page.locator("#studySheet .sb-seg button", has_text="10").first.click()
        cap(page, "study-builder", [("presets", "#studySheet .sb-chip", "l", 0), ("subjects", "#studySheet .sb-check", "l", 1),
                                    ("count", "#studySheet .sb-seg button", "c", 1), ("types", "#studySheet .sb-chip[aria-pressed=true]", "c", 0),
                                    ("start", "#studySheet .sb-foot .sb-btn")])
        page.locator("#studySheet .sb-back").click()
        page.wait_for_timeout(300)

        # Practice: the due reviews (bank questions). Answer as someone would, one wrong but sure.
        page.locator("#studyRoot section[aria-label=Today] .sb-btn").click()
        page.wait_for_selector("#studySheet .sb-q-stem", timeout=10000)
        answer = """() => { const s = document.querySelector('#studySheet');
          const o = s.querySelector('.sb-opt input'); if (o) o.click();
          const t = s.querySelector('input[type=text].sb-input'); if (t){ t.value = 'eradication'; t.dispatchEvent(new Event('input', {bubbles: true})); }
          s.querySelectorAll('.sb-match select').forEach((x, i) => { x.selectedIndex = 1 + i; x.dispatchEvent(new Event('change', {bubbles: true})); }); }"""
        # Skip ahead (answer, Check, Next) to the first single-answer question, then answer it wrong.
        for _ in range(8):
            if page.locator("#studySheet .sb-opt input[type=radio]").count() >= 4:
                break
            page.evaluate(answer)
            page.locator("#studySheet button", has_text="Check answer").click()
            page.locator("#studySheet button", has_text="Next question").click()
            page.wait_for_timeout(150)
        opts = page.locator("#studySheet .sb-opt")
        opts.nth(opts.count() - 1).click()
        page.get_by_role("button", name="Sure", exact=True).click()
        page.clock.set_fixed_time(STUDY_NOW + datetime.timedelta(seconds=41))
        page.locator("#studySheet button", has_text="Check answer").click()
        page.wait_for_selector("#studySheet .sb-feedback")
        scroll_to(page, "#studySheet .sb-q-stem", 70)
        page.wait_for_selector("#studySheet .sb-lesson-links a:has-text('Watch from')", timeout=8000)
        cap(page, "study-player", [("pill", "#studySheet .sb-pill-btn", "b"), ("verdict", "#studySheet .sb-feedback .verdict", "l"), ("right", "#studySheet .sb-opt.right", "r"),
                                   ("quote", "#studySheet .sb-quote", "l"), ("lecture", "#studySheet .sb-feedback .sb-btn.small", "l", 0),
                                   ("watch", "#studySheet .sb-lesson-links a", "r", 0), ("ask", "#studySheet button:has-text('Ask why')", "l")])
        for _ in range(10):
            if page.locator("#studySheet button", has_text="See results").count():
                break
            page.locator("#studySheet button", has_text="Next question").click()
            page.wait_for_timeout(150)
            page.evaluate(answer)
            page.locator("#studySheet button", has_text="Check answer").click()
        page.clock.set_fixed_time(STUDY_NOW + datetime.timedelta(minutes=4, seconds=12))
        page.locator("#studySheet button", has_text="See results").click()
        page.wait_for_selector("#studySheet .sb-big", timeout=10000)
        cap(page, "study-results", [("score", "#studySheet .sb-big", "l"), ("target", "#studySheet .sb-target b"),
                                    ("objective", "#studySheet section[aria-label='By objective'] h3", "l"),
                                    ("sure", "#studySheet section[aria-label='Sure, but wrong'] h3", "l")])
        page.locator("#studySheet button", has_text="Done").click()
        page.wait_for_timeout(500)

        # Exam simulation, part way through (left open; it isn't finished)
        page.clock.set_fixed_time(STUDY_NOW + datetime.timedelta(minutes=10))
        page.locator("#studyRoot .sb-btn", has_text="Exam simulation").click()
        page.wait_for_selector("#studySheet .sb-cells", timeout=10000)
        for i in range(6):
            page.evaluate(answer)
            if i == 2:
                page.locator("#studySheet button", has_text="Flag").first.click()
            page.locator("#studySheet button", has_text="Next").first.click()
            page.wait_for_timeout(120)
        page.clock.set_fixed_time(STUDY_NOW + datetime.timedelta(minutes=17, seconds=42))
        page.wait_for_timeout(1300)
        cap(page, "study-exam", [("timer", "#studySheet .sb-timer"), ("flag", "#studySheet button:has-text('Flag')", "l"),
                                 ("cells", "#studySheet .sb-cell.flag"), ("finish", "#studySheet button:has-text('Finish exam')")])
        page.context.close()

        # The lesson behind a lecture: the reader with its lesson link, chapters and materials
        page = study_page(browser)
        page.locator("#studyRoot button", has_text="Lectures").click()
        page.locator("#studySheet .sb-item", has_text="Hashing and salting").click()
        page.wait_for_selector("#studySheet .sb-reader p:nth-child(2)", timeout=8000)
        cap(page, "study-lesson", [("watch", "#studySheet a:has-text('Watch the lesson')", "b"), ("quiz", "#studySheet button:has-text('Quiz me on this')", "r"),
                                   ("chapters", "#studySheet .sb-chapters a", "r", 1), ("materials", "#studySheet .sb-materials a", "r"),
                                   ("transcript", "#studySheet .sb-reader p", "l", 1)])
        page.context.close()

        # Course tools (Organize on)
        page = study_page(browser, organize=True)
        scroll_to(page, "#studyRoot section[aria-label='Course tools']", 260)
        cap(page, "study-tools", [("import", "#studyRoot section[aria-label='Course tools'] .sb-btn", "c", 0),
                                  ("starter", "#studyRoot section[aria-label='Course tools'] .sb-btn", "c", 1)])
        page.context.close()
    finally:
        if STUDY["proc"]:
            STUDY["proc"].terminate()
        STUDY["port"] = None


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    run(browser)
    browser.close()

prev = {}
jp = os.path.join(OUT, "shots.json")
if ONLY and os.path.exists(jp):
    prev = json.load(open(jp))
prev.update(RESULTS)
json.dump(prev, open(jp, "w"), indent=1)
print("unhandled requests:", len(UNHANDLED))
for u in sorted(set(UNHANDLED))[:30]:
    print("   ", u)
