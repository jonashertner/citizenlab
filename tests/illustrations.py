"""Open the illustrated story in both editions, including failed high-resolution loads."""
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from calendar_fixtures import worker_cases
from pupil_navigation import choose_case, start_lesson

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://citizenlab.ch'


def assert_square(page):
    bounds = page.locator('#illustration-square').bounding_box()
    assert bounds and abs(bounds['width'] - bounds['height']) <= 1
    assert bounds['width'] <= 850
    assert bounds['x'] >= 0 and bounds['y'] >= 0
    width, height = page.evaluate('[innerWidth, innerHeight]')
    assert bounds['x'] + bounds['width'] <= width and bounds['y'] + bounds['height'] <= height
    if width >= 1100 and height >= 850:
        assert bounds['width'] >= 640


def check_visualisation(browser, url, lang, viewport, hosted):
    with browser.new_context(locale=lang, viewport=viewport, offline=not hosted, reduced_motion='reduce') as context:
        page = context.new_page()
        # All 24 doors are open on this date, independently of the test runner’s clock.
        page.clock.set_fixed_time(datetime(2026,12,25,12,tzinfo=timezone.utc))
        events = []
        picture_path = ROOT/'public/illustrations/pausenplatz.webp'
        page.on('request', lambda request: events.append(request.url) if '/illustrations/' in request.url else None)
        if hosted:
            cases=worker_cases(lang)
            def calendar_fixture(route):
                path=urlsplit(route.request.url).path
                if path.endswith('/status'):
                    payload={'openDoors':24,'today':0,'phase':'complete','preview':False,'now':1798200000000,'nextUnlockAt':None}
                else:
                    payload=cases[path.split('/')[2]][int(path.rsplit('/',1)[1])-1]
                route.fulfill(json=payload,headers={'Access-Control-Allow-Origin':ORIGIN})
            page.route('https://citizenlab-voice.jonashertner.workers.dev/api/**',calendar_fixture)
            def fixture(route):
                if route.request.resource_type == 'document':
                    route.fulfill(path=str(ROOT/'build/site/index.html'),content_type='text/html')
                elif urlsplit(route.request.url).path.startswith('/assets/'):
                    name = Path(urlsplit(route.request.url).path).name
                    route.fulfill(path=str(ROOT/'build/site/assets'/name))
                elif route.request.url == ORIGIN+'/illustrations/pausenplatz.webp':
                    route.fulfill(path=str(picture_path),content_type='image/webp',headers={'Cache-Control':'no-store'})
                else:
                    route.abort()
            page.route(ORIGIN+'/**',fixture)
        page.goto(url+'?lang='+lang+'&age=11')
        start_lesson(page,11)
        descriptions=json.loads((ROOT/'data/advent-illustrations.json').read_text())
        expected=descriptions['pausenplatz'][lang]
        expect(page.locator('#caption')).to_have_text(descriptions['pausenplatz']['caption'][lang])
        expect(page.locator('#scene')).to_have_attribute('aria-label',expected)
        opener=page.locator('#illustration-open')
        labels = {
            'de': ('Illustration vergrössern','Illustration schliessen'),
            'fr': ('Agrandir l’illustration','Fermer l’illustration'),
            'it': ('Ingrandisci l’illustrazione','Chiudi l’illustrazione'),
            'rm': ('Engrondir l’illustraziun','Serrar l’illustraziun'),
            'en': ('Enlarge illustration','Close illustration'),
        }
        assert opener.get_attribute('aria-label') == opener.get_attribute('title') == labels[lang][0]
        assert not events
        for village in page.locator('.calendar-village').all():
            expect(village).to_have_attribute('aria-label', descriptions['village'][lang])
        opener.focus()
        opener.press('Enter')
        dialog=page.get_by_role('dialog')
        expect(dialog).to_be_visible()
        expect(page.locator('#illustration-heading')).to_have_text(page.locator('#title').inner_text())
        expect(page.locator('#illustration-square')).to_have_attribute('aria-label',expected)
        expect(dialog.get_by_role('button',name=labels[lang][1])).to_be_focused()
        assert_square(page)
        if hosted:
            full=page.locator('#illustration-square img')
            expect(full).to_be_visible()
            sizes=full.evaluate('e => [e.naturalWidth,e.naturalHeight]')
            assert sizes[0] == sizes[1] and sizes[0] >= 640
        else:
            expect(page.locator('#illustration-square img')).to_have_count(0)
        page.keyboard.press('Escape')
        expect(dialog).to_be_hidden()
        expect(opener).to_be_focused()
        # A different picture avoids a successful in-memory decode in prior opens.
        choose_case(page,1)
        opener.click()
        if hosted:
            expect(page.locator('#illustration-square img')).to_have_count(0)
            assert events[-1].endswith('/illustrations/stimmrecht16.webp')
        square=page.locator('#illustration-square')
        fallback = square.evaluate('e => getComputedStyle(e).backgroundImage')
        if hosted:
            assert ORIGIN + '/assets/advent-first.' in fallback, fallback[:120]
            assert square.evaluate('''async element => {
                const image = new Image();
                image.src = getComputedStyle(element).backgroundImage.slice(5, -2);
                await image.decode();
                return image.naturalWidth > 100 && image.naturalHeight > 100;
            }''')
        else:
            assert 'data:image/webp;' in fallback, fallback[:120]
        square.click()
        expect(dialog).to_be_visible()
        page.mouse.click(2,2)
        expect(dialog).to_be_hidden()
        expect(opener).to_be_focused()
        if not hosted:
            assert not events
        opener.click()
        dialog.get_by_role('button').click()
        expect(opener).to_be_focused()


def check_short_landscape(browser):
    # A longer adult title must leave the entire square visible on a landscape phone.
    with browser.new_context(viewport={'width':740,'height':360}, offline=True) as context:
        page=context.new_page()
        page.clock.set_fixed_time(datetime(2026,12,25,12,tzinfo=timezone.utc))
        page.goto((ROOT/'public/index.html').as_uri()+'?lang=de&age=19')
        start_lesson(page,19,door=21)
        page.locator('#illustration-open').click()
        assert_square(page)
        box=page.locator('#illustration-heading').bounding_box()
        assert box and box['y'] >= 0 and box['y']+box['height'] <= 360
        assert page.locator('#illustration-viewer').evaluate('d => d.scrollHeight <= d.clientHeight + 1')


if __name__ == '__main__':
    engine=os.environ.get('GERECHT_BROWSER','chromium')
    with sync_playwright() as pw:
        browser=getattr(pw,engine).launch(executable_path=os.environ.get('GERECHT_CHROMIUM') if engine=='chromium' else None)
        try:
            for i,lang in enumerate(('de','fr','it','rm','en')):
                viewport={'width':(320,375,768,1280,1440)[i],'height':(720,820,1024,900,940)[i]}
                for hosted in (False,True):
                    check_visualisation(browser,ORIGIN+'/' if hosted else (ROOT/'public/index.html').as_uri(),lang,viewport,hosted)
            check_short_landscape(browser)
        finally:
            browser.close()
    print(f'{engine}: descriptive illustration zoom, keyboard and backdrop dismissal, hosted and offline fallback passed in five languages.')
