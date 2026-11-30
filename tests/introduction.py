"""Check a pupil's first visit, shared links and the transition into the classroom."""
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

from pupil_navigation import classroom_page, enter_door, open_stage, open_tool, open_catalogue, start_lesson, switch_language
from smoke import server

ROOT = Path(__file__).resolve().parents[1]


def first_visit(browser, url, native, width):
    with browser.new_context(locale='en-GB',offline=not native,reduced_motion='reduce',
                             viewport={'width':width,'height':840}) as context:
        page=classroom_page(context)
        errors=[]
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('#main')).to_be_hidden()
        expect(page.locator('#lab-age')).to_be_hidden()
        expect(page.locator('#calendar-lab')).to_be_hidden()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.emulate_media(media='print')
        expect(page.locator('.print-sheet')).to_be_hidden()
        page.emulate_media(media='screen')
        switch_language(page,'rm')
        expect(page.locator('#calendar')).to_be_visible()
        open_catalogue(page,1)
        age=page.locator('#lab-age')
        assert [int(value) for value in age.locator('option').evaluate_all('opts=>opts.map(o=>o.value).filter(Boolean)')] == list(range(4,20))
        age.select_option('13')
        page.locator('.case-card').first.click()
        expect(page.locator('#main')).to_be_visible()
        assert page.evaluate('[pick.age,placeChosen,pick.dossier]')==[13,False,0]
        expect(page.locator('#identity')).not_to_contain_text('Basel')
        expect(page.locator('#p-meta')).not_to_contain_text('Basel')
        assert 'age=' not in page.url and 'bfs=' not in page.url
        open_stage(page,'coach')
        reason='La regla sto proteger er persunas che na pon betg sa dustar.'
        page.locator('#argument').fill(reason)
        page.reload()
        enter_door(page,1)
        expect(page.locator('#coach')).to_be_visible()
        expect(page.locator('#argument')).to_have_value(reason)
        open_stage(page,'quellen')
        page.go_back()
        expect(page.locator('#coach')).to_be_visible()
        page.go_forward()
        expect(page.locator('#quellen')).to_be_visible()
        open_tool(page,'profile-open')
        expect(page.locator('#age')).to_have_value('13')
        expect(page.locator('#place')).to_have_value('')
        page.keyboard.press('Escape')
        assert not errors,errors


def shared_link(browser, url, native):
    with browser.new_context(locale='fr-CH',offline=not native,reduced_motion='reduce') as context:
        page=classroom_page(context)
        page.goto(url+'?lang=fr&age=17&bfs=2701&dossier=10#own-question')
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('#lab-age')).to_be_hidden()
        switch_language(page,'en')
        open_catalogue(page,11)
        expect(page.locator('#lab-age')).to_have_value('17')
        page.locator('#lab-age').select_option('9')
        page.locator('.case-card').nth(10).click()
        expect(page.locator('#quellen')).to_be_visible()
        expect(page.locator('#own-question')).to_be_focused()
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier,placeChosen]')==[9,2701,10,True]
        expect(page.locator('#story')).to_have_text(page.evaluate('corpus.dossiers[10].stories[0]'))
        page.locator('#own-question').fill('Was the water already cloudy upstream?')
        page.reload()
        enter_door(page,11)
        expect(page.locator('#own-question')).to_have_value('Was the water already cloudy upstream?')
        switch_language(page,'fr')
        expect(page.locator('#own-question')).to_have_value('Was the water already cloudy upstream?')


def available_ages(browser, url, native):
    with browser.new_context(locale='en',offline=not native,reduced_motion='reduce') as context:
        page=classroom_page(context)
        page.goto(url + '?dossier=2#fall')
        enter_door(page,3)
        assert page.evaluate('[pick.age,placeChosen]')==[11,False]
        for age in range(4,20):
            page.locator('#brand-link').click()
            enter_door(page,3,age)
            tier=sum(age>upper for upper in (9,12,15))
            story='d.read_aloud' if age<8 else ('d.stories[3] + " " + d.adult_angle' if age==19 else f'd.stories[{tier}]')
            expect(page.locator('#story')).to_have_text(page.evaluate(f'() => {{ const d = corpus.dossiers[2]; return {story}; }}'))
            title_tier=0 if age<8 else 5 if age==19 else tier+1
            title=page.evaluate(f'corpus.dossiers[2].door_titles[{title_tier}]')
            expect(page.locator('#title')).to_have_text(title)
            expect(page.locator('#p-title')).to_have_text(title)
            assert page.evaluate('[pick.age,placeChosen]')==[age,False]


def late_register(browser, url):
    # A slow register request must not overwrite the pupil's explicit choice
    # with the municipality from the teacher's original link.
    with browser.new_context(locale='en',reduced_motion='reduce') as context:
        page = classroom_page(context)
        held = []
        page.route('**/api/municipalities', lambda route: held.append(route))
        with page.expect_request('**/api/municipalities'):
            page.goto(url+'?age=14&bfs=2701&dossier=1')
        old_register = page.evaluate_handle('directory')
        start_lesson(page,14,door=2)
        open_stage(page,'quellen')
        page.locator('#vote-place').click()
        expect(page.locator('#place')).to_have_value('Basel (BS)')
        page.locator('#place').fill('Lausanne (VD)')
        page.locator('#profile-form button[type=submit]').click()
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


def vote_without_place(browser, url, native):
    with browser.new_context(locale='en',offline=not native,reduced_motion='reduce') as context:
        page = classroom_page(context)
        page.goto(url+'?lang=en&dossier=1&bfs=0')
        start_lesson(page,14,door=2)
        open_stage(page,'quellen')
        rows = page.locator('#vote-chart .vrow')
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text('Switzerland')
        expect(page.locator('#p-meta')).not_to_contain_text('Basel')
        control = page.locator('#vote-place')
        control.click()
        place = page.locator('#place')
        expect(place).to_have_value('')
        expect(place).to_be_focused()
        place.fill('Unlisted place')
        page.locator('#profile-form button[type=submit]').click()
        expect(place).to_be_focused()
        assert place.evaluate('el=>!el.validity.valid && !!el.validationMessage')
        place.fill('3901')
        page.locator('#profile-form button[type=submit]').click()
        expect(rows).to_have_count(2)
        expect(page.locator('#vote-chart .vnote')).to_contain_text('Chur')
        expect(page.locator('#p-meta')).to_contain_text('Chur')
        control.click()
        place.fill('1')
        page.locator('#profile-form button[type=submit]').click()
        expect(rows).to_have_count(3)
        expect(rows.first).to_contain_text('Aeugst am Albis')
        switch_language(page,'it')
        expect(rows.first).to_contain_text('Aeugst am Albis')
        control.click()
        place.fill('')
        page.locator('#profile-form button[type=submit]').click()
        expect(rows).to_have_count(1)
        page.reload()
        enter_door(page,2)
        expect(rows).to_have_count(1)
        expect(page.locator('#p-meta')).not_to_contain_text('Aeugst am Albis')
        assert not page.evaluate('placeChosen')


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
        enter_door(page,5)
        expect(page.locator('#coach')).to_be_visible()
        expect(page.locator('#argument')).to_have_value(note)
        assert page.evaluate('[pick.age,pick.bfs,pick.dossier,placeChosen]') == [14,3901,4,True]
        expect(page.locator('#p-meta')).to_contain_text('Chur')


def run(browser, url, native):
    for width in (320, 1440):
        first_visit(browser,url,native,width)
    shared_link(browser,url,native)
    available_ages(browser,url,native)
    vote_without_place(browser,url,native)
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
    print(f'{engine}: public entry, optional age and municipality, shared cases, history and legacy notes passed on native and offline.')
