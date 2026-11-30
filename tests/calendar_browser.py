"""Check calendar-first access and printable pages using an isolated, mocked public origin."""
import json
import os
import re
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'build/site/index.html'
WORKER = 'citizenlab-voice.jonashertner.workers.dev'
MIDNIGHT = int(datetime(2026, 11, 30, 23, tzinfo=timezone.utc).timestamp() * 1000)


def public_journey(browser, html, case):
    with browser.new_context(locale='en-GB', timezone_id='Pacific/Auckland') as context:
        page = context.new_page()
        page.clock.install(time=datetime(2035, 1, 1, tzinfo=timezone.utc))
        clock = {'open': False}
        fetched = []
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))

        def route(request):
            url = urlsplit(request.request.url)
            if url.hostname == 'citizenlab.ch' and url.path == '/':
                return request.fulfill(body=html, content_type='text/html')
            if url.hostname != WORKER:
                return request.abort()
            headers = {'Access-Control-Allow-Origin': 'https://citizenlab.ch'}
            opened = int(clock['open'])
            if url.path == '/api/calendar/status':
                state = {'openDoors': opened, 'today': opened, 'preview': not opened,
                         'phase': 'advent' if opened else 'preview', 'now': MIDNIGHT + opened - 1,
                         'nextUnlockAt': MIDNIGHT + opened * 86400000}
                return request.fulfill(json=state, headers=headers)
            fetched.append(url.path)
            if url.path == '/api/calendar/cases/1' and opened:
                return request.fulfill(json=case, headers=headers)
            return request.fulfill(json={'error': 'door_locked'}, status=423, headers=headers)

        context.route('**/*', route)
        page.goto('https://citizenlab.ch/?lang=en&age=17&bfs=2701&dossier=1#coach')
        page.locator('#welcome-start').click()
        page.locator('#welcome-start').click()
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('#calendar-doors [aria-disabled=true]')).to_have_count(24)
        expect(page.locator('#calendar-doors a')).to_have_count(0)
        expect(page.locator('[data-door="2"]')).to_have_class(re.compile('is-requested'))
        page.locator('#calendar-lab').click()
        expect(page.locator('#library-guide')).to_be_visible()
        expect(page.locator('.case-card')).to_have_count(0)
        page.keyboard.press('Escape')
        assert not fetched
        page.evaluate("location.hash='#tuer-19'")
        expect(page.locator('[data-door="19"]')).to_have_class(re.compile('is-requested'))
        page.locator('#calendar-lab').focus()
        page.evaluate("refreshCalendarPolicy()")
        expect(page.locator('[data-door="19"]')).to_have_class(re.compile('is-requested'))
        expect(page.locator('#calendar-lab')).to_be_focused()
        page.emulate_media(media='print')
        expect(page.locator('.print-sheet')).to_be_hidden()
        expect(page.locator('#calendar')).to_be_visible()
        page.emulate_media(media='screen')

        clock['open'] = True
        page.clock.fast_forward(1500)
        expect(page.locator('#calendar-doors a')).to_have_count(1)
        expect(page.locator('#calendar-doors [aria-disabled=true]')).to_have_count(23)
        page.locator('#calendar-lab').click()
        expect(page.locator('.case-card')).to_have_count(1)
        page.locator('.case-card').click()
        expect(page.locator('#story')).to_have_text(case['stories'][3])
        expect(page.locator('#worksheet-pack')).to_be_hidden()
        assert page.locator('#worksheet-pack').get_attribute('href') is None
        assert page.locator('#end-next').is_hidden()
        pdf = PdfReader(BytesIO(page.pdf(prefer_css_page_size=True)))
        assert len(pdf.pages) == 1
        assert ' '.join(case['door_titles'][4].split()) in ' '.join(pdf.pages[0].extract_text().split())
        assert fetched == ['/api/calendar/cases/1']

        page.evaluate("location.hash='#tuer-2'")
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('[data-door="2"]')).to_have_attribute('aria-disabled','true')
        assert fetched == ['/api/calendar/cases/1'] and not errors, (fetched, errors)


if __name__ == '__main__':
    html = Path(os.environ.get('GERECHT_HOSTED_HTML', SITE)).read_bytes()
    cases = json.loads((ROOT / 'cloud/calendar-cases.json').read_text(encoding='utf-8'))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM') or None)
        public_journey(browser, html, cases['en'][0])
        browser.close()
    print('Calendar preview, public clock, midnight release, lab, print and direct links verified.')
