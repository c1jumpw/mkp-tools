"""
=============================================================================
FILE: guides/dayforge/shots.py
VERSION: v7 (2026-12-14)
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
  routines, admins, a connected "Work calendar"). Dates are relative to
  "today" in America/New_York, so the planner always looks current.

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
  v5  2026-12-09  Calendar-style planner: dashboard / header / quickadd /
                  pinned / tray / timeline / phone-dashboard /
                  dashboard-light replaced by planner, planner-week,
                  phone-planner, planner-light, add-task, unscheduled, grid,
                  pinned, calendars, event; task and menu retaken (the menu
                  is now role=menu with menuitems). Example Google calendar
                  (calendar_connections + an .ics answered for the
                  dayforge-ical function) and a DayForge calendar link
                  (calendar_feeds). The grid is scrolled to a fixed hour so
                  pictures don't depend on the time the job runs.
  v6  2026-12-11  open-chooser (phone opens on two choices: + New note or
                  the most recent note); quick-note is now the editor after
                  tapping + New note. Setting key dayforge-open-with.
  v7  2026-12-14  Playbook and Sort notes: example playbook rows, an answer
                  for the dayforge-sort function, captures playbook and
                  sort-review; open-chooser gains its Sort row (pin 4).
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
# A connected Google calendar (migration 011) and the DayForge calendar link.
CALENDARS = [dict(id='c1', user_id=UID, kind='ical', name='Work calendar',
                  url='https://calendar.google.com/calendar/ical/example/private-example/basic.ics',
                  color='#7986cb', enabled=True, created_at=NOW)]
FEEDS = [dict(user_id=UID, token='0f6b8c1e-2d4a-4e7b-9c3d-5a1f2e8b7c60', created_at=NOW)]


def ics_day(off):
    """YYYYMMDD for today + off, as used in the example .ics."""
    return (today + dt.timedelta(days=off)).strftime('%Y%m%d')


# What the dayforge-ical function hands back for "Work calendar": floating
# local times, so they land at the same hours whatever zone the job runs in.
ICS = '\r\n'.join([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Work calendar',
    'BEGIN:VEVENT', 'UID:g1', f'DTSTART:{ics_day(0)}T153000', f'DTEND:{ics_day(0)}T161500',
    'SUMMARY:Design review', 'LOCATION:Room 4B', 'DESCRIPTION:Walk through the new home page.', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:g2', f'DTSTART;VALUE=DATE:{ics_day(0)}', f'DTEND;VALUE=DATE:{ics_day(1)}',
    'SUMMARY:Product launch', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:g3', f'DTSTART:{ics_day(1)}T100000', f'DTEND:{ics_day(1)}T103000',
    'SUMMARY:1:1 with Priya', 'END:VEVENT',
    'END:VCALENDAR'])

def pbrow(kind, key, title, summary='', system='dayforge', target='', places=(), size='', title_pattern='', sort=100, details='', examples=''):
    """One example Playbook row (migration 012)."""
    return dict(id='pb-' + key, kind=kind, key=key, title=title, summary=summary, details=details, title_pattern=title_pattern,
                size=size, system=system, target=target, places=list(places), examples=examples, sort=sort, active=True,
                updated_at=NOW, updated_by=None)


# A slice of the real seed (dayforge/supabase/migrations/012), enough for the pictures.
PLAYBOOK = [
    pbrow('place', 'dayforge-dated', 'DayForge › Planner (a day or time)', 'Things only you do, tied to a day or a time: appointments, errands, calls you make yourself.', target='dated', sort=10, details='Give it the date, and a start time and length when there is one.'),
    pbrow('place', 'dayforge-unscheduled', 'DayForge › Unscheduled', 'Your own personal to-dos with no day yet, usually quick (A) ones you will do yourself.', target='task', sort=20),
    pbrow('place', 'dayforge-pinned', 'DayForge › Pinned reminders', 'Things to keep in mind that have no time slot: deadlines coming up, birthdays, renewals.', target='pinned', sort=30),
    pbrow('place', 'dayforge-ideas', 'DayForge › Notes · Idea', 'Personal ideas worth keeping that are not actions yet.', target='note:Idea', sort=40),
    pbrow('place', 'dayforge-reference', 'DayForge › Notes · Reference', 'Information to keep that is not an action: lists, addresses, details for later.', target='note:Reference', sort=50),
    pbrow('place', 'core-super-admin-tasks', 'MKC Core › Super Admin › Projects & Tasks', 'Upper-management work that affects one or several entities: growth, finances, accounts.', system='core', target='super-admin › Projects & Tasks', sort=100),
    pbrow('place', 'core-requests', 'MKC Core › Super Admin › Digital Team · Requests', 'Work to hand to the digital team or a bot (delegate: matrix III).', system='core', target='super-admin › Digital Team · Requests', sort=130),
    pbrow('place', 'core-mco-lightbulb', 'MKC Core › Mambay Co › Lightbulb', "Ideas for MCO and MK's ventures.", system='core', target='mambay-co › Lightbulb', sort=210),
    pbrow('activity', 'follow-up', 'FU · Get update · Send update', 'Following up with a contact, lead, prospect or client.', size='A', title_pattern='FU — person re: topic', places=('dayforge-unscheduled', 'core-requests'), examples='FU — Jane Doe re: proposal', sort=150),
    pbrow('activity', 'order-buy', 'Order · Buy', 'Placing an order or buying something.', size='A', title_pattern='Order — what', places=('dayforge-unscheduled', 'core-super-admin-tasks'), sort=160),
    pbrow('activity', 'create', 'Create · Create draft', 'Creating a project, document or piece of content from an idea or notes.', size='varies', title_pattern='Create — what', sort=70),
    pbrow('rule', 'rule-dayforge-or-core', 'DayForge or MKC Core?', 'Only you, personal (MKP), or tied to a day or time: DayForge. It involves a client, the team, money, an entity, or needs tracking or delegating: MKC Core.', sort=10),
    pbrow('rule', 'rule-naming', 'Naming', 'Start with the activity verb: "Verb — what (who)". Keep names, numbers and acronyms exactly as written.', sort=30),
    pbrow('rule', 'rule-detail', 'How much detail (by size)', 'A: a clear title is enough. B and C: Objective, Current situation, Requirements, Steps, Definition of done, Delays, Benefits.', sort=40),
]

# What the dayforge-sort function answers for the example notes.
SORT_ANSWER = {
    'notes': [dict(id='n2', title='', after='archive'), dict(id='n3', title='', after='archive'),
              dict(id='n5', title='', after='keep'), dict(id='n7', title='Book club picks', after='keep')],
    'items': [
        dict(note_id='n2', quote='Draft budget', kind='task', activity_key='create', place_key='core-super-admin-tasks', title='Create draft — Q4 budget',
             details='Objective: a first Q4 budget for review.', date='', start_time='', duration_minutes=0, quadrant='I', size='B', category='work', confidence=0.72,
             reason='Finances across the business belong in Super Admin.'),
        dict(note_id='n2', quote='Book offsite https://example.com/venues', kind='task', activity_key='order-buy', place_key='dayforge-dated', title='Book — offsite venue',
             details='', date=d(2), start_time='10:00', duration_minutes=30, quadrant='', size='A', category='work', confidence=0.88, reason='It has a day, and you do it yourself.'),
        dict(note_id='n3', quote='milk, eggs, coffee', kind='task', activity_key='order-buy', place_key='dayforge-unscheduled', title='Order — groceries (milk, eggs, coffee)',
             details='', date='', start_time='', duration_minutes=0, quadrant='', size='A', category='personal', confidence=0.93, reason='A personal errand with no day yet.'),
        dict(note_id='n5', quote='Door code 4417', kind='reference', activity_key='', place_key='dayforge-reference', title='Workshop door and wifi',
             details='', date='', start_time='', duration_minutes=0, quadrant='', size='A', category='personal', confidence=0.9, reason='Information to keep, not an action.'),
    ],
    'remaining': 0, 'model': 'gemini',
}

TABLES = {'tasks': TASKS, 'task_completions': [], 'routines': ROUTINES, 'routine_items': ROUTINE_ITEMS,
          'notes': NOTES, 'note_labels': LABELS, 'task_attachments': [], 'note_attachments': [],
          'voice_notes': [], 'task_voice_notes': [], 'calendar_connections': CALENDARS, 'calendar_feeds': FEEDS,
          'playbook': PLAYBOOK, 'playbook_history': [], 'sort_feedback': [], 'core_queue': []}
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
    if '/functions/v1/dayforge-ical' in url:
        return route.fulfill(status=200, content_type='text/calendar', body=ICS)
    if '/functions/v1/dayforge-sort' in url:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps(SORT_ANSWER))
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


HOUR_PX = 48  # TimeGrid.jsx HOUR_PX: one hour of the calendar grid in CSS px


def grid_to(pg, hour):
    """Scrolls the calendar grid so `hour` (e.g. 6.5 = 6:30 AM) is at the top.
    The app scrolls to "now" on its own, which would make every picture
    depend on the time the job runs."""
    pg.locator('[data-timegrid]').first.wait_for()
    pg.evaluate(f"document.querySelectorAll('[data-timegrid]').forEach(e => e.scrollTop = {hour * HOUR_PX})")
    pg.wait_for_timeout(250)


def day_label(off):
    """A day's button name in the app (en-US), e.g. 'Wednesday, December 9'."""
    x = today + dt.timedelta(days=off)
    return f"{x.strftime('%A, %B')} {x.day}"


def open_planner(browser, w=1280, h=900, scale=1.5, view='day', hour=6.5, **kw):
    """open_page on the planner in Day or Week view, grid scrolled to `hour`,
    with the example Google events loaded."""
    init = kw.pop('extra_init', '')
    init += f"localStorage.setItem('dayforge-planner-view', {json.dumps(view)});"
    init += "localStorage.setItem('dayforge-planner-nav', 'expanded');localStorage.setItem('dayforge-planner-panel', 'open');"
    ctx, pg = open_page(browser, w, h, scale, extra_init=init, **kw)
    pg.locator('[data-timegrid]').first.wait_for()
    try:
        pg.get_by_text('Design review').first.wait_for(timeout=5000)
    except Exception:
        print('  ! example Google events did not load')
    grid_to(pg, hour)
    return ctx, pg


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

        # ---- The planner: Day view on a computer ----
        ctx, pg = open_planner(b)
        nav = pg.get_by_role('navigation', name='Planner menu')
        capture(pg, out, 'planner', 'viewport', [
            (1, pg.get_by_role('button', name='Main menu'), 'right'),
            (2, pg.get_by_role('button', name='New task', exact=True), 'right'),
            (3, pg.locator('[data-mini-month]'), 'top'),
            (4, nav.get_by_role('button', name='Routines'), 'right'),
            (5, pg.get_by_role('button', name='Today', exact=True), 'top'),
            (6, pg.get_by_role('button', name='Next day'), 'top'),
            (7, pg.get_by_role('group', name='View', exact=True), 'left'),
            (8, pg.get_by_role('button', name='Hide Unscheduled'), 'top'),
            (9, pg.get_by_text('Design review').first, 'right'),
            (10, pg.get_by_label('Add a task').locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]'), 'left'),
            (11, pg.get_by_role('heading', name='Unscheduled', exact=True), 'left'),
        ])

        # Calendar grid close-up: all-day row, a few blocks, a Google event.
        allday = pg.locator('[data-allday]').first.locator('xpath=ancestor::div[contains(@class,"flex")][1]')
        grid_to(pg, 6.75)
        tg = pg.locator('[data-timegrid]').first.bounding_box()
        ad = allday.bounding_box()
        workout = pg.locator('[role="group"]').filter(has_text='Morning workout').first
        capture(pg, out, 'grid', {'x': tg['x'], 'y': ad['y'], 'width': tg['width'], 'height': (tg['y'] - ad['y']) + 10.5 * HOUR_PX}, [
            (1, workout.get_by_role('button', name='Mark done'), 'left'),
            (2, pg.get_by_text('Write project brief').first, 'right'),
            (3, pg.get_by_text('Product launch').first, 'right'),
            (4, pg.get_by_text('Design review').first, 'right'),
            (5, pg.locator(f'[data-slot="{d(0)}T08"]'), 'center'),
            (6, pg.locator('[data-allday]').first, 'left'),
        ])

        # Add a task (side panel), three lines typed in.
        panel = pg.locator('[data-side-panel]')
        box = pg.get_by_label('Add a task')
        box.fill('Call the bank\nFinish slide deck\nBuy printer ink')
        pg.wait_for_timeout(200)
        pb = panel.bounding_box()
        addbox = box.locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]')
        ab = addbox.bounding_box()
        capture(pg, out, 'add-task', {'x': pb['x'], 'y': pb['y'], 'width': pb['width'], 'height': ab['y'] + ab['height'] - pb['y'] + 14}, [
            (1, box, 'right'),
            (2, addbox.get_by_role('button', name='Personal'), 'top'),
            (3, addbox.get_by_role('button', name='To-do'), 'top'),
            (4, addbox.get_by_role('button', name='Pin it (always in view, no time)'), 'left'),
            (5, addbox.get_by_role('button', name='Add', exact=True), 'left'),
        ])
        box.fill('')
        pg.locator('body').click(position={'x': 5, 'y': 5})  # close the box again
        pg.wait_for_timeout(200)

        # Unscheduled list (side panel), pointer resting on a row.
        row = pg.locator('[data-task-row="t8"]')
        row.hover()
        pg.wait_for_timeout(250)
        uh = pg.get_by_role('heading', name='Unscheduled', exact=True).bounding_box()
        last = pg.locator('[data-task-row="t10"]').bounding_box()
        capture(pg, out, 'unscheduled', {'x': pb['x'], 'y': uh['y'] - 14, 'width': pb['width'], 'height': last['y'] + last['height'] - uh['y'] + 26}, [
            (1, row.get_by_role('button', name='Mark done'), 'left'),
            (2, pg.locator('[data-task-row="t9"]').get_by_text('Renew passport'), 'right'),
            (3, row.get_by_role('button', name='Delete Call the dentist'), 'top'),
            (4, panel.get_by_role('button', name='Clear all').last, 'left'),
        ])

        # A Google Calendar event, opened.
        pg.get_by_text('Design review').first.click()
        pop = pg.get_by_role('dialog', name='Design review')
        pop.wait_for()
        capture(pg, out, 'event', pop, pad=10)
        ctx.close()

        # ---- Pinned reminders: Add a task with Pin turned on ----
        ctx, pg = open_planner(b)
        panel = pg.locator('[data-side-panel]')
        box = pg.get_by_label('Add a task')
        box.click()
        addbox = box.locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]')
        addbox.get_by_role('button', name='Pin it (always in view, no time)').click()
        box.fill('Book flu shot')
        pg.wait_for_timeout(200)
        pb = panel.bounding_box()
        last = pg.locator('[data-task-row="t12"]').bounding_box()
        capture(pg, out, 'pinned', {'x': pb['x'], 'y': pb['y'], 'width': pb['width'], 'height': last['y'] + last['height'] - pb['y'] + 12}, [
            (1, addbox.get_by_role('button', name='Pin it (always in view, no time)'), 'left'),
            (2, box, 'right'),
            (3, addbox.get_by_role('button', name='Pin', exact=True), 'left'),
            (4, pg.locator('[data-task-row="t11"]').get_by_text('Car registration due Nov 15'), 'right'),
            (5, panel.get_by_role('button', name='Clear all').first, 'left'),
        ])
        ctx.close()

        # ---- Week view ----
        ctx, pg = open_planner(b, view='week', hour=6.75)
        capture(pg, out, 'planner-week', 'viewport', [
            (1, pg.get_by_role('group', name='View', exact=True), 'left'),
            (2, pg.get_by_role('button', name='Next week'), 'top'),
            (3, pg.get_by_role('button', name=day_label(0)).last, 'top'),
        ])
        ctx.close()

        # ---- Light theme (no pins) ----
        ctx, pg = open_planner(b, theme='light')
        capture(pg, out, 'planner-light', 'viewport')
        ctx.close()

        # ---- Phone: a touch screen that opens on the day view ----
        ctx, pg = open_planner(b, 390, 844, 2, hour=6.5, touch=True,
                               extra_init="localStorage.setItem('dayforge-open-with', 'off');")
        grid_to(pg, 6.5)
        capture(pg, out, 'phone-planner', 'viewport', [
            (1, pg.get_by_role('button', name='Main menu'), 'right'),
            (2, pg.get_by_role('button', name='Pick a date'), 'right'),
            (3, pg.get_by_role('button', name='Today', exact=True), 'left'),
            (4, pg.locator('[data-week-strip]').get_by_role('button', name=day_label(0)), 'top'),
            (5, pg.locator('[data-pinned-strip]').get_by_role('button').first, 'top'),
            (6, pg.get_by_role('button', name='Drag to move Write project brief'), 'left'),
            (7, pg.get_by_role('button', name='New task', exact=True), 'left'),
            (8, pg.get_by_role('button', name=re.compile('^Unscheduled')), 'top'),
        ])
        ctx.close()

        # ---- Calendar connections (Google Calendar in and out) ----
        ctx, pg = open_planner(b, 1280, 1300)
        pg.get_by_role('navigation', name='Planner menu').get_by_role('button', name='Calendars').click()
        cal = pg.get_by_role('dialog', name='Calendar connections')
        cal.get_by_label('Your DayForge calendar link').wait_for()
        capture(pg, out, 'calendars', cal, pad=10, pins=[
            (1, cal.get_by_label('Show Work calendar'), 'left'),
            (2, cal.get_by_label('Change the color of Work calendar'), 'top'),
            (3, cal.get_by_label('Name of Work calendar'), 'right'),
            (4, cal.get_by_role('button', name='Remove Work calendar'), 'top'),
            (5, cal.get_by_label('Calendar link', exact=True), 'left'),
            (6, cal.get_by_role('button', name='Where do I find this link?'), 'left'),
            (7, cal.get_by_role('button', name='Add calendar'), 'left'),
            (8, cal.get_by_label('Your DayForge calendar link'), 'left'),
            (9, cal.get_by_role('button', name='Copy'), 'top'),
            (10, cal.get_by_role('button', name='Make a new link'), 'left'),
            (11, cal.get_by_text(re.compile('^Two-way sync')), 'left'),
        ])
        ctx.close()

        # ---- Menu + Account settings ----
        ctx, pg = open_planner(b)
        pg.get_by_label('Account menu').click()
        menu = pg.get_by_role('menu', name='Account menu')
        menu.get_by_role('menuitem', name=re.compile('^Admin')).wait_for()
        capture(pg, out, 'menu', menu, [
            (1, menu.get_by_role('menuitem', name='Account settings'), 'left'),
            (2, menu.get_by_role('menuitem', name=re.compile('^Calendar connections')), 'left'),
            (3, menu.get_by_role('menuitem', name=re.compile('^Admin')), 'left'),
            (4, menu.get_by_role('menuitem', name='↻ Refresh app'), 'left'),
            (5, menu.get_by_role('menuitem', name='Getting started tour'), 'left'),
            (6, menu.get_by_role('menuitem', name=re.compile('Help & guide')), 'left'),
            (7, menu.get_by_role('menuitem', name='Sign out'), 'left'),
        ], pad=14)
        menu.get_by_role('menuitem', name='Account settings').click()
        acc = plate_of(pg, 'Account')
        capture(pg, out, 'account', acc, [
            (1, acc.get_by_text('When I open DayForge on this phone'), 'left'),
            (2, acc.get_by_text('New email (optional)'), 'left'),
            (3, acc.get_by_text('New password (optional)'), 'left'),
            (4, acc.get_by_role('button', name='Save changes'), 'left'),
        ])
        ctx.close()

        # ---- Opening on a phone: two choices, then + New note ----
        ctx, pg = open_page(b, 390, 844, 2, role='user', seen_release=_releases[0]['id'], touch=True)
        ch = pg.locator('[data-open-chooser]')
        ch.get_by_role('button', name='New note').wait_for()
        pg.wait_for_timeout(300)
        capture(pg, out, 'open-chooser', 'viewport', [
            (1, ch.get_by_role('button', name='New note'), 'top'),
            (2, ch.get_by_role('button', name=re.compile('^Most recent note')), 'top'),
            (3, ch.get_by_role('button', name='Go to planner'), 'left'),
            (4, ch.get_by_role('button', name=re.compile('^Sort \\d+ notes')), 'left'),
        ])
        ch.get_by_role('button', name='New note').click()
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
        pg.get_by_role('menuitem', name=re.compile('^Admin')).click()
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

        # ---- Task editor (tall window so the whole card fits) ----
        ctx, pg = open_planner(b, 1280, 1250, hour=9)
        pg.get_by_text('Write project brief').first.click()
        tm = pg.get_by_role('dialog', name='Edit task')
        tm.wait_for()
        pg.wait_for_timeout(300)
        capture(pg, out, 'task', tm, pad=12, pins=[
            (1, tm.get_by_role('button', name='Close'), 'right'),
            (2, tm.get_by_role('button', name='Delete task'), 'top'),
            (3, tm.get_by_role('button', name='Save', exact=True), 'left'),
            (4, tm.get_by_label('Title', exact=True), 'left'),
            (5, tm.get_by_role('group', name='Type'), 'left'),
            (6, tm.get_by_role('switch', name='Give this a date and time block'), 'left'),
            (7, tm.get_by_label('Start time'), 'top'),
            (8, tm.get_by_label('Repeats'), 'left'),
            (9, tm.get_by_role('switch', name='Pin as a general reminder'), 'left'),
            (10, tm.get_by_label('Notes', exact=True), 'left'),
            (11, tm.get_by_role('button', name=re.compile('Record voice note')), 'left'),
            (12, tm.get_by_role('button', name=re.compile('Add file')), 'left'),
            (13, tm.get_by_role('button', name='Move to Unscheduled'), 'left'),
        ])
        ctx.close()

        # ---- Routines (expanded) ----
        ctx, pg = open_planner(b)
        pg.get_by_role('navigation', name='Planner menu').get_by_role('button', name='Routines').click()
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
        ctx, pg = open_planner(b)
        pg.get_by_role('navigation', name='Planner menu').get_by_role('button', name='Export').click()
        ex = plate_of(pg, 'Export to calendar')
        capture(pg, out, 'export', ex, [
            (1, ex.get_by_text('Range', exact=True), 'left'),
            (2, ex.get_by_text('Category', exact=True), 'left'),
            (3, ex.get_by_text('Type', exact=True), 'left'),
            (4, ex.get_by_role('button', name='Download .ics'), 'left'),
        ])
        ctx.close()

        # ---- Playbook (an admin sees Add, Edit, History, Remove) ----
        ctx, pg = open_planner(b, 1280, 1000)
        pg.get_by_role('navigation', name='Planner menu').get_by_role('button', name='Playbook').click()
        pbk = pg.get_by_role('dialog', name='Playbook')
        pbk.locator('[data-entry]').first.wait_for()
        pg.wait_for_timeout(400)
        first = pbk.locator('[data-entry="dayforge-dated"]')
        capture(pg, out, 'playbook', pbk, pad=10, pins=[
            (1, pbk.get_by_role('tablist', name='Playbook sections'), 'left'),
            (2, pbk.get_by_label('Search the Playbook'), 'left'),
            (3, first.locator('h4'), 'left'),
            (4, first.get_by_text('Task on a day'), 'right'),
            (5, first.get_by_role('button', name=re.compile('^Edit ')), 'top'),
            (6, first.get_by_role('button', name=re.compile('^History of ')), 'top'),
            (7, pbk.get_by_role('button', name='Add'), 'left'),
        ])
        ctx.close()

        # ---- Sort notes: Gemini's suggestions for review ----
        ctx, pg = open_planner(b, 1280, 1000)
        pg.get_by_role('navigation', name='Planner menu').get_by_role('button', name=re.compile('^Notes')).click()
        pg.locator('[data-sort-button]').click()
        srt = pg.get_by_role('dialog', name='Sort notes')
        srt.locator('[data-sort-item]').first.wait_for()
        pg.wait_for_timeout(500)
        it1 = srt.locator('[data-sort-item]').nth(0)
        it2 = srt.locator('[data-sort-item]').nth(1)
        capture(pg, out, 'sort-review', srt, pad=10, pins=[
            (1, srt.get_by_role('button', name=re.compile(r'^Accept \d+ sure$')), 'left'),
            (2, it1.get_by_label('Kind'), 'left'),
            (3, it1.get_by_label('Title'), 'top'),
            (4, it1.get_by_label('Place'), 'left'),
            (5, it1.get_by_text(re.compile('^MKC Core: waits')), 'left'),
            (6, it1.get_by_text(re.compile('^Likely')), 'left'),
            (7, it1.get_by_role('button', name='Accept'), 'left'),
            (8, it2.get_by_label('Date'), 'top'),
            (9, srt.get_by_role('button', name='Playbook'), 'left'),
        ])
        ctx.close()

        # ---- Notes screen (computer) ----
        ctx, pg = open_planner(b)
        pg.get_by_role('navigation', name='Planner menu').get_by_role('button', name=re.compile('^Notes')).click()
        pg.get_by_role('button', name='Take a note…').wait_for()
        pg.wait_for_timeout(300)
        nav = pg.get_by_role('navigation', name='Notes menu')
        kn = pg.locator('.keep-notes')  # the planner's own Main menu sits underneath
        capture(pg, out, 'notes', 'viewport', [
            (1, kn.get_by_role('button', name='Main menu'), 'right'),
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
            (1, pg.locator('.keep-notes').get_by_role('button', name='Main menu'), 'right'),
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
