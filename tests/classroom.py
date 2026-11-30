"""Optional Playwright checks for the standalone classroom, exports, and print."""
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import sync_playwright
from pypdf import PdfReader
from pupil_navigation import classroom_page, enter_door, start_lesson, choose_case, open_stage

ROOT = Path(__file__).resolve().parents[1]


def run(browser, tmp):
    context = browser.new_context(locale='de-CH', offline=True, reduced_motion='reduce', accept_downloads=True)
    page = classroom_page(context)
    errors, remote = [], []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('request', lambda req: remote.append(req.url) if req.url.startswith('http') else None)
    page.goto((ROOT/'public/index.html').as_uri())
    start_lesson(page,11)
    page.evaluate('document.fonts.ready')
    book = json.loads((ROOT/'data/labor.json').read_text())
    cases = book['dossiers']
    catalogs = [c['url'] for c in book['collections'].values()]
    assert page.locator('#collection-list a').evaluate_all('(links) => links.map(a => a.href)') == catalogs
    for index, case in enumerate(cases):
        choose_case(page, index)
        open_stage(page, 'quellen')
        assert page.locator('#law-card').is_visible() and not page.locator('#public-card').is_visible()
        page.locator('#more-evidence > summary').click()
        assert page.locator('#public-card').is_visible() and page.locator('#politics-card').is_visible()
        page.locator('#more-evidence > summary').click()
        original = case['sources'][case['law_refs'][0]]['url']
        assert page.locator('#law-source a').first.get_attribute('href') == original
        primary_urls = [s['url'] for s in case['sources'] if 'kind' not in s]
        assert page.locator('#source-list a').evaluate_all('(links) => links.map(a => a.href)') == primary_urls
        page.locator('#further summary').click()
        for row, task in zip(page.locator('#research-list > li').all(), case['research']):
            portal = book['portals'][task['portal']]
            assert row.locator('h4 a').get_attribute('href') == task.get('url', portal['url'])
            assert row.locator('p').inner_text() == task['first_step']
            assert row.locator('.research-credit a').last.get_attribute('href') == book['collections'][portal['catalog']]['url']
        assert page.locator('#research-list > li').count() == len(case['research']) == 2
        page.locator('#further summary').click()
        own_question = ('Woran können wir erkennen, für wen die Regel im Alltag besonders wichtig ist? ' * 2)[:120]
        assert not page.locator('#own-question').is_visible()
        page.locator('#inquiry > summary').click()
        page.locator('#own-question').fill(own_question)
        page.locator('#inquiry > summary').click()
        open_stage(page, 'wechsel')
        assert not page.locator('#role-text').is_visible()
        page.locator('#role-button').click()
        role_name = page.locator('#role-name').inner_text()
        role = next(role for role in case['roles'] if role['name'] == role_name)
        assert page.locator('#role-body').inner_text() == role['body'] + ' ' + role['question']
        open_stage(page, 'coach')
        argument = ('Unsere Regel berücksichtigt auch die Menschen im Quartier. ' * 8)[:360]
        for invalid in ('', ' ?! '):
            page.locator('#argument').fill(invalid)
            page.locator('#argument-form button[type=submit]').click()
            assert not page.locator('#reply').is_visible()
            assert page.locator('#argument').evaluate("e => e === document.activeElement && e.validationMessage.includes('Grund')")
        page.locator('#argument').fill(argument)
        page.locator('#argument-form button[type=submit]').click()
        group_prompt = page.locator('#p-verdict').text_content()
        open_stage(page, 'wechsel')
        page.locator('#thought-open').click()
        assert page.locator('#variation').is_hidden()
        page.locator('#reveal').click()
        assert page.locator('#variation').is_hidden()
        page.locator('#principle').fill('?')
        page.locator('#reveal').click()
        assert not page.locator('#variation').is_visible()
        page.locator('#principle').fill(('Unsere Regel soll für alle Beteiligten gelten. ' * 4)[:150])
        page.locator('#reveal').click()
        assert page.locator('#thought-b').inner_text() == case['thought']['b']
        page.locator('#counter').fill(('Ein berechtigter Einwand betrifft Menschen, die weniger Möglichkeiten haben. ' * 3)[:150])
        page.get_by_role('radio', name='Mir fehlt eine Tatsache').check()
        reason = ('Ich möchte zuerst wissen, wie die Betroffenen die Lage beschreiben. ' * 3)[:150]
        page.locator('#reason').fill('?')
        page.locator('#thought-form button[type=submit]').click()
        assert page.locator('#reason').evaluate("e => e === document.activeElement && !!e.validationMessage")
        page.locator('#reason').fill(reason)
        page.locator('#thought-form button[type=submit]').click()
        assert page.locator('#p-verdict').text_content() == group_prompt
        assert 'Mir fehlt eine Tatsache' in page.locator('#thought-note').inner_text()
        pdf = tmp/f'reflection-{index}.pdf'
        page.pdf(path=pdf, print_background=True, prefer_css_page_size=True)
        pages = PdfReader(pdf).pages
        assert len(pages) == 1, (case['slug'], 'A4 pages',len(pages))
        output = pages[0].extract_text()
        assert 'Ein berechtigter Einwand' in output and page.locator('.print-foot').text_content().strip() in output
        assert 'Woran können wir erkennen' in output and page.locator('#p-question').text_content().endswith(own_question)
        uris = {a.get_object().get('/A', {}).get('/URI') for a in pages[0].get('/Annots', [])}
        task = case['research'][0]
        assert {original, task.get('url', book['portals'][task['portal']]['url'])} <= uris
        open_stage(page, 'werkstatt')
        page.locator('#work-open').click()
        page.locator('#ai-sources summary').click()
        assert page.locator('#ai-research-list h4 a').count() == 2
        assert page.locator('#ai-research-list .research-credit a').first.get_attribute('href') == book['collections']['ai']['url']
        page.locator('#ai-sources summary').click()
        editor = page.locator('#work-code')
        assert not editor.is_visible()
        assert all(button.is_visible() for button in page.locator('#work-seeds button').all())
        assert page.locator('#work-context').is_visible() and page.locator('#work-proposal').is_visible()
        assert page.locator('#work-inputs input').first.is_visible() and page.locator('#start-trials').is_visible()
        page.locator('#code-editor > summary').click()
        help_toggle = page.locator('.work-help > summary')
        help_toggle.focus()
        help_toggle.press('Enter')
        assert page.locator('#work-variables').is_visible()
        help_toggle.press('Enter')
        assert not page.locator('#work-variables').is_visible()
        assert editor.input_value() == case['workshop']['seeds'][0]['code']
        assert page.locator('#work-steps dd').count() >= 1
        editor.fill('8 <= 100 / 0')
        assert 'grösser als null' in page.locator('#work-error').inner_text()
        editor.fill('8 <= 100 / 10')
        assert page.locator('#work-answer').inner_text() == 'Ja'
        editor.fill('8 * 10 <= 100')
        assert page.locator('#work-answer').inner_text() == 'Ja'
        editor.fill('unbekannt > 3')
        assert page.locator('#export-app').is_disabled() and 'Unbekannter Name' in page.locator('#work-error').inner_text()
        editor.fill('1 + 2')
        assert page.locator('#test-view').is_disabled()
        page.locator('#work-seeds button').nth(1).click()
        assert page.locator('#export-app').is_enabled()
        modified = editor.input_value().rstrip().removesuffix(';') + ' && (2 * 3 === 6);'
        editor.fill(modified)
        assert page.locator('#work-error').text_content() == ''
        assert page.locator('#export-app').inner_text() == 'Bearbeitete App herunterladen'
        initial = page.locator('#work-answer').inner_text()
        assert initial in ('Ja', 'Nein')
        page.locator('#start-trials').click()
        assert not page.locator('#work-context').is_visible() and not page.locator('#work-proposal').is_visible()
        assert not page.locator('#continue-own').is_visible()
        page.locator('#run-trials').click()
        assert 'Wähle für jede Situation Ja oder Nein.' in page.locator('#trial-status').inner_text()
        trials = page.locator('#trials fieldset')
        assert trials.count() == 3
        for trial in trials.all():
            trial.get_by_role('radio', name='Ja').check()
        page.locator('#run-trials').click()
        assert page.locator('#work-reflection').inner_text() == case['workshop']['reflection']
        assert all('Die App sagt' in t.inner_text() for t in page.locator('.trial-verdict').all())
        page.locator('#continue-own').click()
        assert page.locator('#own-inputs input').first.is_visible()
        page.locator('#test-view').click()
        trials.first.get_by_role('radio', name='Nein').check()
        assert not page.locator('#continue-own').is_visible()
        page.locator('#run-trials').click()
        assert page.locator('#continue-own').is_visible()
        with page.expect_download() as download:
            page.locator('#export-app').click()
        file = tmp/download.value.suggested_filename
        download.value.save_as(file)
        app = context.new_page()
        app.on('pageerror', lambda err: errors.append(str(err)))
        app.goto(file.as_uri())
        assert app.locator('h1').inner_text() == case['workshop']['question']
        assert app.locator('#answer').inner_text() == initial
        assert 'function regel(' in app.locator('pre').text_content()
        assert page.locator('#argument').input_value() not in file.read_text() and own_question not in file.read_text()
        app.locator('input').first.fill('')
        field = case['workshop']['fields'][0]
        assert app.locator('#answer').inner_text() == f"«{field['label']}» braucht eine ganze Zahl von {field['min']} bis {field['max']}."
        app.close()
        page.locator('#workshop [data-close]').click()
        page.reload()
        enter_door(page, index + 1)
        open_stage(page, 'quellen')
        page.locator('#inquiry > summary').click()
        assert page.locator('#own-question').input_value() == own_question
        page.locator('#inquiry > summary').click()
        open_stage(page, 'werkstatt')
        page.locator('#work-open').click()
        assert page.locator('#work-code').input_value() == modified
        page.keyboard.press('Escape')
        open_stage(page, 'wechsel')
        page.locator('#thought-open').click()
        assert page.locator('#reason').input_value() == reason
        page.keyboard.press('Escape')
    # The closing-hour boundary changes with one character in real JavaScript.
    choose_case(page, 0)
    open_stage(page, 'werkstatt')
    page.locator('#work-open').click()
    page.locator('#work-inputs input').fill('20')
    page.locator('#code-editor > summary').click()
    page.locator('#work-code').fill('stunde < vorschlag')
    assert page.locator('#work-answer').inner_text() == 'Nein'
    page.locator('#work-code').fill('stunde <= vorschlag')
    assert page.locator('#work-answer').inner_text() == 'Ja'
    assert not errors, errors
    assert not remote, remote
    context.close()


if __name__ == '__main__':
    with sync_playwright() as playwright, tempfile.TemporaryDirectory(prefix='gerecht-classroom-') as directory:
        browser = playwright.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM') or None)
        try:
            run(browser, Path(directory))
        finally:
            browser.close()
    total = len(json.loads((ROOT/'data/labor.json').read_text())['dossiers'])
    print(f'Passed {total} thought experiments, {3 * total} predictions, {total} offline apps, saved drafts and {total} full A4 worksheets.')
