"""
=============================================================================
FILE: guides/dayforge/shots.py
VERSION: v4 (2026-12-09)
=============================================================================
PURPOSE
  Captures every DayForge figure used by the guide and the getting-started
  tour, from the REAL app running locally, with EXAMPLE data.
  - Fakes a signed-in session in localStorage and answers every Supabase
    call with the example rows below, so no database or login is needed.
  - Each figure records its pin positions (see lib/capture.py); a renamed
    or removed button shows up as a missing pin and fails the build.

USAGE (normally via guides/run.py)
  DayForge dev server must be running: (cd dayforge && npx vite --port 5180)
  python guides/dayforge/shots.py <out_dir>

EXAMPLE DATA
  Everything below is invented for the screenshots (tasks, notes, labels,
  routines, admins). Dates are relative to "today" in America/New_York, so
  the Forecast and timeline always look current.

CHANGE LOG
  /guide/changelog.json is answered from dayforge/CHANGELOG.md and the git
  history at capture time (lib/changelog.py), so the What's new and Admin
  pictures always show the release being built, not the previous one.

REVISION HISTORY
  v1  2026-11-18  Initial captures.
  v2  2026-11-20  Roles: open_page(role=...) answers is_admin / list_admins;
                  new captures whats-new, admin-log, admin-admins; the menu
                  shows Admin (6 markers).
  v3  2026-12-09  New database (mkp-tools project): REF updated. New capture
                  quick-note (phone with touch, opens straight to a new
                  note); Account settings gains the "When I open DayForge"
                  marker. open_page(touch=, extra_init=).
  v4  2026-12-09  Keep-style Notes screen: example notes gain title /
                  archived / trashed_at (one archived, one in Trash); new
                  captures notes (computer), notes-phone, notes-trash,
                  edit-labels (replaces labels-manage); note-card,
                  note-editor and quick-note retaken with the new markers.
=============================================================================
"""
import datetime as dt
import json
import os
import re
import sys
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
from playwright.sync_api import sync_playwright  # noqa: E402
from browser import launch, fonts  # noqa: E402
from capture import capture  # noqa: E402
from changelog import parse_changelog, git_history  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
_releases = parse_changelog(os.path.join(REPO, 'dayforge', 'CHANGELOG.md'))
_commits, _complete = git_history(REPO, ['dayforge'])
CHANGELOG_JSON = json.dumps({'app': 'DayForge', 'generated': dt.date.today().isoformat(), 'releases': _releases,
                             'commits': _commits, 'commitsComplete': _complete})
ADMINS = [{'user_id': '00000000-0000-0000-0000-000000000001', 'email': 'you@example.com', 'created_at': '2026-08-04T12:00:00Z'},
          {'user_id': '00000000-0000-0000-0000-000000000002', 'email': 'sam@example.com', 'created_at': '2026-11-20T12:00:00Z'}]

APP = os.environ.get('DAYFORGE_URL', 'http://localhost:5180/')
REF = 'gnhrdsndmjswkmcmoamr'  # DayForge's Supabase project ref (public; used in the auth storage key)
BASE = f'https://{REF}.supabase.co'
TZ = 'America/New_York'
today = dt.datetime.now(ZoneInfo(TZ)).date()
NOW = dt.datetime.now(dt.timezone.utc).isoformat()
UID = '00000000-0000-0000-0000-000000000001'


def d(off):
    return (today + dt.timedelta(days=off)).isoformat()


def task(i, title, **kw):
    row = dict(id=f't{i}', user_id=UID, title=title, notes=None, type='todo', category='work', pinned=False,
               date=None, start_time=None, duration_minutes=30, completed=False, recurrence='none',
               recurrence_days=[], created_at=NOW)
    row.update(kw)
    return row


TASKS = [
    task(1, 'Morning workout', category='personal', date=d(0), start_time='07:00:00', duration_minutes=45, recurrence='daily'),
    task(2, 'Plan the week', date=d(0), start_time='09:00:00', duration_minutes=60, completed=True),
    task(3, 'Write project brief', date=d(0), start_time='10:00:00', duration_minutes=120, notes='- Scope and goals\n- Timeline\n- Budget draft'),
    task(4, 'Lunch with Sam', category='personal', type='event', date=d(0), start_time='12:30:00', duration_minutes=60),
    task(5, 'Client call', type='event', date=d(0), start_time='14:00:00', duration_minutes=30),
    task(6, 'Review invoices', date=d(0), start_time='14:00:00', duration_minutes=60),
    task(7, 'Pick up groceries', category='personal', date=d(0), start_time='17:30:00', duration_minutes=30),
    task(8, 'Call the dentist', category='personal'),
    task(9, 'Renew passport', category='personal', duration_minutes=60),
    task(10, 'Reply to Priya', duration_minutes=15),
    task(11, 'Car registration due Nov 15', category='personal', type='reminder', pinned=True),
    task(12, "Mom's birthday on Sunday", category='personal', type='reminder', pinned=True),
    task(13, 'Team standup', type='event', date=d(1), start_time='09:30:00', duration_minutes=15, recurrence='weekly', recurrence_days=[1, 2, 3, 4, 5]),
    task(14, 'Dentist appointment', category='personal', type='event', date=d(2), start_time='11:00:00', duration_minutes=60),
    task(15, 'Quarterly review prep', date=d(3), start_time='13:00:00', duration_minutes=90),
    task(16, 'Send proposal', date=d(1), start_time='15:00:00', duration_minutes=45),
]
ROUTINES = [dict(id='r1', user_id=UID, name='Weekday morning', created_at=NOW),
            dict(id='r2', user_id=UID, name='Sunday reset', created_at=NOW)]
ROUTINE_ITEMS = [
    dict(id='ri1', routine_id='r1', user_id=UID, title='Morning workout', category='personal', type='todo', start_time='07:00:00', duration_minutes=45, sort_order=0),
    dict(id='ri2', routine_id='r1', user_id=UID, title='Inbox zero', category='work', type='todo', start_time='08:30:00', duration_minutes=30, sort_order=1),
    dict(id='ri3', routine_id='r1', user_id=UID, title='Deep work block', category='work', type='todo', start_time='09:00:00', duration_minutes=120, sort_order=2),
    dict(id='ri4', routine_id='r2', user_id=UID, title='Meal prep', category='personal', type='todo', start_time='15:00:00', duration_minutes=90, sort_order=0),
]
LABELS = [dict(id='l1', user_id=UID, name='Work', sort_order=0, created_at=NOW),
          dict(id='l2', user_id=UID, name='Travel', sort_order=0, created_at=NOW),
          dict(id='l3', user_id=UID, name='Ideas', sort_order=0, created_at=NOW)]


def note(i, content, **kw):
    """An example note row. title=None means an older note whose first line is its title."""
    r = dict(id=f'n{i}', user_id=UID, content=content, title=None, converted=False, converted_task_id=None, color=None,
             pinned=False, label_ids=[], archived=False, trashed_at=None, created_at=NOW, updated_at=NOW)
    r.update(kw)
    return r


def datelabel(off):
    x = today + dt.timedelta(days=off)
    return f"{x.strftime('%b')} {x.day}, {x.year}"


TRASHED_AT = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2)).isoformat()
NOTES = [
    note(1, '- Book flights\n- Pick a hotel\n* check the cancellation policy\n* ask about breakfast', title=f'{datelabel(0)}: Trip ideas',
         pinned=True, color='blue', label_ids=['l2', 'l3']),
    note(6, '- Renew passport\n- Car inspection', title='Errands', pinned=True),
    note(2, f'{datelabel(-1)}: Q4 planning\n- Draft budget\n- Review hires\n- Book offsite https://example.com/venues', label_ids=['l1']),
    note(3, f'{datelabel(-2)}: Groceries\n- milk\n- eggs\n- coffee', color='green'),
    note(5, 'Door code 4417. Wifi is "workshop-guest".', title='', color='yellow'),
    note(7, '- The Overstory\n- Klara and the Sun\n- Piranesi', title='Book club picks', color='purple', label_ids=['l3']),
    note(4, f'{datelabel(-4)}: Podcast idea\n- Interview format\n- 20 minutes max', label_ids=['l3'], converted=True),
    note(8, 'Receipts from the spring trip', title='Old receipts', archived=True),
    note(9, 'Scratch idea for the newsletter', title='Draft slogan', trashed_at=TRASHED_AT),
]
TABLES = {'tasks': TASKS, 'task_completions': [], 'routines': ROUTINES, 'routine_items': ROUTINE_ITEMS,
          'notes': NOTES, 'note_labels': LABELS, 'task_attachments': [], 'note_attachments': [],
          'voice_notes': [], 'task_voice_notes': []}
SESSION = {
    'access_token': 'example-token', 'token_type': 'bearer', 'expires_in': 3600,
    'expires_at': 4102444800, 'refresh_token': 'example-refresh',
    'user': {'id': UID, 'aud': 'authenticated', 'role': 'authenticated', 'email': 'you@example.com',
             'app_metadata': {}, 'user_metadata': {}, 'created_at': NOW},
}


def handle(route, role='admin'):
    """Answers Supabase REST calls with the example tables; writes echo back.
    role decides the is_admin() answer ('admin' or 'user')."""
    req = route.request
    url = req.url
    if '/rest/v1/rpc/' in url:
        fn = url.split('/rest/v1/rpc/')[1].split('?')[0]
        if fn == 'is_admin':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(role == 'admin'))
        if fn == 'list_admins':
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(ADMINS))
        return route.fulfill(status=204, body='')
    if '/auth/v1/user' in url:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps(SESSION['user']))
    if '/rest/v1/' in url:
        table = url.split('/rest/v1/')[1].split('?')[0]
        rows = TABLES.get(table, [])
        if req.method == 'GET':
            single = 'vnd.pgrst.object' in (req.headers.get('accept') or '')
            return route.fulfill(status=200, content_type='application/json',
                                 body=json.dumps(rows[0] if single and rows else rows))
        body = req.post_data_json if req.post_data else {}
        if isinstance(body, list):
            body = body[0] if body else {}
        return route.fulfill(status=200, content_type='application/json',
                             body=json.dumps({**(rows[0] if rows else {}), **(body or {})}))
    return route.fulfill(status=200, content_type='application/json', body='{}')


def open_page(browser, w, h, scale, signed_in=True, theme='dark', tour_seen=True, role='admin', seen_release=None, touch=False, extra_init=''):
    """New context + page on the app. tour_seen=True keeps the getting-started
    tour and What's new from opening over the screens being captured.
    seen_release: a release id stored on the example account as "seen up to
    here", so What's new opens with everything newer (implies tour_seen=False).
    touch=True makes the page a touch device (a phone, for quick note on open).
    extra_init: more JavaScript to run before the app loads."""
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=scale, timezone_id=TZ,
                              color_scheme='dark' if theme == 'dark' else 'light', has_touch=touch)
    session = json.loads(json.dumps(SESSION))
    if seen_release:
        tour_seen = False
        session['user']['user_metadata'] = {'dayforge_seen_release': {'id': seen_release}}
    init = f"localStorage.setItem('dayforge-theme', {json.dumps(theme)});"
    if tour_seen:
        init += "localStorage.setItem('dayforge-tour-seen', 'capture');"
    if signed_in:
        init += f"localStorage.setItem('sb-{REF}-auth-token', {json.dumps(json.dumps(session))});"
    else:
        init += f"localStorage.removeItem('sb-{REF}-auth-token');"
    ctx.add_init_script(init + extra_init)
    ctx.route(f'{BASE}/**', lambda r: handle(r, role))
    ctx.route('**/guide/changelog.json', lambda r: r.fulfill(status=200, content_type='application/json', body=CHANGELOG_JSON))
    fonts(ctx)
    pg = ctx.new_page()
    pg.goto(APP)
    pg.wait_for_timeout(1200)
    return ctx, pg


def plate_of(pg, text):
    """The panel/modal card (.plate) that contains the given exact text."""
    return pg.get_by_text(text, exact=True).first.locator('xpath=ancestor::div[contains(@class,"plate")][1]')


def run(out):
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = launch(p)

        # ---- Sign in (phone) ----
        ctx, pg = open_page(b, 390, 844, 2, signed_in=False)
        form = pg.locator('form').first
        capture(pg, out, 'login', form.locator('xpath=..'), [
            (1, pg.get_by_placeholder('you@example.com'), 'left'),
            (2, pg.get_by_placeholder('••••••••'), 'left'),
            (3, pg.get_by_role('button', name='Sign in'), 'left'),
        ], pad=12)
        ctx.close()

        # ---- Dashboard overview + panels (desktop) ----
        ctx, pg = open_page(b, 1280, 900, 1.5)
        capture(pg, out, 'dashboard', 'viewport', [
            (1, pg.get_by_text('Quick add', exact=True), 'left'),
            (2, pg.get_by_text('Pinned', exact=True), 'left'),
            (3, pg.get_by_text('Forecast', exact=True), 'left'),
            (4, pg.locator('text=/^[A-Z][a-z]+day, [A-Z][a-z]{2} \\d+$/').first, 'left'),
            (5, pg.get_by_text('Timeline', exact=True), 'left'),
            (6, pg.get_by_text('Tray', exact=True), 'left'),
        ])
        hdr = pg.get_by_role('button', name='Routines').locator('xpath=..')
        capture(pg, out, 'header', hdr, pad=18, pins=[
            (1, pg.get_by_label('Switch to light theme'), 'top'),
            (2, pg.get_by_role('button', name='Routines'), 'top'),
            (3, pg.get_by_role('button', name=re.compile('^Notes')), 'top'),
            (4, pg.get_by_role('button', name='Export'), 'top'),
            (5, pg.get_by_role('button', name='+ New task'), 'top'),
            (6, pg.get_by_label('Account menu'), 'top'),
        ])
        qa = plate_of(pg, 'Quick add')
        qa.locator('textarea').fill('Call dentist\nFinish slide deck\nBuy groceries')
        capture(pg, out, 'quickadd', qa, [
            (1, qa.locator('textarea'), 'top'),
            (2, qa.get_by_role('button', name='Personal'), 'left'),
            (3, qa.get_by_role('button', name='Todo'), 'left'),
            (4, qa.get_by_role('button', name='Add to tray'), 'left'),
        ])
        pn = plate_of(pg, 'Pinned')
        capture(pg, out, 'pinned', pn, [
            (1, pn.get_by_placeholder('Pin a reminder…'), 'left'),
            (2, pn.get_by_role('button', name='Pin', exact=True), 'top'),
            (3, pn.get_by_text('Car registration due Nov 15'), 'left'),
            (4, pn.get_by_text('Clear all', exact=True), 'left'),
        ])
        tr = plate_of(pg, 'Tray')
        capture(pg, out, 'tray', tr, [
            (1, tr.get_by_text('Call the dentist'), 'top'),
            (2, tr.get_by_title('Drag to reschedule').first, 'right'),
            (3, tr.get_by_text('Clear tray', exact=True), 'left'),
        ])
        tl = plate_of(pg, 'Timeline')
        wb = pg.get_by_text('Morning workout').first
        blk = wb.locator('xpath=ancestor::div[contains(@class,"absolute")][1]')
        blk3 = pg.get_by_text('Write project brief').first.locator('xpath=ancestor::div[contains(@class,"absolute")][1]')
        tlb = tl.bounding_box()
        bb = blk.bounding_box()
        capture(pg, out, 'timeline', {'x': tlb['x'], 'y': bb['y'] - 40, 'width': tlb['width'], 'height': 330}, [
            (1, blk.locator('button').first, 'left'),
            (2, wb, 'top'),
            (3, pg.get_by_text('↻').first, 'right'),
            (4, blk3.get_by_label('Delete Write project brief'), 'left'),
            (5, blk3.get_by_title('Drag to reschedule'), 'right'),
        ])
        ctx.close()

        # ---- Menu + Account settings ----
        ctx, pg = open_page(b, 1280, 900, 1.5)
        pg.get_by_label('Account menu').click()
        menu = pg.get_by_role('button', name='Account settings').locator('xpath=..')
        pg.get_by_role('button', name=re.compile('^Admin')).wait_for()
        capture(pg, out, 'menu', menu, [
            (1, pg.get_by_role('button', name='Account settings'), 'left'),
            (2, pg.get_by_role('button', name=re.compile('^Admin')), 'left'),
            (3, pg.get_by_role('button', name='↻ Refresh app'), 'left'),
            (4, pg.get_by_role('button', name='Getting started tour'), 'left'),
            (5, pg.get_by_role('link', name=re.compile('Help & guide')), 'left'),
            (6, pg.get_by_role('button', name='Sign out'), 'left'),
        ], pad=14)
        pg.get_by_role('button', name='Account settings').click()
        acc = plate_of(pg, 'Account')
        capture(pg, out, 'account', acc, [
            (1, acc.get_by_text('When I open DayForge on this phone'), 'left'),
            (2, acc.get_by_text('New email (optional)'), 'left'),
            (3, acc.get_by_text('New password (optional)'), 'left'),
            (4, acc.get_by_role('button', name='Save changes'), 'left'),
        ])
        ctx.close()

        # ---- Quick note on open (phone: a touch screen, opens to a new note) ----
        ctx, pg = open_page(b, 390, 844, 2, role='user', seen_release=_releases[0]['id'], touch=True,
                            extra_init="localStorage.setItem('dayforge-quick-note', 'new');")
        dlg = pg.get_by_role('dialog', name='New note')
        dlg.wait_for()
        pg.wait_for_timeout(300)
        capture(pg, out, 'quick-note', 'viewport', [
            (1, dlg.get_by_label('Title', exact=True), 'left'),
            (2, dlg.get_by_label('Note', exact=True), 'center'),
            (3, dlg.get_by_role('button', name='Close'), 'right'),
        ])
        ctx.close()

        # ---- Admin: change log + admins (desktop, admin account) ----
        ctx, pg = open_page(b, 1280, 900, 1.5, role='admin')
        pg.get_by_label('Account menu').click()
        pg.get_by_role('button', name=re.compile('^Admin')).click()
        dlg = pg.get_by_role('dialog', name='Admin')
        dlg.get_by_role('heading', level=4).first.wait_for()
        capture(pg, out, 'admin-log', dlg, [
            (1, dlg.get_by_role('tablist'), 'left'),
            (2, dlg.get_by_text('Updates', exact=True), 'left'),
            (3, dlg.get_by_placeholder('Search the change log'), 'left'),
            (4, dlg.get_by_role('button', name=re.compile('newest first', re.I)), 'top'),
            (5, dlg.get_by_role('group', name="Who it's for"), 'left'),
            (6, dlg.get_by_role('group', name='Kind of change'), 'left'),
            (7, dlg.get_by_role('button', name='CSV'), 'left'),
            (8, dlg.get_by_role('heading', level=4).first, 'left'),
        ])
        dlg.get_by_role('tab', name='Admins').click()
        dlg.get_by_text('sam@example.com').wait_for()
        capture(pg, out, 'admin-admins', dlg, [
            (1, dlg.get_by_text('sam@example.com'), 'left'),
            (2, dlg.get_by_role('button', name='Remove').last, 'top'),
            (3, dlg.get_by_placeholder('their DayForge sign-in email'), 'left'),
            (4, dlg.get_by_role('button', name='Add admin'), 'top'),
        ])
        ctx.close()

        # ---- What's new (phone, everyday account, two releases unseen) ----
        # Mark "seen" just below the two newest releases an everyday user can see.
        user_idx = [i for i, r in enumerate(_releases) if any(it['audience'] == 'everyone' for it in r['items'])]
        if len(user_idx) >= 2 and user_idx[1] + 1 < len(_releases):
            ctx, pg = open_page(b, 390, 844, 2, role='user', seen_release=_releases[user_idx[1] + 1]['id'])
            wn = pg.get_by_role('dialog', name="What's new")
            wn.wait_for()
            capture(pg, out, 'whats-new', wn, [
                (1, wn.get_by_role('heading', name="What's new", exact=True), 'left'),
                (2, wn.locator('li span').first, 'left'),
                (3, wn.get_by_role('button', name='Got it'), 'top'),
            ], pad=10)
            ctx.close()

        # ---- Task editor ----
        ctx, pg = open_page(b, 1280, 900, 1.5)
        pg.get_by_text('Write project brief').first.click()
        tm = plate_of(pg, 'Edit task')
        capture(pg, out, 'task', tm, [
            (1, tm.get_by_text('Title', exact=True), 'left'),
            (2, tm.get_by_role('button', name=re.compile('Record voice note')), 'left'),
            (3, tm.get_by_role('button', name=re.compile('Add file')), 'left'),
            (4, tm.get_by_text('Type', exact=True), 'left'),
            (5, tm.get_by_text(re.compile('^Pin as a general reminder')), 'left'),
            (6, tm.get_by_text('Give this a date and time block'), 'left'),
            (7, tm.get_by_text('Duration', exact=True), 'left'),
            (8, tm.get_by_text('End time', exact=True), 'left'),
            (9, tm.get_by_text('Repeats', exact=True), 'left'),
            (10, tm.get_by_role('button', name='Send to tray'), 'left'),
            (11, tm.get_by_role('button', name='Save changes'), 'left'),
            (12, tm.get_by_role('button', name='Delete'), 'left'),
        ])
        ctx.close()

        # ---- Routines (expanded) ----
        ctx, pg = open_page(b, 1280, 900, 1.5)
        pg.get_by_role('button', name='Routines').click()
        pg.get_by_role('button', name=re.compile('^Weekday morning')).click()
        rt = plate_of(pg, 'Routine templates')
        capture(pg, out, 'routines', rt, [
            (1, rt.get_by_placeholder('New routine name (e.g. Morning Routine)'), 'left'),
            (2, rt.get_by_role('button', name=re.compile('^Weekday morning')), 'left'),
            (3, rt.get_by_role('button', name='Apply to day').first, 'top'),
            (4, rt.get_by_placeholder('Item title'), 'left'),
            (5, rt.get_by_role('button', name='Add item'), 'left'),
        ])
        ctx.close()

        # ---- Export ----
        ctx, pg = open_page(b, 1280, 900, 1.5)
        pg.get_by_role('button', name='Export').click()
        ex = plate_of(pg, 'Export to calendar')
        capture(pg, out, 'export', ex, [
            (1, ex.get_by_text('Range', exact=True), 'left'),
            (2, ex.get_by_text('Category', exact=True), 'left'),
            (3, ex.get_by_text('Type', exact=True), 'left'),
            (4, ex.get_by_role('button', name='Download .ics'), 'left'),
        ])
        ctx.close()

        # ---- Light theme + phone dashboard (no pins) ----
        ctx, pg = open_page(b, 1280, 900, 1.5, theme='light')
        capture(pg, out, 'dashboard-light', 'viewport')
        ctx.close()
        ctx, pg = open_page(b, 390, 844, 2)
        capture(pg, out, 'phone-dashboard', 'viewport')
        ctx.close()

        # ---- Notes screen (computer) ----
        ctx, pg = open_page(b, 1280, 900, 1.5)
        pg.get_by_role('button', name=re.compile('^Notes')).click()
        pg.get_by_role('button', name='Take a note…').wait_for()
        pg.wait_for_timeout(300)
        nav = pg.get_by_role('navigation', name='Notes menu')
        capture(pg, out, 'notes', 'viewport', [
            (1, pg.get_by_role('button', name='Main menu'), 'right'),
            (2, nav.get_by_text('Travel', exact=True), 'right'),
            (3, pg.get_by_label('Search notes'), 'left'),
            (4, pg.get_by_role('button', name='List view'), 'left'),
            (5, pg.get_by_role('button', name='Back to planner'), 'left'),
            (6, pg.get_by_role('button', name='Take a note…'), 'left'),
            (7, pg.locator('.keep-notes').get_by_role('heading', name='Pinned', exact=True), 'left'),
        ])
        card = pg.locator('[data-note-id="n6"]')  # no labels, so the toolbar markers sit clear of the chips
        card.hover()
        pg.wait_for_timeout(300)
        capture(pg, out, 'note-card', card, pad=10, pins=[
            (1, card.get_by_role('button', name='Unpin note'), 'right'),
            (2, card.get_by_role('button', name='Background options'), 'top'),
            (3, card.get_by_role('button', name='Add label'), 'top'),
            (4, card.get_by_role('button', name='Archive'), 'top'),
            (5, card.get_by_role('button', name='More'), 'top'),
        ])
        nav.get_by_role('button', name='Trash').click()
        trashed = pg.locator('[data-note-id="n9"]')
        trashed.wait_for()
        trashed.hover()
        pg.wait_for_timeout(300)
        capture(pg, out, 'notes-trash', {'x': 0, 'y': 0, 'width': 1280, 'height': 470}, [
            (1, nav.get_by_role('button', name='Trash'), 'right'),
            (2, pg.get_by_role('button', name='Empty Trash'), 'right'),
            (3, trashed.get_by_role('button', name='Restore'), 'right'),
            (4, trashed.get_by_role('button', name='Delete forever'), 'left'),
        ])
        nav.get_by_role('button', name='Edit labels').click()
        el = pg.get_by_role('dialog', name='Edit labels')
        el.wait_for()
        capture(pg, out, 'edit-labels', el, pad=12, pins=[
            (1, el.get_by_label('Create new label', exact=True).last, 'right'),
            (2, el.get_by_label('Rename label Ideas'), 'right'),
            (3, el.get_by_role('button', name='Delete label Ideas'), 'left'),
            (4, el.get_by_role('button', name='Done'), 'left'),
        ])
        ctx.close()

        # ---- Notes on a phone + an open note ----
        ctx, pg = open_page(b, 390, 844, 2)
        pg.get_by_role('button', name=re.compile('^Notes')).click()
        pg.get_by_role('button', name='New note').wait_for()
        pg.wait_for_timeout(300)
        capture(pg, out, 'notes-phone', 'viewport', [
            (1, pg.get_by_role('button', name='Main menu'), 'right'),
            (2, pg.get_by_label('Search notes'), 'center'),
            (3, pg.get_by_role('button', name='List view'), 'top'),
            (4, pg.get_by_role('button', name='New note'), 'left'),
        ])
        pg.locator('[data-note-id="n1"] h3').click()
        dlg = pg.get_by_role('dialog', name='Edit note')
        dlg.wait_for()
        pg.wait_for_timeout(300)
        capture(pg, out, 'note-editor', 'viewport', [
            (1, dlg.get_by_role('button', name='Close'), 'right'),
            (2, dlg.get_by_role('button', name='Unpin note'), 'left'),
            (3, dlg.get_by_role('button', name='Archive'), 'left'),
            (4, dlg.get_by_label('Title', exact=True), 'left'),
            (5, dlg.get_by_label('Note', exact=True), 'center'),
            (6, dlg.get_by_role('button', name='Background options'), 'top'),
            (7, dlg.get_by_role('button', name='More'), 'top'),
        ])
        ctx.close()
        b.close()


if __name__ == '__main__':
    run(sys.argv[1] if len(sys.argv) > 1 else 'shots')
