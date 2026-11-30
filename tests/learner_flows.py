"""Browser regressions for navigation, decision ownership and the exported rule program."""
import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

from smoke import server
from pupil_navigation import classroom_page, enter_door, start_lesson, choose_case, open_stage, open_tool

ROOT = Path(__file__).resolve().parents[1]
BOOK = json.loads((ROOT / 'data/labor.json').read_text())
CASES = BOOK['dossiers']
STEPS = ['fall', 'regel', 'wechsel', 'coach', 'quellen', 'abschluss']
CHAPTERS = [*STEPS[:-1], 'werkstatt', STEPS[-1]]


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
        assert not page.locator('iframe,form,script[src],link[rel=stylesheet]').count()
        reference = page.locator('a[href]')
        assert reference.count() == 1 and reference.get_attribute('href').startswith('https://')
        assert {'noopener', 'noreferrer'} <= set(reference.get_attribute('rel').split())
    else:
        assert all(url == "'self'" or url.startswith('https://') for url in directives['connect-src'])
        for a in page.locator('a[href][target="_blank"]').all():
            assert a.get_attribute('href').startswith('https://')
            assert {'noopener', 'noreferrer'} <= set(a.get_attribute('rel').split())


def current_stage(page, name):
    panels = page.locator('[data-stage]:visible')
    expect(panels).to_have_count(1)
    expect(panels).to_have_attribute('id', name)


def navigation(browser, base):
    context = browser.new_context(locale='de-CH', reduced_motion='reduce', viewport={'width': 1280, 'height': 840})
    page = classroom_page(context)
    for index, case in enumerate(CASES):
        page.goto(f'{base}/?dossier={index}&age=13#fall')
        if index == 0:
            start_lesson(page,13)
        else:
            enter_door(page, index + 1)
        current_stage(page, 'fall')
        page.wait_for_selector('#mode:text("Lokaler C11-Server")')
        assert page.locator('#title').text_content() == page.evaluate(f'corpus.dossiers[{index}].door_titles[3]')
        assert page.locator('#story').inner_text() == case['stories'][2]
        assert page.locator('#current-case').inner_text() == case['short']
    page.goto(f'{base}/?dossier=2#fall')
    enter_door(page, 3)
    assert 'bfs=' not in page.url and 'age=' not in page.url
    for width in (320, 1440):
        page.set_viewport_size({'width': width, 'height': 844})
        page.goto(f'{base}/?dossier=2#fall')
        enter_door(page, 3)
        expect(page.locator('#journey-back')).not_to_be_visible()
        for number, chapter in enumerate(STEPS, start=1):
            current_stage(page, chapter)
            expect(page.locator('#journey-count')).to_be_visible()
            assert page.locator('#journey-progress').evaluate('el => el.value') == number
            assert not page.evaluate('document.documentElement.scrollWidth > innerWidth'), (width, chapter)
            if chapter == 'quellen':
                page.locator('#journey-extra').click()
                current_stage(page, 'werkstatt')
                assert not page.locator('#journey-progress').is_visible()
                page.locator('#journey-back').click()
                current_stage(page, 'quellen')
            if chapter != 'abschluss':
                expect(page.locator('#journey-next')).to_be_enabled()
                page.locator('#journey-next').click()
                assert page.evaluate("document.activeElement.matches('h1,h2')"), (width, number)
        expect(page.locator('#journey-next')).not_to_be_visible()
        expect(page.locator('#finish-recap')).not_to_be_visible()
        page.go_back()
        current_stage(page, 'quellen')
        page.go_forward()
        current_stage(page, 'abschluss')
    for chapter in CHAPTERS:
        open_stage(page, chapter)
        assert page.url.endswith('#' + chapter)
        assert page.evaluate("document.activeElement.matches('h1,h2')")
        top, mast = page.evaluate("() => [document.activeElement.getBoundingClientRect().top, document.querySelector('.mast').getBoundingClientRect().bottom]")
        assert top >= mast - 1, (chapter, top, mast)
        page.locator('#nav-open').click()
        assert page.locator('.chapter-menu [aria-current]').get_attribute('href') == '#' + chapter
        page.keyboard.press('Escape')
        expect(page.locator('#navigation')).not_to_be_visible()
        expect(page.locator('#nav-open')).to_be_focused()
    expect(page.locator('#end-library')).to_be_visible()
    for width, columns in [(1440,3), (1024,3), (768,2), (560,2), (540,1), (320,1)]:
        page.set_viewport_size({'width':width, 'height':844})
        page.locator('#end-library').click()
        card_columns = page.locator('.case-card').evaluate_all('els => new Set(els.map(e => e.offsetLeft)).size')
        assert card_columns == columns, (width, card_columns)
        page.keyboard.press('Escape')
    open_stage(page, 'coach')
    skip = page.locator('.skip')
    skip.focus()
    skip.press('Enter')
    expect(page.locator('#coach h2:visible')).to_be_focused()
    page.locator('#argument').fill('Beide wurden wegen Sachbeschädigung verurteilt.')
    page.reload()
    enter_door(page, 3)
    current_stage(page, 'coach')
    assert 'Sachbeschädigung' in page.locator('#argument').input_value()
    open_stage(page, 'abschluss')
    expect(page.locator('#finish-reason')).to_have_text('Beide wurden wegen Sachbeschädigung verurteilt.')
    expect(page.locator('#finish-choice-row')).not_to_be_visible()
    page.locator('#finish-edit-reason').click()
    current_stage(page, 'coach')
    expect(page.locator('#argument')).to_have_value('Beide wurden wegen Sachbeschädigung verurteilt.')
    open_stage(page, 'abschluss')
    expect(page.locator('#end-next')).to_be_hidden()
    page.locator('#end-library').click()
    page.locator('.case-card').nth(3).click()
    current_stage(page, 'fall')
    assert page.locator('#current-case').text_content() == 'Protest'
    page.go_back()
    current_stage(page, 'abschluss')
    assert page.locator('#current-case').text_content() == 'Geldstrafe'
    assert 'Sachbeschädigung' in page.locator('#argument').input_value()
    page.go_forward()
    current_stage(page, 'fall')
    assert page.locator('#current-case').text_content() == 'Protest'
    open_stage(page, 'quellen')
    open_tool(page, 'profile-open')
    page.locator('#age-note > summary').click()
    expect(page.locator('#age-note')).to_have_attribute('open', '')
    page.locator('#age').select_option('16')
    page.locator('#profile-form button[type="submit"]').click()
    current_stage(page, 'quellen')
    for tool, dialog in [('library-open','library'), ('profile-open','profile'), ('voice-top','voice')]:
        open_tool(page, tool)
        expect(page.locator(f'#{dialog}')).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.locator('#nav-open')).to_be_focused()
    choose_case(page, 2)
    current_stage(page, 'abschluss')
    page.goto(f'{base}/?dossier=2#fall')
    enter_door(page, 3)
    current_stage(page, 'fall')
    open_stage(page, 'werkstatt')
    page.locator('#journey-next').click()
    current_stage(page, 'abschluss')
    # A teacher may share the actual activity, including a question inside a disclosure.
    page.goto(f'{base}/?dossier=10&age=10#own-question')
    enter_door(page, 11)
    current_stage(page, 'quellen')
    expect(page.locator('#inquiry')).to_have_attribute('open', '')
    expect(page.locator('#own-question')).to_be_focused()
    context.close()


def student_programs(browser, tmp):
    context = browser.new_context(locale='de-CH', offline=True, accept_downloads=True, reduced_motion='reduce')
    remote = []
    context.on('request', lambda req: remote.append(req.url) if req.url.startswith(('https:', 'http:')) else None)
    context.add_init_script("window.violations = []; document.addEventListener('securitypolicyviolation', e => violations.push([e.effectiveDirective, e.blockedURI, e.lineNumber]));")
    page = classroom_page(context)
    page.goto((ROOT / 'public/index.html').as_uri())
    start_lesson(page,11)
    check_policy(page)
    program_errors = page.evaluate("""() => {
      const names = new Map([["lohn", 20000], ["betrag", 1000]]);
      const cases = [
        ["const netto = lohn - betrag; const teil = netto / 10; return teil > 100;", [1750, 175], true],
        ["const tief = Math.min(lohn, betrag); const hoch = Math.max(0, lohn - betrag); return tief < hoch;", [250, 1750], true],
        ["const rest = lohn > 1000 && betrag > 0 ? 2 : 1; return rest === 2;", [2], true],
        ["const z = lohn > 100 ? (betrag > 100 ? 1 : 2) : 3; return z === 1;", [1], true],
        ["lohn - betrag >= 1700", [], true],
      ];
      const failures = [];
      for (const [source, expectedSteps, answer] of cases) {
        const result = readRule(source, names).run({lohn:2000, betrag:250});
        if (JSON.stringify(result.values) !== JSON.stringify(expectedSteps) || result.answer !== answer)
          failures.push(source);
      }
      const invalid = [
        "const lohn = 1; return lohn > 0;", "const class = 1; return class > 0;",
        "const Math = 2; return Math === 2;", "const netto = brutto; return netto > 0;",
        "const z = 1; const z = 2; return z > 0;", "const z = 1; z > 0;",
        "const z = 1 < 2; return z > 0;", "const z = lohn > 0 ? 1 : false; return z === 1;",
        "const z = 1 ? 2 : 3; return z === 2;", "lohn / 0 > 1", "lohn / betrag > 1",
        "lohn / -2 > 1", "Math.round(lohn) > 2", "Math.min(1, 2, 3) === 1",
        "const a = 1; const b = 2; const c = 3; const d = 4; const e = 5; return e > 0;",
        "9999999999999999 > 0", "const z = 1; return z > 0;" + " ".repeat(600),
      ];
      for (const source of invalid) {
        try { readRule(source, names); failures.push(source); } catch {}
      }
      return failures;
    }""")
    assert not program_errors, program_errors
    for i, case in enumerate(CASES):
        choose_case(page, i)
        assert all(role['body'] in page.locator('#p-role').text_content() for role in case['roles'])
        group_prompt = page.locator('#p-verdict').text_content()
        if case['format'] == 'options':
            assert not page.locator('#choice-options :checked').count()
        open_stage(page, 'wechsel')
        page.locator('#role-button').click()
        page.locator('#thought-open').click()
        expect(page.locator('#thought-a')).to_be_visible()
        expect(page.locator('#thought-b')).to_be_visible()
        assert not page.locator('#thought :is(input,textarea,form,select)').count()
        page.locator('#thought [data-close]').click()
        expect(page.locator('#thought')).not_to_be_visible()
        open_stage(page, 'regel')
        assert '____' in page.locator('#p-rule').text_content()
        if case['format'] != 'options':
            page.locator('#use-default').click()
            assert 'Mein Vorschlag lautet' in page.locator('#p-rule').text_content()
        open_stage(page, 'werkstatt')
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
                const fields = exampleInput(values);
                const result = readRule(seed.code, workNames()).run(fields);
                if (typeof result.answer !== 'boolean' || !result.values.every(Number.isFinite)) errors.push([x,'type']);
                if (seed.previous_code && result.answer !== readRule(seed.previous_code, workNames()).calculate(fields))
                  errors.push([x, 'changed example policy', seed.label, values]);
              }
            }
          }
          note().value = initial; buildTrials(w); return errors;
        }''')
        assert not errors, (case['short'], errors)
        assert page.locator('#work-steps dd').count() >= 1
        if case['workshop']['seeds'][0].get('previous_code'):
            page.locator('#code-editor > summary').click()
            page.locator('#work-code').fill(case['workshop']['seeds'][0]['previous_code'])
            expect(page.locator('#export-app')).to_have_text('Beispiel-App herunterladen')
            assert case['workshop']['seeds'][1]['label'] in page.locator('#comparison-guide').text_content()
            page.locator('#work-seeds button').nth(0).click()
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
        expect(page.locator('#work-code')).to_be_focused()
        page.locator('#work-seeds button').nth(1).click()
        page.locator('#own-view').click()
        assert page.locator('.rule-comparison dd').all_text_contents() == [observed[0], observed[2], observed[1]]
        page.keyboard.press('Escape')
        page.reload()
        enter_door(page, i + 1)
        open_stage(page, 'werkstatt')
        page.locator('#work-open').click()
        page.locator('#own-view').click()
        assert page.locator('#own-inputs input').evaluate_all('els => els.map(e => e.valueAsNumber)') == values
        assert page.locator('.rule-comparison dd').all_text_contents()[1] == observed[2]
        expect(page.locator('#export-app')).to_have_text('Beispiel-App herunterladen')
        with page.expect_download() as download:
            page.locator('#export-app').click()
        path = tmp / download.value.suggested_filename
        download.value.save_as(path)
        app = context.new_page()
        app.goto(path.as_uri())
        check_policy(app, offline_export=True)
        assert app.locator('a[href]').get_attribute('href') == case['sources'][case['law_refs'][0]]['url']
        assert case['workshop']['seeds'][1]['label'] in app.locator('small').text_content()
        app.locator('#load-test').click()
        assert app.locator('input').evaluate_all('els => els.map(e => e.valueAsNumber)') == values
        assert app.locator('#answer').inner_text() == observed[2] and app.locator('#test-result').inner_text()
        app.locator('#compare-examples > summary').click()
        app.locator('#hold-example').click()
        rows = app.locator('#comparison-table tbody tr')
        pinned = [row.locator('td').nth(0).inner_text() for row in rows.all()]
        current = [row.locator('td').nth(1).inner_text() for row in rows.all()]
        assert pinned == current and pinned[-1] == observed[2]
        app.locator('input').first.fill('')
        assert app.locator('#hold-example').is_disabled()
        assert all(row.locator('td').nth(1).inner_text() == '' for row in rows.all())
        assert [row.locator('td').nth(0).inner_text() for row in rows.all()] == pinned
        app.locator('#load-test').click()
        app.locator('#clear-example').click()
        assert not app.locator('#comparison-table').is_visible()
        assert app.evaluate('window.violations') == [], app.evaluate('window.violations')
        assert all(word not in path.read_text() for word in ("sessionStorage", "localStorage", "api-key", "fetch("))
        app.close()
        page.keyboard.press('Escape')
        assert page.locator('#p-verdict').text_content() == group_prompt
    # A changed upstream calculation also changes what its downstream value means.
    choose_case(page, 8)
    open_stage(page, 'werkstatt')
    page.locator('#work-open').click()
    page.locator('#work-seeds button').first.click()
    page.locator('#code-editor > summary').click()
    editor = page.locator('#work-code')
    original_source = editor.input_value()
    original = page.locator('#work-steps dt').all_text_contents()
    editor.fill(original_source.replace('zufluss - turbine', '(zufluss  -  turbine)'))
    assert page.locator('#work-steps dt').all_text_contents() == original
    editor.fill(original_source.replace('zufluss - turbine', 'zufluss - turbine - 1'))
    changed = page.locator('#work-steps dt').all_text_contents()
    assert len(changed) == 2 and all(label.startswith(name + ' = ') for label, name in zip(changed, ['rest', 'reserve']))
    assert all(label not in page.locator('#work-variables').text_content() for label in original)
    with page.expect_download() as download:
        page.locator('#export-app').click()
    path = tmp / 'edited-river.html'
    download.value.save_as(path)
    app = context.new_page()
    app.goto(path.as_uri())
    assert app.locator('#calculations dt').all_text_contents() == changed
    app.locator('#compare-examples > summary').click()
    app.locator('#hold-example').click()
    assert all(label in app.locator('#comparison-table tbody th').all_text_contents() for label in changed)
    app.close()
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
    print(f'{engine}: lesson navigation, explicit choices, all rule boundaries, {len(CASES)} personal tests and sealed offline exports passed.')
