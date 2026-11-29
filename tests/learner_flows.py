"""Browser regressions for navigation, decision ownership and the exported rule program."""
import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

from smoke import server

ROOT = Path(__file__).resolve().parents[1]
BOOK = json.loads((ROOT / 'data/labor.json').read_text())
CASES = BOOK['dossiers']
CHAPTERS = ['fall', 'regel', 'wechsel', 'coach', 'quellen', 'werkstatt', 'abschluss']


def check_policy(page, offline_export=False):
    policy = page.locator('meta[http-equiv="Content-Security-Policy"]').get_attribute('content')
    directives = {words[0]: words[1:] for part in policy.split(';') if (words := part.split())}
    assert directives['default-src'] == ["'none'"]
    for kind, selector in [('script', 'script:not([type])'), ('style', 'style')]:
        nodes = page.locator(selector).all_text_contents()
        assert len(nodes) == 1
        digest = base64.b64encode(hashlib.sha256(nodes[0].encode()).digest()).decode()
        assert directives[kind + '-src'] == [f"'sha256-{digest}'"]
        assert directives[kind + '-src-attr'] == ["'none'"]
    if offline_export:
        assert directives['connect-src'] == ["'none'"]
        assert not page.locator('iframe,form,script[src],link[rel=stylesheet],a[href]').count()
    else:
        assert all(url == "'self'" or url.startswith('https://') for url in directives['connect-src'])
        for a in page.locator('a[href][target="_blank"]').all():
            assert a.get_attribute('href').startswith('https://')
            assert {'noopener', 'noreferrer'} <= set(a.get_attribute('rel').split())


def navigation(browser, base):
    context = browser.new_context(locale='de-CH', reduced_motion='reduce', viewport={'width': 1280, 'height': 840})
    page = context.new_page()
    for index, case in enumerate(CASES):
        page.goto(f'{base}/?dossier={index}&age=13')
        page.wait_for_selector('#mode:text("Lokaler C11-Server")')
        assert page.locator('#title').text_content() == case['title']
        assert page.locator('#story').inner_text() == case['stories'][2]
        assert page.locator('#current-case').inner_text() == case['short']
    page.goto(f'{base}/?dossier=2')
    assert 'bfs=' not in page.url and 'age=' not in page.url
    for chapter in CHAPTERS:
        page.locator('#nav-open').click()
        page.locator(f'.chapter-menu a[href="#{chapter}"]').click()
        assert page.url.endswith('#' + chapter)
        assert page.evaluate("document.activeElement.matches('h1,h2')")
        top, mast = page.evaluate("() => [document.activeElement.getBoundingClientRect().top, document.querySelector('.mast').getBoundingClientRect().bottom]")
        assert top >= mast - 1, (chapter, top, mast)
        page.locator('#nav-open').click()
        assert page.locator('.chapter-menu [aria-current]').get_attribute('href') == '#' + chapter
        page.keyboard.press('Escape')
        expect(page.locator('#navigation')).not_to_be_visible()
        expect(page.locator('#nav-open')).to_be_focused()
    for width, columns in [(1440,3), (1024,3), (768,2), (560,2), (540,1), (320,1)]:
        page.set_viewport_size({'width':width, 'height':844})
        page.locator('#end-library').click()
        card_columns = page.locator('.case-card').evaluate_all('els => new Set(els.map(e => e.offsetLeft)).size')
        assert card_columns == columns, (width, card_columns)
        page.keyboard.press('Escape')
    page.locator('#argument').fill('Beide wurden wegen Sachbeschädigung verurteilt.')
    page.locator('#end-next').click()
    assert page.locator('#current-case').inner_text() == 'Protest'
    page.go_back()
    assert page.locator('#current-case').inner_text() == 'Geldstrafe'
    assert 'Sachbeschädigung' in page.locator('#argument').input_value()
    page.go_forward()
    assert page.locator('#current-case').inner_text() == 'Protest'
    assert not page.locator('#voice-top').is_visible()
    page.locator('#profile-open').click()
    page.locator('#age').select_option('16')
    page.locator('#profile-form button[type="submit"]').click()
    for tool, dialog in [('library-open','library'), ('profile-open','profile'), ('voice-top','voice')]:
        page.locator('#nav-open').click()
        page.locator(f'[data-nav-tool="{tool}"]').click()
        assert page.locator(f'#{dialog}').is_visible()
        page.keyboard.press('Escape')
    context.close()


def student_programs(browser, tmp):
    context = browser.new_context(locale='de-CH', offline=True, accept_downloads=True, reduced_motion='reduce')
    remote = []
    context.on('request', lambda req: remote.append(req.url) if req.url.startswith(('https:', 'http:')) else None)
    context.add_init_script("window.violations = []; document.addEventListener('securitypolicyviolation', e => violations.push([e.effectiveDirective, e.blockedURI, e.lineNumber]));")
    page = context.new_page()
    page.goto((ROOT / 'public/index.html').as_uri())
    check_policy(page)
    for i, case in enumerate(CASES):
        page.locator('#library-open').click()
        page.locator('.case-card').nth(i).click()
        assert all(role['body'] in page.locator('#p-role').text_content() for role in case['roles'])
        group_prompt = page.locator('#p-verdict').text_content()
        if case['format'] == 'options':
            assert not page.locator('#choice-options :checked').count()
        page.locator('#role-button').click()
        page.locator('#thought-open').click()
        assert 'Startwert' in page.locator('#thought-proposal').inner_text()
        page.keyboard.press('Escape')
        assert '____' in page.locator('#p-rule').text_content()
        if case['format'] != 'options':
            page.locator('#use-default').click()
            assert 'Mein Vorschlag lautet' in page.locator('#p-rule').text_content()
        page.locator('#work-open').click()
        # Every supported proposal yields three different, admissible test situations.
        errors = page.evaluate('''() => {
          const d = active.dossier, w = d.workshop, initial = note().value, errors = [];
          for (let x=d.slider_min; x<=d.slider_max; x+=d.step || 1) {
            note().value = x;
            buildTrials(w);
            if (new Set(exampleValues.map(v => JSON.stringify(v))).size !== 3) errors.push([x,'duplicate']);
            for (const values of exampleValues) {
              const invalid = invalidValues(w, values);
              if (invalid) errors.push([x,values,invalid]);
              for (const seed of w.seeds) {
                const answer = readRule(seed.code, workNames()).calculate(exampleInput(values));
                if (typeof answer !== 'boolean') errors.push([x,'type']);
              }
            }
          }
          note().value = initial; buildTrials(w); return errors;
        }''')
        assert not errors, (case['short'], errors)
        page.locator('#own-view').click()
        page.locator('#find-difference').click()
        status = page.locator('#find-status').inner_text()
        assert 'verschiedene Antworten' in status and any(seed['label'] in status for seed in case['workshop']['seeds']), case['short']
        values = page.locator('#own-inputs input').evaluate_all('els => els.map(e => e.valueAsNumber)')
        page.locator('#own-form').get_by_role('radio', name='Ja').check()
        page.locator('#save-test').click()
        observed = page.locator('.rule-comparison dd').all_text_contents()
        assert observed[0] == 'Ja' and observed[1] != observed[2]
        page.locator('#revise-rule').click()
        page.locator('#work-seeds button').nth(1).click()
        page.locator('#own-view').click()
        assert page.locator('.rule-comparison dd').all_text_contents() == [observed[0], observed[2], observed[1]]
        page.keyboard.press('Escape')
        page.reload()
        page.locator('#work-open').click()
        page.locator('#own-view').click()
        assert page.locator('#own-inputs input').evaluate_all('els => els.map(e => e.valueAsNumber)') == values
        assert page.locator('.rule-comparison dd').all_text_contents()[1] == observed[2]
        with page.expect_download() as download:
            page.locator('#export-app').click()
        path = tmp / download.value.suggested_filename
        download.value.save_as(path)
        app = context.new_page()
        app.goto(path.as_uri())
        check_policy(app, offline_export=True)
        app.locator('#load-test').click()
        assert app.locator('input').evaluate_all('els => els.map(e => e.valueAsNumber)') == values
        assert app.locator('#answer').inner_text() == observed[2] and app.locator('#test-result').inner_text()
        assert app.evaluate('window.violations') == [], app.evaluate('window.violations')
        assert all(word not in path.read_text() for word in ("sessionStorage", "localStorage", "api-key", "fetch("))
        app.close()
        page.keyboard.press('Escape')
        assert page.locator('#p-verdict').text_content() == group_prompt
    assert not remote, remote
    assert page.evaluate('window.violations') == [], page.evaluate('window.violations')
    context.close()


if __name__ == '__main__':
    with sync_playwright() as pw, tempfile.TemporaryDirectory(prefix='gerecht-flows-') as tmp:
        engine = os.environ.get('GERECHT_BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(executable_path=os.environ.get('GERECHT_CHROMIUM') if engine == 'chromium' else None)
        try:
            with server(ROOT / 'build/gerecht') as port:
                navigation(browser, f'http://127.0.0.1:{port}')
            student_programs(browser, Path(tmp))
        finally:
            browser.close()
    print(f'{engine}: lesson navigation, explicit choices, all rule boundaries, 12 personal tests and sealed offline exports passed.')
