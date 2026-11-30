"""Use both public data projections, an isolated Pages origin and an authoritative mock clock."""
import os
import re
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader

from calendar_fixtures import worker_cases
from pupil_navigation import finish_short_door

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'build/site/index.html'
WORKER = 'citizenlab-voice.jonashertner.workers.dev'
MIDNIGHT = int(datetime(2026, 11, 30, 23, tzinfo=timezone.utc).timestamp() * 1000)
DAY = 86400000


def public_journey(browser, html, cases):
    with browser.new_context(locale='en-GB', timezone_id='Pacific/Auckland') as context:
        page = context.new_page()
        page.clock.install(time=datetime(2035, 1, 1, tzinfo=timezone.utc))
        clock = {'open': 0}
        fetched, errors = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))

        def route(req):
            parsed = urlsplit(req.request.url)
            if parsed.hostname == 'citizenlab.ch' and parsed.path == '/':
                return req.fulfill(body=html, content_type='text/html')
            if parsed.hostname == 'citizenlab.ch' and parsed.path.startswith('/assets/'):
                name = Path(parsed.path).name
                return req.fulfill(path=str(SITE.parent/'assets'/name))
            if parsed.hostname != WORKER:
                return req.abort()
            headers = {'Access-Control-Allow-Origin': 'https://citizenlab.ch'}
            opened = clock['open']
            if parsed.path == '/api/calendar/status':
                return req.fulfill(headers=headers, json={'openDoors':opened,'today':opened,'preview':not opened,
                    'phase':'complete' if opened==24 else 'advent' if opened else 'preview',
                    'now':MIDNIGHT+(opened-1)*DAY if opened else MIDNIGHT-1,
                    'nextUnlockAt':None if opened==24 else MIDNIGHT+opened*DAY})
            matched = re.fullmatch(r'/api/(calendar|lab)/cases/(\d+)', parsed.path)
            if not matched:
                return req.abort()
            section, number = matched.group(1), int(matched.group(2))
            fetched.append((section, number))
            if number > opened:
                return req.fulfill(headers=headers,status=423,json={'error':'door_locked','day':number})
            return req.fulfill(headers=headers,json=cases[section][number-1])

        context.route('**/*', route)
        page.goto('https://citizenlab.ch/?lang=en&age=17&bfs=2701&dossier=1#coach')
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('#calendar-doors [aria-disabled=true]')).to_have_count(24)
        expect(page.locator('#calendar-lab')).to_be_hidden()
        expect(page.locator('#lab-age')).to_be_hidden()
        for control in page.locator('[data-lab-entry]').all():
            control.evaluate('e => e.click()')
            expect(page.locator('#library')).to_be_hidden()
        assert not fetched
        page.evaluate("location.hash='#tuer-19'")
        expect(page.locator('[data-door="19"]')).to_have_class(re.compile('is-requested'))
        page.emulate_media(media='print')
        expect(page.locator('.print-sheet')).to_be_hidden()
        page.emulate_media(media='screen')
        clock['open'] = 1
        page.clock.fast_forward(1500)
        expect(page.locator('#calendar-doors a')).to_have_count(1)
        expect(page.locator('#calendar-doors [aria-disabled=true]')).to_have_count(23)
        page.locator('#calendar-doors [data-door="1"]').click()
        expect(page.locator('#door-visit')).to_be_visible()
        expect(page.locator('#door-story')).to_have_text(cases['calendar'][0]['quick_opening'])
        expect(page.locator('#main')).to_be_hidden()
        page.locator('#door-complete').evaluate('el => el.click()')
        expect(page.locator('#door-lab')).to_be_hidden()
        page.locator('#door-calendar-top').click()
        expect(page.locator('#calendar-lab')).to_be_hidden()
        page.reload()
        expect(page.locator('#calendar-lab')).to_be_hidden()
        page.locator('#calendar-doors [data-door="1"]').click()
        finish_short_door(page)
        assert fetched and set(fetched)=={('calendar',1)}
        page.locator('#door-lab').click()
        expect(page.locator('.case-card')).to_have_count(1)
        expect(page.locator('#lab-age')).to_have_value('17')
        page.locator('.case-card').first.click()
        expect(page.locator('#fall')).to_be_visible()
        first = cases['lab'][0]
        expect(page.locator('#story')).to_have_text(first['stories'][3])
        assert ('lab', 1) in fetched and ('lab', 24) not in fetched and ('calendar', 24) not in fetched
        page.locator('#brand-link').click()
        expect(page.locator('#calendar-lab')).to_be_visible()
        page.reload()
        expect(page.locator('#calendar-lab')).to_be_visible()
        expect(page.locator('[data-door="24"]')).to_have_attribute('aria-disabled','true')
        # Deep-linking to a future lab case before its door opens stays locked and never fetches it.
        page.goto('https://citizenlab.ch/?lang=en&age=17&dossier=23#fall')
        expect(page.locator('#calendar')).to_be_visible()
        assert ('lab', 24) not in fetched
        page.locator('#calendar-lab').click()
        expect(page.locator('.case-card')).to_have_count(1)
        page.locator('#lab-age').select_option('5')
        page.locator('.case-card').first.click()
        expect(page.locator('#story')).to_have_text(cases['lab'][0]['read_aloud'])
        page.locator('#brand-link').click()
        # Opening up to day 5 unlocks only cases 1-5 in the Democracy Lab, never future doors 6-24.
        clock['open'] = 5
        page.evaluate('refreshCalendarPolicy()')
        page.locator('#calendar-lab').click()
        expect(page.locator('.case-card')).to_have_count(5)
        page.locator('#lab-age').select_option('17')
        page.locator('.case-card').nth(4).click()
        expect(page.locator('#fall')).to_be_visible()
        assert ('lab', 5) in fetched and ('lab', 6) not in fetched and ('lab', 24) not in fetched
        page.locator('#brand-link').click()
        page.evaluate("location.hash='#tuer-24'")
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('[data-door="24"]')).to_have_attribute('aria-disabled','true')
        assert ('calendar',24) not in fetched
        # Opening all 24 doors unlocks all 24 lab cases and printable sheets.
        clock['open'] = 24
        page.evaluate('refreshCalendarPolicy()')
        page.locator('#calendar-lab').click()
        expect(page.locator('.case-card')).to_have_count(24)
        page.locator('.case-card').nth(23).click()
        expect(page.locator('#main')).to_be_visible()
        last = cases['lab'][23]
        expect(page.locator('#story')).to_have_text(last['stories'][3])
        page.evaluate('document.fonts.ready')
        page.emulate_media(media='print')
        pdf = PdfReader(BytesIO(page.pdf(prefer_css_page_size=True)))
        page.emulate_media(media='screen')
        assert len(pdf.pages) == 1, [p.extract_text()[-130:] for p in pdf.pages]
        assert ' '.join(last['door_titles'][4].split()) in ' '.join(pdf.pages[0].extract_text().split())
        page.locator('#brand-link').click()
        page.locator('#calendar-doors a[data-door="24"]').click()
        expect(page.locator('#door-story')).to_have_text(cases['calendar'][23]['quick_opening'])
        assert ('calendar',24) in fetched and ('lab',24) in fetched and not errors, (fetched,errors)


if __name__ == '__main__':
    html = Path(os.environ.get('GERECHT_HOSTED_HTML', SITE)).read_bytes()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM') or None)
        public_journey(browser, html, worker_cases('en'))
        browser.close()
    print('Public calendar, timed release, oral completion, 24-case lab, future-topic print and fetch isolation passed.')
