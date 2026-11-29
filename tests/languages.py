"""Check deep links, classroom continuity and source languages across editions."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from smoke import server

ROOT = Path(__file__).resolve().parents[1]
BRANDS = json.loads((ROOT/'ui/brands.json').read_text())
TAGS = {'de':'de-CH', 'fr':'fr-CH', 'it':'it-CH', 'rm':'rm-CH', 'en':'en'}


def run(browser, url, native):
    ctx = browser.new_context(locale='de-CH', offline=not native, reduced_motion='reduce')
    p = ctx.new_page()
    errors = []
    p.on('pageerror', lambda e:errors.append(str(e)))
    p.goto(url+'?dossier=2&age=14&bfs=2701')
    p.locator('#argument').fill('Ma règle 3 · Mes arguments')
    original = p.locator('#argument').input_value()
    p.locator('#thought-open').click()
    p.locator('#principle').fill('A principle in my own words.')
    p.keyboard.press('Escape')
    for lang in ['fr','rm','en','it','de']:
        p.locator('#edition-language').select_option(lang)
        p.locator(f'html[lang="{TAGS[lang]}"]').wait_for(state='attached')
        if native:
            local = 'Lokaler C11-Server'
            if lang != 'de':
                local = json.loads((ROOT/f'ui/locales/interface-{lang}.json').read_text())[local]
            p.locator('#mode').filter(has_text=local).wait_for()
        assert p.locator('#edition-language').input_value() == lang
        brand = BRANDS[lang]
        assert brand in p.title() and p.locator('.brand b').text_content() == brand
        assert p.locator('.brand').get_attribute('aria-label').startswith(brand)
        assert p.locator('.print-mast b').text_content() == brand
        if lang != 'de':
            assert 'GERECHT?' not in p.locator('body').inner_text()

        assert p.locator('#argument').input_value() == original
        assert p.evaluate('pick.dossier===2 && pick.age===14 && pick.bfs===2701')
        assert p.locator('#title').text_content() == p.evaluate('corpus.dossiers[2].title')
        assert p.locator('#story').inner_text() == p.evaluate('corpus.dossiers[2].stories[2]')
        p.locator('#thought-open').click()
        assert p.locator('#principle').input_value() == 'A principle in my own words.'
        p.keyboard.press('Escape')
        legal = p.locator('#law-source a[href*="fedlex"]').first
        assert legal.get_attribute('hreflang') == ('de' if lang=='rm' else lang), (lang, legal.evaluate('a=>a.outerHTML'))
        p.locator('#nav-open').click()
        pdf = p.locator('#navigation a[href$=".pdf"]').get_attribute('href')
        assert pdf.endswith('arbeitsblaetter'+('' if lang=='de' else '-'+lang)+'-13-15.pdf')
        p.locator('.chapter-menu a[href="#quellen"]').click()
        assert p.url.endswith('#quellen')
    p.locator('#nav-open').click()
    p.locator('#menu-language').select_option('it')
    p.locator('html[lang="it-CH"]').wait_for(state='attached')
    assert p.url.endswith('#quellen') and p.locator('#argument').input_value() == original
    p.locator('#edition-language').select_option('de')
    p.locator('html[lang="de-CH"]').wait_for(state='attached')
    # An explicit link can override the stored preference without changing it.
    p.goto(url+'?lang=it&dossier=10')
    assert p.locator('#edition-language').input_value()=='it' and p.evaluate('pick.dossier')==10
    p.goto(url+'?lang=unavailable')
    assert p.locator('#edition-language').input_value()=='de'
    assert not errors, errors
    ctx.close()
    # A first visit follows the browser's language, including the uniform Romansh edition.
    for regional, expected in [('fr-CA','fr'),('rm-CH','rm'),('en-GB','en'),('nl-NL','de')]:
        with browser.new_context(locale=regional, offline=not native) as fresh:
            first = fresh.new_page()
            first.goto(url)
            assert first.locator('#edition-language').input_value() == expected, regional
            first.reload()
            assert first.locator('#edition-language').input_value() == expected, regional



if __name__=='__main__':
    with sync_playwright() as pw:
        engine = os.environ.get('GERECHT_BROWSER','chromium')
        browser = getattr(pw,engine).launch(executable_path=os.environ.get('GERECHT_CHROMIUM') if engine=='chromium' else None)
        try:
            with server(ROOT/'build/gerecht') as port:
                run(browser,f'http://127.0.0.1:{port}/',True)
            run(browser,(ROOT/'public/index.html').as_uri(),False)
        finally:
            browser.close()
    print(f'{engine}: five languages on the native server and standalone file; dossier, notes, sources, menus and worksheets passed.')
