"""Optional Playwright checks for the standalone classroom, exports, and print."""
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import sync_playwright
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]


def choose(page, index):
    page.locator('#library-open').click()
    page.locator('.case-card').nth(index).click()


def run(browser, tmp):
    context = browser.new_context(offline=True, reduced_motion='reduce', accept_downloads=True)
    page = context.new_page()
    errors, remote = [], []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('request', lambda req: remote.append(req.url) if req.url.startswith('http') else None)
    page.goto((ROOT/'public/index.html').as_uri())
    page.evaluate('document.fonts.ready')
    cases = json.loads((ROOT/'data/labor.json').read_text())['dossiers']
    for index, case in enumerate(cases):
        choose(page, index)
        page.locator('#role-button').click()
        argument = ('Unsere Regel berücksichtigt auch die Menschen im Quartier. ' * 8)[:360]
        page.locator('#argument').fill(argument)
        page.locator('#argument-form button[type=submit]').click()
        page.locator('#thought-open').click()
        assert page.locator('#variation').is_hidden()
        page.locator('#reveal').click()
        assert page.locator('#variation').is_hidden()
        page.locator('#principle').fill(('Unsere Regel soll für alle Beteiligten gelten. ' * 4)[:150])
        page.locator('#reveal').click()
        assert page.locator('#thought-b').inner_text() == case['thought']['b']
        page.locator('#counter').fill(('Ein berechtigter Einwand betrifft Menschen, die weniger Möglichkeiten haben. ' * 3)[:150])
        page.get_by_role('radio', name='Mir fehlt eine Tatsache').check()
        reason = ('Ich möchte zuerst wissen, wie die Betroffenen die Lage beschreiben. ' * 3)[:150]
        page.locator('#reason').fill(reason)
        page.locator('#thought-form button[type=submit]').click()
        assert 'Mir fehlt eine Tatsache' in page.locator('#thought-note').inner_text()
        pdf = tmp/f'reflection-{index}.pdf'
        page.pdf(path=pdf, print_background=True, prefer_css_page_size=True)
        pages = PdfReader(pdf).pages
        assert len(pages) == 1, (case['slug'], 'A4 pages',len(pages))
        output = pages[0].extract_text()
        assert 'Ein berechtigter Einwand' in output and 'Namen der Gruppe' in output
        page.locator('#work-open').click()
        editor = page.locator('#work-code')
        assert editor.input_value() == case['workshop']['seeds'][0]['code']
        editor.fill('unbekannt > 3')
        assert page.locator('#export-app').is_disabled() and 'Unbekannter Name' in page.locator('#work-error').inner_text()
        editor.fill('1 + 2')
        assert page.locator('#test-view').is_disabled()
        page.locator('#work-seeds button').nth(1).click()
        assert page.locator('#export-app').is_enabled()
        modified = editor.input_value() + ' && (2 * 3 === 6)'
        editor.fill(modified)
        assert page.locator('#work-error').text_content() == ''
        initial = page.locator('#work-answer').inner_text()
        assert initial in ('Ja', 'Nein')
        page.locator('#start-trials').click()
        page.locator('#run-trials').click()
        assert 'zuerst' in page.locator('#trial-status').inner_text()
        trials = page.locator('#trials fieldset')
        assert trials.count() == 3
        for trial in trials.all():
            trial.get_by_role('radio', name='Ja').check()
        page.locator('#run-trials').click()
        assert page.locator('#work-reflection').inner_text() == case['workshop']['reflection']
        assert all('Die App sagt' in t.inner_text() for t in page.locator('.trial-verdict').all())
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
        assert page.locator('#argument').input_value() not in file.read_text()
        app.locator('input').first.fill('')
        assert app.locator('#answer').inner_text() == 'Eingaben prüfen'
        app.close()
        page.locator('#workshop [data-close]').click()
        page.reload()
        page.locator('#work-open').click()
        assert page.locator('#work-code').input_value() == modified
        page.keyboard.press('Escape')
        page.locator('#thought-open').click()
        assert page.locator('#reason').input_value() == reason
        page.keyboard.press('Escape')
    # The closing-hour boundary changes with one character in real JavaScript.
    choose(page, 0)
    page.locator('#work-open').click()
    page.locator('#work-inputs input').fill('20')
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
    print('Passed 10 thought experiments, 30 predictions, 10 offline apps, saved drafts and 10 full A4 worksheets.')
