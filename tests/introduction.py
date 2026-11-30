"""Check a pupil's first visit, shared links and the transition into the classroom."""
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

from pupil_navigation import classroom_page, enter_door, open_stage, open_tool, start_lesson, switch_language
from smoke import server

ROOT = Path(__file__).resolve().parents[1]


def welcome(page):
    expect(page.locator('#welcome')).to_be_visible()
    expect(page.locator('#welcome-start')).to_be_visible()
    expect(page.locator('#edition-language')).to_be_visible()
    expect(page.locator('#main')).not_to_be_visible()
    expect(page.locator('#nav-open')).not_to_be_visible()


def first_visit(browser, url, native, width):
    with browser.new_context(locale='en-GB', offline=not native, reduced_motion='reduce',
                             viewport={'width': width, 'height': 840}) as context:
        page = classroom_page(context)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        welcome(page)
        place = page.locator('#welcome-place')
        age = page.locator('#welcome-age')
        expect(place).to_have_value('')
        expect(age).to_have_value('')
        assert [int(value) for value in age.locator('option').evaluate_all('opts=>opts.map(o=>o.value).filter(Boolean)')] == list(range(4,20))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.emulate_media(media='print')
        expect(page.locator('.print-sheet')).not_to_be_visible()
        page.emulate_media(media='screen')
        page.locator('#welcome-start').click()
        welcome(page)
        assert page.locator('#welcome-form :invalid').count() >= 1
        age.select_option('13')
        page.locator('#welcome-start').click()
        expect(place).to_be_visible()
        place.fill('Not a Swiss municipality')
        page.locator('#welcome-start').click()
        welcome(page)
        expect(place).to_be_focused()
        assert place.evaluate('input=>!input.validity.valid && !!input.validationMessage')
        place.fill('Ch')
        switch_language(page,'rm')
        welcome(page)
        expect(place).to_have_value('Ch')
        page.locator('#welcome-previous').click()
        expect(age).to_have_value('13')
        page.locator('#welcome-start').click()
        expect(place).to_have_value('Ch')
        page.reload()
        welcome(page)
        expect(place).to_be_visible()
        place.fill('3901')
        page.locator('#welcome-start').click()
        expect(page.locator('#calendar')).to_be_visible()
        page.locator('[data-door="1"]').click()
        expect(page.locator('#fall')).to_be_visible()
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier]') == [13,3901,0]
        assert 'bfs=' not in page.url and 'age=' not in page.url
        page.go_back()
        expect(page.locator('#calendar')).to_be_visible()
        page.go_forward()
        expect(page.locator('#fall')).to_be_visible()
        open_stage(page,'coach')
        reason = 'La regla sto proteger er persunas che na pon betg sa dustar.'
        page.locator('#argument').fill(reason)
        page.reload()
        enter_door(page, 1)
        expect(page.locator('#coach')).to_be_visible()
        expect(page.locator('#argument')).to_have_value(reason)
        open_stage(page,'quellen')
        page.go_back()
        expect(page.locator('#coach')).to_be_visible()
        expect(page.locator('#argument')).to_have_value(reason)
        page.go_forward()
        expect(page.locator('#quellen')).to_be_visible()
        page.locator('#nav-open').click()
        page.locator('#welcome-open').click()
        expect(page.locator('#calendar')).to_be_visible()
        page.locator('#calendar-profile').click()
        welcome(page)
        expect(age).to_have_value('13')
        page.locator('#welcome-start').click()
        assert 'Chur' in place.input_value() or place.input_value() == '3901'
        page.locator('#welcome-start').click()
        expect(page.locator('#calendar')).to_be_visible()
        page.locator('#calendar-resume').click()
        expect(page.locator('#quellen')).to_be_visible()
        open_tool(page,'profile-open')
        expect(page.locator('#age')).to_have_value('13')
        assert 'Chur' in page.locator('#place').input_value()
        page.keyboard.press('Escape')
        assert not errors, errors


def shared_link(browser, url, native):
    with browser.new_context(locale='fr-CH',offline=not native,reduced_motion='reduce') as context:
        page=classroom_page(context)
        page.goto(url+'?lang=fr&age=17&bfs=2701&dossier=10#own-question')
        welcome(page)
        expect(page.locator('#welcome-age')).to_have_value('17')
        assert 'Basel' in page.locator('#welcome-place').input_value() or page.locator('#welcome-place').input_value()=='2701'
        expect(page.locator('#welcome-link-note')).to_be_visible()
        switch_language(page,'en')
        welcome(page)
        assert urlparse(page.url).fragment == 'own-question'
        # Choosing another profile must still open the particular teacher's activity.
        start_lesson(page,9,'5586',door=11)
        expect(page.locator('#quellen')).to_be_visible()
        expect(page.locator('#own-question')).to_be_visible()
        expect(page.locator('#own-question')).to_be_focused()
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier]') == [9,5586,10]
        expect(page.locator('#story')).to_have_text(page.evaluate('corpus.dossiers[10].stories[0]'))
        page.locator('#own-question').fill('Was the water already cloudy upstream?')
        page.reload()
        enter_door(page, 11)
        expect(page.locator('#quellen')).to_be_visible()
        expect(page.locator('#own-question')).to_have_value('Was the water already cloudy upstream?')
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier]') == [9,5586,10]
        page.goto(page.url.split('#')[0] + '#willkommen')
        page.locator('#welcome-age').select_option('10')
        page.locator('#welcome-start').click()
        page.locator('#welcome-place').fill('Gen')
        switch_language(page,'it')
        welcome(page)
        expect(page.locator('#welcome-place')).to_have_value('Gen')
        expect(page.locator('#welcome-age')).to_have_value('10')
        start_lesson(page,10,'6621',door=11)
        expect(page.locator('#quellen')).to_be_visible()
        expect(page.locator('#own-question')).to_have_value('Was the water already cloudy upstream?')
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier]') == [10,6621,10]


def available_ages(browser, url, native):
    # Age and municipality can be shared independently. Confirm each supported age
    # through the same controls pupils use and check the story they receive.
    with browser.new_context(locale='en',offline=not native,reduced_motion='reduce') as context:
        for age in range(4,20):
            page = classroom_page(context)
            page.goto(url + f'?age={age}&dossier=2#fall')
            welcome(page)
            expect(page.locator('#welcome-age')).to_have_value(str(age))
            expect(page.locator('#welcome-place')).to_have_value('')
            page.locator('#welcome-start').click()
            page.locator('#welcome-place').fill('Basel (BS)')
            page.locator('#welcome-start').click()
            enter_door(page, 3)
            expect(page.locator('#fall')).to_be_visible()
            tier = sum(age > upper for upper in (9,12,15))
            story = 'd.read_aloud' if age < 8 else (
                'd.stories[3] + " " + d.adult_angle' if age == 19 else f'd.stories[{tier}]')
            expected = page.evaluate(f'() => {{ const d = corpus.dossiers[2]; return {story}; }}')
            expect(page.locator('#story')).to_have_text(expected)
            title_tier = 0 if age < 8 else 5 if age == 19 else tier + 1
            title = page.evaluate(f'corpus.dossiers[2].door_titles[{title_tier}]')
            expect(page.locator('#title')).to_have_text(title)
            expect(page.locator('#p-title')).to_have_text(title)
            assert page.evaluate('[pick.age,pick.bfs]') == [age,2701]
            page.close()
        page = classroom_page(context)
        page.goto(url + '?bfs=3901#main')
        welcome(page)
        expect(page.locator('#welcome-age')).to_have_value('')
        assert 'Chur' in page.locator('#welcome-place').input_value() or page.locator('#welcome-place').input_value() == '3901'
        page.locator('#welcome-age').select_option('11')
        page.locator('#welcome-start').click()
        page.locator('#welcome-start').click()
        enter_door(page, 1)
        expect(page.locator('#fall')).to_be_visible()
        assert urlparse(page.url).fragment == 'fall'
        expect(page.locator('#title')).to_be_focused()


def late_register(browser, url):
    # A slow register request must not overwrite the pupil's explicit choice
    # with the municipality from the teacher's original link.
    with browser.new_context(locale='en',reduced_motion='reduce') as context:
        page = classroom_page(context)
        held = []
        page.route('**/api/municipalities', lambda route: held.append(route))
        with page.expect_request('**/api/municipalities'):
            page.goto(url+'?age=14&bfs=2701&dossier=1')
        expect(page.locator('#welcome-place')).to_have_value('Basel (BS)')
        old_register = page.evaluate_handle('directory')
        start_lesson(page,14,'Lausanne (VD)',door=2)
        assert page.evaluate('pick.bfs') == 5586
        open_tool(page,'profile-open')
        expect(page.locator('#place')).to_have_value('Lausanne (VD)')
        result = page.request.get(url+'api/municipalities')
        assert result.ok and len(held)==1
        held[0].fulfill(response=result)
        # Wait until the received register has actually replaced the bundled
        # directory, rather than testing the old value immediately after release.
        changed = page.evaluate("""async original => {
            const end = performance.now() + 5000;
            while (directory === original && performance.now() < end)
                await new Promise(resolve => requestAnimationFrame(resolve));
            return directory !== original;
        }""",old_register)
        assert changed and page.evaluate('pick.bfs') == 5586
        old_register.dispose()
        page.keyboard.press('Escape')
        open_tool(page,'profile-open')
        expect(page.locator('#place')).to_have_value('Lausanne (VD)')


def previous_notes(browser, url, native):
    # This is the persisted v1.5 schema, before the welcomeAccepted property existed.
    note = 'Each person should decide whether to share the team photo.'
    notes = [{} for _ in range(12)]
    notes[4] = {'argument': note, 'stage': 'coach'}
    prior = {'age': 14, 'bfs': 3901, 'dossier': 4, 'notes': notes}
    with browser.new_context(locale='en',offline=not native,reduced_motion='reduce') as context:
        context.add_init_script("sessionStorage.setItem('gerecht-labor-4', "+json.dumps(json.dumps(prior))+");")
        page=classroom_page(context)
        page.goto(url)
        expect(page.locator('#calendar')).to_be_visible()
        page.locator('#calendar-resume').click()
        expect(page.locator('#coach')).to_be_visible()
        expect(page.locator('#welcome')).not_to_be_visible()
        expect(page.locator('#argument')).to_have_value(note)
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier]') == [14,3901,4]


def run(browser, url, native):
    for width in (320, 1440):
        first_visit(browser,url,native,width)
    shared_link(browser,url,native)
    available_ages(browser,url,native)
    previous_notes(browser,url,native)
    if native:
        late_register(browser,url)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        engine = os.environ.get('GERECHT_BROWSER','chromium')
        browser = getattr(playwright,engine).launch(executable_path=os.environ.get('GERECHT_CHROMIUM') if engine=='chromium' else None)
        try:
            with server(ROOT/'build/gerecht') as port:
                run(browser,f'http://127.0.0.1:{port}/',True)
            run(browser,(ROOT/'public/index.html').as_uri(),False)
        finally:
            browser.close()
    print(f'{engine}: introduction, validation, draft language change, shared activities, history and legacy notes passed on native and offline.')
