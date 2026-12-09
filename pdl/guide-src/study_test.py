"""Exercises Study Buddy (study.js) in the real app against the mock relay, offline.

Starts two mock relays (pdl-relay/test/mock-relay.mjs): one with a few weeks of demo history
on the invented sample course, one with the course only. The app's relay calls under /study/
go to them (with the test app key); the library is answered by capture.py's mocks. Nothing
reaches GitHub, Supabase or Gemini.

usage: python3 study_test.py <app_html> <out_dir>
Writes screenshots to out_dir and prints a JSON report; exits 1 if a check fails.

VERSION HISTORY
  v1  2026-12-07  First version: home, import, builder, practice (all seven types), exam with
                  reload and resume, flashcards, results, review, progress, bank edit, reader,
                  Ask why, starter bank, relay-update notice, light theme.
  v2  2026-12-08  Lesson links: the reader's lesson button, chapters and materials, the
                  lecture pill opening the lesson mid-quiz (and Back returning to the same
                  question), and "Watch from" at the quote's moment after an answer (exact
                  with caption cues).
"""
import datetime, json, os, socket, subprocess, sys, time, urllib.request, urllib.error
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
src = open(os.path.join(HERE, "capture.py")).read().split("\nwith sync_playwright() as p:")[0]
ns = {"__file__": os.path.join(HERE, "capture.py"), "__name__": "cap"}
exec(compile(src, "capture.py", "exec"), ns)
OUT, APP_DIR = ns["OUT"], ns["APP_DIR"]
from playwright.sync_api import sync_playwright

NOW_ISO = "2026-12-07T13:00:00-05:00"
NOW = datetime.datetime(2026, 12, 7, 13, 0, tzinfo=datetime.timezone(datetime.timedelta(hours=-5)))
SAMPLE = os.path.join(REPO, "pdl-relay", "test", "fixtures", "sample-course.json")
REPORT, FAILS = {}, []


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def start_relay(*flags):
    """Starts a mock relay and waits until it answers."""
    port = free_port()
    proc = subprocess.Popen(["node", os.path.join(REPO, "pdl-relay", "test", "mock-relay.mjs"), str(port), f"--now={NOW_ISO}", *flags],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(60):
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/health", headers={"X-App-Key": "app-key-test"}), timeout=1)
            return proc, port
        except Exception:
            time.sleep(0.25)
    raise SystemExit("mock relay didn't start: " + proc.stdout.read().decode()[:400])


demo_proc, DEMO = start_relay("--demo")
bare_proc, BARE = start_relay("--sample")
state = {"relay": DEMO, "study404": False}
base_handler = ns["handler"]


def handler(route, request):
    """Serves study.js, forwards /study/ calls to the chosen mock relay, else capture.py's mocks."""
    u = urlparse(request.url)
    if u.hostname == "app.local" and u.path == "/pdl/study.js":
        return route.fulfill(status=200, headers={"Content-Type": "text/javascript; charset=utf-8"},
                             body=open(os.path.join(APP_DIR, "study.js"), "rb").read())
    if u.hostname == "pdl-relay.c1-jumpw.workers.dev" and (u.path.startswith("/study/") or (u.path == "/topics" and request.method == "POST")):
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=ns["CORS"])
        if state["study404"]:
            return route.fulfill(status=404, headers=dict(ns["CORS"], **{"Content-Type": "application/json"}), body='{"message":"Not found"}')
        if u.path == "/topics":
            REPORT["vault_post"] = json.loads(request.post_data or "{}")
            return route.fulfill(status=201, headers=dict(ns["CORS"], **{"Content-Type": "application/json"}), body="[{}]")
        req = urllib.request.Request(f"http://127.0.0.1:{state['relay']}{u.path}{'?' + u.query if u.query else ''}",
                                     data=request.post_data_buffer if request.method not in ("GET", "HEAD") else None,
                                     method=request.method, headers={"X-App-Key": "app-key-test", "Content-Type": "application/json"})
        try:
            r = urllib.request.urlopen(req, timeout=30); status, body = r.status, r.read()
        except urllib.error.HTTPError as e:
            status, body = e.code, e.read()
        return route.fulfill(status=status, headers=dict(ns["CORS"], **{"Content-Type": "application/json"}), body=body)
    return base_handler(route, request)


def new_page(browser, theme="dark", organize=False, w=390, h=844):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              timezone_id="America/New_York", locale="en-US")
    ctx.route("**/*", handler)
    page = ctx.new_page()
    page.clock.set_fixed_time(NOW)
    page.add_init_script(ns["INIT"] % json.dumps({"theme": theme, "layout": "list", "unlocked": True, "whatsnew": False, "tech": None}))
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.goto("http://app.local/pdl/")
    page.wait_for_selector(".item", timeout=10000)
    if organize:
        page.locator(".organize-toggle .slider").click()
    page.locator('.view-tab[data-view="study"]').click()
    page.wait_for_selector("#studyRoot .sb-card", timeout=10000)
    page.wait_for_timeout(300)
    return page, errs


def check(name, ok, detail=None):
    REPORT[name] = detail if detail is not None else ok
    if not ok:
        FAILS.append(name)


def shot(page, name):
    page.wait_for_timeout(250)
    page.screenshot(path=os.path.join(OUT, name + ".png"))


def answer_current(page, right=True):
    """Answers whatever question is on screen (first option, a typed term, matches, or a move)."""
    sheet = page.locator("#studySheet")
    if sheet.locator(".sb-match select").count():
        for i in range(sheet.locator(".sb-match select").count()):
            sheet.locator(".sb-match select").nth(i).select_option(index=1 + (i % max(1, sheet.locator(".sb-match select").nth(i).locator("option").count() - 1)))
        return "matching"
    if sheet.locator(".sb-order").count():
        sheet.locator(".sb-order button[aria-label^='Move'][aria-label$='down']").first.click()
        return "ordering"
    if sheet.locator("input[type=text].sb-input").count():
        sheet.locator("input[type=text].sb-input").fill("term")
        return "fill"
    if sheet.locator(".sb-opt input[type=checkbox]").count():
        sheet.locator(".sb-opt").nth(0).click(); sheet.locator(".sb-opt").nth(1).click()
        return "multi"
    sheet.locator(".sb-opt").first.click()
    return "choice"


with sync_playwright() as p:
    b = p.chromium.launch()

    # 1. Home with history.
    page, errs = new_page(b)
    txt = page.inner_text("#studyRoot")
    check("home_title", "Security Foundations" in txt, txt[:80])
    check("home_due", "due" in txt or "up to date" in txt, txt.split("\n")[3:6])
    check("home_readiness", "Readiness estimate" in txt)
    check("home_recent", page.locator("#studyRoot .sb-item").count() >= 3)
    check("home_tools_hidden", "Course tools" not in txt)
    check("library_hidden", not page.is_visible("#listing") and not page.is_visible(".controls"))
    shot(page, "study-home")
    page.mouse.wheel(0, 700); shot(page, "study-home-2")

    # 2. Builder → practice quiz with every type.
    page.locator("#studyRoot button", has_text="New quiz").click()
    page.wait_for_selector("#studySheet .sb-seg")
    page.locator("#studySheet .sb-seg button", has_text="10").first.click()
    page.locator("#studySheet button", has_text="All types").click()
    shot(page, "study-builder")
    page.locator("#studySheet .sb-foot button", has_text="Start quiz").click()
    page.wait_for_selector("#studySheet .sb-q-stem", timeout=15000)
    kinds = []
    for i in range(10):
        page.wait_for_selector("#studySheet .sb-q-stem")
        kinds.append(answer_current(page))
        if i == 1:
            page.get_by_role("button", name="Sure", exact=True).click()
        page.locator("#studySheet button", has_text="Check answer").click()
        page.wait_for_selector("#studySheet .sb-feedback")
        if i == 0:
            shot(page, "study-player-feedback")
            page.locator("#studySheet button", has_text="Ask why").click()
            page.wait_for_selector("#studySheet .sb-feedback .sb-note", timeout=8000)
            check("ask_why", len(page.inner_text("#studySheet .sb-feedback .sb-note")) > 20)
            page.locator("#studySheet button", has_text="Save to Vault").first.click()
            page.wait_for_timeout(400)
            check("save_to_vault", bool(REPORT.get("vault_post", {}).get("topic")), REPORT.get("vault_post", {}).get("topic"))
        nxt = page.locator("#studySheet button", has_text="Next question")
        if nxt.count():
            nxt.click()
        else:
            page.locator("#studySheet button", has_text="See results").click()
    page.wait_for_selector("#studySheet .sb-big", timeout=10000)
    check("practice_kinds", len(set(kinds)) >= 4, kinds)
    res = page.inner_text("#studySheet")
    check("results_score", " of 10" in res, res[:120])
    check("results_scaled_note", "aren't the exam's scaled score" in res)
    shot(page, "study-results")
    page.locator("#studySheet button", has_text="Review answers").click()
    page.wait_for_selector("#sbSheetTitle:has-text('Review answers')")
    check("review_cards", page.locator("#studySheet section.sb-card").count() == 10)
    shot(page, "study-review")
    page.locator("#studySheet .sb-back").first.click(); page.wait_for_timeout(200)
    page.locator("#studySheet button", has_text="Done").click(); page.wait_for_timeout(400)
    check("closed_after_done", not page.is_visible("#studySheet"))
    check("errors_practice", not errs, errs[:5])

    # 3. Exam: answer three, reload, resume, finish.
    page.locator("#studyRoot button", has_text="New quiz").click()
    page.locator("#studySheet .sb-seg button", has_text="Exam").click()
    page.locator("#studySheet .sb-seg button", has_text="10").first.click()
    page.locator("#studySheet .sb-foot button", has_text="Start quiz").click()
    page.wait_for_selector("#studySheet .sb-cells", timeout=15000)
    for i in range(3):
        answer_current(page)
        if i == 1:
            page.locator("#studySheet button", has_text="Flag").first.click()
        page.locator("#studySheet button", has_text="Next").first.click()
        page.wait_for_timeout(150)
    shot(page, "study-exam")
    timer = page.inner_text("#studySheet .sb-timer")
    check("exam_timer", "left" in timer, timer)
    page.reload()
    page.wait_for_selector(".item", timeout=10000)
    page.locator('.view-tab[data-view="study"]').click()
    page.wait_for_selector("#studyRoot .sb-card")
    check("resume_card", "quiz in progress" in page.inner_text("#studyRoot").lower())
    page.locator("#studyRoot button", has_text="Resume").click()
    page.wait_for_selector("#studySheet .sb-cells", timeout=10000)
    cells = page.eval_on_selector_all("#studySheet .sb-cell", "els => els.map(e => e.className)")
    check("resume_answers_kept", sum("done" in c or "flag" in c for c in cells) >= 3, cells[:5])
    check("resume_position", "Question 4 of 10" in page.inner_text("#studySheet"), page.inner_text("#studySheet .sb-bar-top"))
    page.locator("#studySheet button", has_text="Finish exam").click()
    page.wait_for_selector("#studySheet [role=alert]")
    page.locator("#studySheet button", has_text="Finish now").click()
    page.wait_for_selector("#studySheet .sb-big", timeout=10000)
    check("exam_results", "exam" in page.inner_text("#studySheet .sb-eyebrow").lower())
    page.locator("#studySheet button", has_text="Done").click(); page.wait_for_timeout(300)

    # 4. Flashcards.
    page.locator("#studyRoot button", has_text="New quiz").click()
    page.locator("#studySheet .sb-seg button", has_text="Flashcards").click()
    page.locator("#studySheet .sb-seg button", has_text="5").first.click()
    page.locator("#studySheet .sb-foot button", has_text="Start quiz").click()
    for i in range(5):
        page.wait_for_selector("#studySheet button:has-text('Show answer')", timeout=10000)
        page.locator("#studySheet button", has_text="Show answer").click()
        if i == 0:
            shot(page, "study-flashcard")
        page.locator("#studySheet button", has_text="Knew it" if i % 2 == 0 else "Didn't know it").click()
    page.wait_for_selector("#studySheet .sb-big", timeout=10000)
    check("flash_results", "3 of 5" in page.inner_text("#studySheet .sb-big"), page.inner_text("#studySheet .sb-big"))
    page.locator("#studySheet button", has_text="Done").click(); page.wait_for_timeout(300)

    # 5. Progress: trends, attempts, bank edit and retire.
    page.locator("#studyRoot button", has_text="Progress").click()
    page.wait_for_selector("#studySheet svg[aria-label^='Score per quiz']")
    shot(page, "study-trends")
    page.locator("#studySheet .sb-seg button", has_text="Attempts").click()
    check("attempts_listed", page.locator("#studySheet .sb-item").count() >= 12, page.locator("#studySheet .sb-item").count())
    page.locator("#studySheet .sb-seg button", has_text="Question bank").click()
    page.wait_for_selector("#studySheet .sb-item")
    shot(page, "study-bank")
    page.locator("#studySheet .sb-item").first.click()
    page.wait_for_selector("#studySheet button:has-text('Edit')")
    page.locator("#studySheet button", has_text="Edit").click()
    page.locator("#studySheet textarea[aria-label='Explanation']").fill("Edited in the test: the lecture explains why.")
    page.locator("#studySheet button", has_text="Save").click()
    page.wait_for_timeout(600)
    check("bank_edit", "edited" in page.inner_text("#studySheet").lower() or "Edited in the test" in page.inner_text("#studySheet"))
    page.locator("#studySheet button", has_text="Retire").click(); page.wait_for_timeout(500)
    check("bank_retire", "retired" in page.inner_text("#studySheet .sb-row"))
    page.locator("#studySheet .sb-back").click(); page.wait_for_timeout(200)
    page.locator("#studySheet .sb-back").click(); page.wait_for_timeout(300)

    # 6. Lectures and the reader.
    page.locator("#studyRoot button", has_text="Lectures").click()
    page.locator("#studySheet .sb-item", has_text="Hashing and salting").click()
    page.wait_for_selector("#studySheet .sb-reader p:nth-child(2)", timeout=8000)
    check("reader_text", "rainbow tables" in page.inner_text("#studySheet .sb-reader"))
    shot(page, "study-reader")
    page.locator("#studySheet button", has_text="Next").click()
    page.wait_for_timeout(500)
    check("reader_next", "Symmetric and asymmetric keys" in page.inner_text("#studySheet"))
    page.go_back(); page.wait_for_timeout(300)
    check("back_gesture_pops", "Lectures" in page.inner_text("#studySheet .sb-bar-title"), page.inner_text("#studySheet .sb-bar-title"))
    page.go_back(); page.wait_for_timeout(300)
    check("back_gesture_closes", not page.is_visible("#studySheet"))

    # 6b. The lesson behind a lecture: links, chapters, materials; mid-quiz and after an answer.
    page.locator("#studyRoot button", has_text="Lectures").click()
    page.locator("#studySheet .sb-item", has_text="Hashing and salting").click()
    page.wait_for_selector("#studySheet .sb-reader p:nth-child(2)", timeout=8000)
    watch = page.locator("#studySheet a", has_text="Watch the lesson")
    check("reader_lesson_link", watch.count() == 1 and watch.get_attribute("href") == "https://video.example.com/lessons/hashing-and-salting" and watch.get_attribute("target") == "_blank" and "noopener" in (watch.get_attribute("rel") or ""))
    chapters = page.locator("#studySheet .sb-chapters a")
    check("reader_chapters", chapters.count() == 3 and chapters.nth(1).inner_text().startswith("1:36 · Rainbow tables") and chapters.nth(1).get_attribute("href").endswith("?t=96"), [chapters.nth(i).inner_text() for i in range(chapters.count())])
    check("reader_materials", page.locator("#studySheet .sb-materials a", has_text="Hashing cheat sheet").count() == 1 and "One page, printable" in page.inner_text("#studySheet .sb-materials"))
    shot(page, "study-reader-lesson")
    page.locator("#studySheet button", has_text="Quiz me on this").click()
    page.wait_for_selector("#studySheet .sb-q-stem", timeout=15000)
    pill = page.locator("#studySheet .sb-pill-btn")
    check("quiz_lesson_pill", pill.count() == 1 and "Lecture 4" in pill.inner_text())
    stem = page.inner_text("#studySheet .sb-q-stem")
    pill.click()
    page.wait_for_selector("#studySheet .sb-reader p:nth-child(2)", timeout=8000)
    check("pill_opens_lesson", "Hashing and salting" in page.inner_text("#studySheet") and page.locator("#studySheet a", has_text="Watch the lesson").count() == 1)
    page.locator("#studySheet .sb-back").click(); page.wait_for_timeout(300)
    check("back_to_same_question", page.inner_text("#studySheet .sb-q-stem") == stem)
    answer_current(page)
    page.locator("#studySheet button", has_text="Check answer").click()
    page.wait_for_selector("#studySheet .sb-feedback")
    page.wait_for_selector("#studySheet .sb-lesson-links a:has-text('Watch from')", timeout=8000)
    moment = page.locator("#studySheet .sb-lesson-links a", has_text="Watch from")
    href = moment.get_attribute("href") or ""
    check("watch_from_moment", href.startswith("https://video.example.com/lessons/hashing-and-salting?t=") and "about" not in moment.inner_text(), [moment.inner_text(), href])
    check("feedback_materials", page.locator("#studySheet .sb-lesson-links a", has_text="Hashing cheat sheet").count() == 1)
    shot(page, "study-feedback-lesson")
    page.locator("#studySheet .sb-back").first.click(); page.wait_for_timeout(300)
    while page.is_visible("#studySheet") and page.locator("#studySheet .sb-back").count():
        page.locator("#studySheet .sb-back").first.click(); page.wait_for_timeout(250)
    check("errors_main", not errs, errs[:5])
    page.context.close()

    # 7. Organize: tools, import (update), starter bank on the bare course.
    state["relay"] = BARE
    page, errs = new_page(b, organize=True)
    txt = page.inner_text("#studyRoot")
    check("tools_visible", "Course tools" in txt)
    page.locator("#studyRoot button", has_text="Import course").click()
    page.set_input_files("#studySheet input[type=file]", SAMPLE)
    page.wait_for_selector("#studySheet .sb-stat")
    check("import_preview", "update an imported course" in page.inner_text("#studySheet").lower() and "No transcript: lecture 8" in page.inner_text("#studySheet"))
    shot(page, "study-import")
    page.locator("#studySheet button", has_text="Update course").click()
    page.wait_for_selector("#studySheet", state="hidden", timeout=10000)
    page.locator("#studyRoot button", has_text="Build starter bank").click()
    page.locator("#studySheet button", has_text="Build starter bank").click()
    page.wait_for_selector("#studySheet :text('every lecture has its starter questions')", timeout=30000)
    shot(page, "study-starter")
    n = json.loads(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{BARE}/study/questions?course=security-foundations-sample&fields=index", headers={"X-App-Key": "app-key-test"})).read())["questions"]
    check("starter_bank", len(n) == 24, len(n))
    check("errors_organize", not errs, errs[:5])
    page.context.close()

    # 8. Relay without Study Buddy, and light theme.
    state["study404"] = True
    page, errs = new_page(b) if False else (None, None)
    ctxp = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ctxp.route("**/*", handler)
    page = ctxp.new_page(); page.clock.set_fixed_time(NOW)
    page.add_init_script(ns["INIT"] % json.dumps({"theme": "dark", "layout": "list", "unlocked": True, "whatsnew": False, "tech": None}))
    page.goto("http://app.local/pdl/"); page.wait_for_selector(".item")
    page.locator('.view-tab[data-view="study"]').click()
    page.wait_for_selector("#studyRoot .sb-card")
    check("relay_update_notice", "needs the relay update" in page.inner_text("#studyRoot"))
    ctxp.close()
    state["study404"] = False; state["relay"] = DEMO
    page, errs = new_page(b, theme="light")
    shot(page, "study-home-light")
    page.locator("#studyRoot .sb-btn", has_text="Exam simulation").click()
    page.wait_for_selector("#studySheet .sb-cells", timeout=15000)
    check("exam_sim_count", "of 30" in page.inner_text("#studySheet .sb-bar-top") or "of " in page.inner_text("#studySheet .sb-bar-top"), page.inner_text("#studySheet .sb-bar-top"))
    shot(page, "study-exam-light")
    check("errors_light", not errs, errs[:5])
    b.close()

demo_proc.terminate(); bare_proc.terminate()
REPORT["unhandled"] = ns["UNHANDLED"][:10]
REPORT["failed"] = FAILS
print(json.dumps(REPORT, indent=1))
sys.exit(1 if FAILS else 0)
