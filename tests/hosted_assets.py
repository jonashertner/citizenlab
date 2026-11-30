"""Serve a real static Pages build and check the artwork, fonts and classroom export."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit
import argparse
import hashlib
import os

from playwright.sync_api import expect, sync_playwright
from calendar_fixtures import worker_cases
from pupil_navigation import enter_door


ROOT = Path(__file__).resolve().parents[1]


class QuietFiles(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def resource_names(page):
    return set(page.evaluate("""() => performance.getEntriesByType('resource')
        .map(r => new URL(r.name).pathname).filter(p => p.startsWith('/assets/'))
        .map(p => p.split('/').pop().split('.')[0])"""))


def check_fonts(page):
    page.evaluate('document.fonts.ready')
    loaded = page.evaluate('Array.from(document.fonts).filter(f => f.status === "loaded").map(f => f.family)')
    assert {'DM', 'Hedvig'} <= set(loaded), loaded


def check_phone_calendar(browser, origin, case):
    with browser.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True) as context:
        page = context.new_page()
        state = {'day':0, 'error':False}
        midnight = 1796079600000
        def worker(route):
            path = urlsplit(route.request.url).path
            headers = {'Access-Control-Allow-Origin':origin}
            if path == '/api/calendar/status':
                if state['error']:
                    return route.fulfill(status=503, headers=headers)
                day = state['day']
                return route.fulfill(headers=headers, json={
                    'openDoors':day, 'today':day, 'phase':'advent' if day else 'preview', 'preview':not day,
                    'now':midnight+(day-1)*86400000+43200000, 'nextUnlockAt':midnight+day*86400000})
            if path == '/api/calendar/cases/1':
                return route.fulfill(headers=headers, json=case['calendar'][0])
            return route.abort()
        context.route('https://citizenlab-voice.jonashertner.workers.dev/**', worker)
        page.goto(origin+'/?lang=en')
        expect(page.locator('#calendar-guide')).to_have_class('preview-status')
        heading = page.locator('#doors-title')
        expect(page.get_by_role('region', name=heading.text_content(), exact=True)).to_be_visible()
        for width,height in [(390,844),(844,390)]:
            page.set_viewport_size({'width':width, 'height':height})
            expect(page.locator('#calendar-guide')).to_be_hidden()
            expect(page.locator('#calendar-questions')).to_be_hidden()
            expect(page.locator('.calendar-collection-head')).to_be_hidden()
            expect(heading).to_be_hidden()
            locked = page.locator('[data-door="1"]')
            # A locked link cannot navigate, but tapping its painted square reveals the question.
            locked.scroll_into_view_if_needed()
            square = locked.bounding_box()
            page.touchscreen.tap(square['x']+square['width']/2, square['y']+square['height']/2)
            expect(locked.locator('.door-name')).to_have_text(case['calendar'][0]['door_question'])
            expect(locked.locator('.door-caption')).to_be_visible()
            expect(locked.locator('.door-status')).to_have_count(0)
            assert not page.locator('#door-visit').is_visible()
            page.keyboard.press('Escape')
            expect(locked.locator('.door-caption')).to_be_hidden()
        state['error'] = True
        page.evaluate('refreshCalendarPolicy()')
        expect(page.locator('#calendar-guide')).to_be_visible()
        expect(page.locator('#calendar-retry')).to_be_visible()
        state.update(day=2, error=False)
        page.locator('#calendar-retry').tap()
        expect(page.locator('#calendar-guide')).to_be_visible()
        expect(page.locator('#calendar-today')).to_have_attribute('href','#tuer-2')
        page.locator('[data-door="1"]').tap()
        expect(page.locator('#door-visit-title')).to_have_text(case['calendar'][0]['door_question'])
        page.locator('#door-calendar-top').tap()
        expect(page.locator('#calendar-resume')).to_be_visible()
        page.locator('#calendar-resume').tap()
        expect(page.locator('#door-visit-title')).to_be_visible()


def exercise(browser, origin, width, height, case, scratch, screenshots):
    with browser.new_context(viewport={'width': width, 'height': height}, accept_downloads=True) as context:
        page = context.new_page()
        asset_responses = {}
        violations = []
        page.on('response', lambda r: asset_responses.update({urlsplit(r.url).path: r.status})
                if '/assets/' in r.url else None)
        page.on('console', lambda m: violations.append(m.text) if 'violates the following Content Security Policy' in m.text else None)

        def worker(route):
            path = urlsplit(route.request.url).path
            headers = {'Access-Control-Allow-Origin': origin}
            if path == '/api/calendar/status':
                return route.fulfill(json=dict(openDoors=24, today=0, now=1798243200000,
                                               nextUnlockAt=None, phase='complete', preview=False), headers=headers)
            if path in ('/api/calendar/cases/1', '/api/lab/cases/1'):
                return route.fulfill(json=case[path.split('/')[2]][0], headers=headers)
            return route.abort()

        context.route('https://citizenlab-voice.jonashertner.workers.dev/**', worker)
        response = page.goto(origin + '/?age=11&bfs=2701&lang=en')
        assert response.status == 200
        check_fonts(page)
        painting = 'advent-portrait' if width / height <= 0.8 else 'advent-village'
        expect(page.locator('#calendar-doors a')).to_have_count(24)
        page.wait_for_function("""performance.getEntriesByType('resource').filter(e =>
            e.name.includes('/assets/board-first.') || e.name.includes('/assets/board-stories.')).length === 2""")
        initial = resource_names(page)
        assert initial == {painting,'dm-sans','hedvig-letters-serif','board-first','board-stories','calendar'}, initial
        assert all(status == 200 for status in asset_responses.values()), asset_responses
        if screenshots:
            page.screenshot(path=screenshots / f'{width}-calendar.png')

        if width >= 1000:
            target = page.locator('[data-door="18"]')
            target.focus()
            expect(page.locator('#calendar-preview-title')).to_have_text(target.locator('.door-name').text_content())
            expect(target.locator('.door-caption')).to_be_hidden()
            page.keyboard.press('Escape')
            expect(page.locator('#calendar-preview')).to_be_hidden()
            expect(target).to_be_focused()
            enter_door(page,1)
            page.locator('#nav-open').click()
            page.locator('.chapter-menu a[href="#werkstatt"]').click()
            page.locator('#work-open').click()
            page.locator('#own-view').click()
            with page.expect_download() as event:
                page.locator('#export-app').click()
            export = scratch / 'rule.html'
            event.value.save_as(export)
            result = export.read_text()
            assert result.count('data:font/woff2;base64,') == 2 and 'url(assets/' not in result
            assert 'SIL OPEN FONT LICENSE' in result
            context.set_offline(True)
            app = context.new_page()
            app.goto(export.as_uri())
            check_fonts(app)
            assert app.locator('output').first.inner_text().strip()
        assert not violations, violations
    return sorted(initial), sorted(asset_responses)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--site', type=Path, default=ROOT/'build/site')
    parser.add_argument('--screenshots', type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    for asset in (args.site/'assets').iterdir():
        assert asset.name.split('.')[-2] == hashlib.sha256(asset.read_bytes()).hexdigest()[:20]
    lesson = worker_cases('en')
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietFiles, directory=str(args.site)))
    origin = f'http://127.0.0.1:{server.server_port}'
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as api, TemporaryDirectory() as tmp:
            browser = api.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM') or None)
            check_phone_calendar(browser, origin, lesson)
            for width, height in [(390, 844), (1440, 900)]:
                initial, responses = exercise(browser, origin, width, height, lesson, Path(tmp), args.screenshots)
                print(f'{width}×{height}: calendar {initial}; real 200 responses {responses}')
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


if __name__ == '__main__':
    main()
