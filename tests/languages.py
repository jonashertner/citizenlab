"""Check deep links, classroom continuity and source languages across editions."""
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright
from smoke import server
from pupil_navigation import classroom_page, enter_door, start_lesson, open_stage, switch_language

ROOT = Path(__file__).resolve().parents[1]
BRANDS = json.loads((ROOT/'ui/brands.json').read_text())
TAGS = {'de':'de-CH', 'fr':'fr-CH', 'it':'it-CH', 'rm':'rm-CH', 'en':'en'}


def monetary_penalty(browser, url, native):
    """Keep the worked example at the choice and the pupil’s own decision in the summary."""
    same_amount = {'de': 'denselben Betrag', 'fr': 'même somme', 'it': 'stessa somma',
                   'rm': 'medema summa', 'en': 'same number of francs'}
    for lang, locale in TAGS.items():
        with browser.new_context(locale=locale, offline=not native, reduced_motion='reduce') as fresh:
            page = classroom_page(fresh)
            page.goto(url + f'?lang={lang}&dossier=2&age=8#regel')
            start_lesson(page,8,door=3)
            question = page.locator('#slider-label').inner_text()
            assert question.endswith('?') and '100' not in question, (lang, question)
            if lang == 'en':
                assert question == 'What share of each person’s monthly pay should go towards the criminal penalty?'
            guide = page.locator('#rule-guide').inner_text()
            assert same_amount[lang] in guide, (lang, guide)
            assert len(re.findall(r'(?<!\d)5(?!\d)', guide)) >= 2 and '100' in guide, (lang, guide)
            slider = page.locator('#slider')
            slider.focus()
            slider.press('Home')
            for _ in range(5):
                slider.press('ArrowRight')
            assert slider.input_value() == '5'
            model = page.locator('#model-result').inner_text()
            assert '100' in model and '400' in model, (lang, model)
            open_stage(page, 'abschluss')
            assert page.locator('#finish-choice-label').inner_text() == question
            assert re.sub(r'\s+', '', page.locator('#finish-choice').inner_text()).endswith('5%')
            summary = page.locator('#abschluss').inner_text()
            assert guide not in summary and same_amount[lang] not in summary


def run(browser, url, native):
    ctx = browser.new_context(locale='de-CH', offline=not native, reduced_motion='reduce')
    p = classroom_page(ctx)
    errors = []
    p.on('pageerror', lambda e:errors.append(str(e)))
    p.goto(url+'?dossier=2&age=14&bfs=2701')
    start_lesson(p,14,door=3)
    open_stage(p, 'coach')
    p.locator('#argument').fill('Ma règle 3 · Mes arguments')
    original = p.locator('#argument').input_value()
    open_stage(p, 'wechsel')
    p.locator('#thought-open').click()
    assert p.locator('#thought input, #thought textarea, #thought form').count() == 0
    p.keyboard.press('Escape')
    # An earlier release saved written comparisons in this tab. Personal work survives the change.
    p.evaluate("""() => {
        const saved = JSON.parse(sessionStorage.getItem(SESSION));
        saved.notes[2].thought = {principle:'Archived comparison',counter:'Old objection',
          reason:'Old reason',choice:'revise',revealed:true,complete:true};
        sessionStorage.setItem(SESSION, JSON.stringify(saved));
    }""")
    p.reload()
    enter_door(p, 3)
    open_stage(p, 'quellen')
    for lang in ['fr','rm','en','it','de']:
        switch_language(p, lang)
        p.locator(f'html[lang="{TAGS[lang]}"]').wait_for(state='attached')
        assert p.url.endswith('#quellen')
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

        open_stage(p, 'coach')
        assert p.locator('#argument').input_value() == original
        assert p.evaluate('pick.dossier===2 && pick.age===14 && pick.bfs===2701')
        open_stage(p, 'fall')
        assert p.locator('#title').text_content() == p.evaluate('corpus.dossiers[2].door_titles[3]')
        assert p.locator('#story').inner_text() == p.evaluate('corpus.dossiers[2].stories[2]')
        open_stage(p, 'wechsel')
        p.locator('#thought-open').click()
        assert p.locator('#thought-question').inner_text() == p.evaluate('corpus.dossiers[2].thought.question')
        assert p.locator('#thought-b').is_visible() and p.locator('#thought form').count() == 0
        assert 'Archived comparison' not in p.locator('#thought').inner_text()
        assert 'Archived comparison' not in p.locator('.print-sheet').text_content()
        assert p.evaluate('note().thought.principle') == 'Archived comparison'
        p.keyboard.press('Escape')
        open_stage(p, 'quellen')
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
    enter_door(p, 3)
    assert p.url.endswith('#quellen') and p.locator('#argument').input_value() == original
    switch_language(p, 'de')
    p.locator('html[lang="de-CH"]').wait_for(state='attached')
    # An explicit link can override the stored preference without changing it.
    p.goto(url+'?lang=it&dossier=10')
    enter_door(p, 11)
    assert p.locator('#edition-language').input_value()=='it' and p.evaluate('pick.dossier')==10
    p.goto(url+'?lang=unavailable')
    assert p.locator('#edition-language').input_value()=='de'
    assert not errors, errors
    ctx.close()
    monetary_penalty(browser, url, native)
    # A first visit follows the browser's language, including the uniform Romansh edition.
    for regional, expected in [('fr-CA','fr'),('rm-CH','rm'),('en-GB','en'),('nl-NL','de')]:
        with browser.new_context(locale=regional, offline=not native) as fresh:
            first = classroom_page(fresh)
            first.goto(url)
            assert first.locator('#edition-language').input_value() == expected, regional
            assert first.locator('#calendar').is_visible() and first.locator('#lab-age').is_hidden()
            first.reload()
            assert first.locator('#calendar').is_visible() and first.locator('#lab-age').is_hidden()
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
