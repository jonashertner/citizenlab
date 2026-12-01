"""Exercise an Advent door as a family, a pupil and an adult through visible controls."""
import os
import re
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from pupil_navigation import classroom_page, enter_door, open_stage, start_lesson, switch_language
from smoke import server

ROOT = Path(__file__).resolve().parents[1]


def no_overflow(page, width):
    geometry = page.evaluate('''() => {
        const width = document.documentElement.clientWidth;
        return [...document.querySelectorAll('main :is(a,button,input,select,h1,h2,p):not([hidden])')]
          .filter(e => e.getClientRects().length && e.getBoundingClientRect().width > 0)
          .filter(e => e.getBoundingClientRect().left < -1 || e.getBoundingClientRect().right > width + 1)
          .map(e => e.id || e.className || e.tagName);
    }''')
    assert not geometry and page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width, geometry)


def short_visits(browser, url, language, age):
    with browser.new_context(locale=language, offline=True,reduced_motion='reduce') as context:
        page=classroom_page(context)
        page.goto(url + f'?lang={language}&age={age}')
        expect(page.locator('#calendar')).to_be_visible()
        cases=page.evaluate('corpus.dossiers')
        assert len(cases)==24
        assert page.locator('#calendar-doors .door-name').all_text_contents()==[c['door_question'] for c in cases]
        for i,case in enumerate(cases):
            page.locator(f'#calendar-doors [data-door="{i+1}"]').click()
            expect(page.locator('#door-visit-title')).to_have_text(case['door_question'])
            expect(page.locator('#door-story')).to_have_text(case['quick_opening'])
            if case.get('landscape_art'):
                picture = page.locator('#door-image')
                expect(picture).to_have_css('aspect-ratio', '3 / 2')
                expect(picture).to_have_css('background-size', 'contain')
                page.locator('#door-enlarge').click()
                expect(page.locator('#illustration-square')).to_have_attribute('aria-label', case['image_alt'])
                page.keyboard.press('Escape')
                expect(page.locator('#door-enlarge')).to_be_focused()
            expect(page.locator('#lab-age')).to_be_hidden()
            expect(page.locator('#main')).to_be_hidden()
            page.locator('#door-next').click()
            speakers=page.locator('#door-voices li')
            expect(speakers).to_have_count(3)
            for n,person in enumerate(case['door_voices']):
                expect(speakers.nth(n)).to_contain_text(person['line'])
            page.locator('#door-next').click()
            expect(page.locator('#door-law')).to_have_text(case['door_law'])
            reading=case['door_source_trail']
            ref=case['door_ruling'] if reading['source']=='ruling' else case['door_sources'][reading['source']]
            expect(page.locator('#door-source-trail')).to_be_hidden()
            page.locator('#door-sources > summary').click()
            expect(page.locator('#door-trail-link a')).to_contain_text(ref['label'])
            expect(page.locator('#door-trail-link a')).to_have_attribute('href',ref['url'])
            expect(page.locator('#door-trail-detail')).to_have_text(reading['detail'])
            expect(page.locator('#door-trail-question')).to_have_text(reading['question'])
            expect(page.locator('#door-explore-action')).to_be_hidden()
            page.locator('#door-explore > summary').click()
            expected_explore = case['door_explore']['action'] if age <= 12 else case['door_explore']['task']
            expect(page.locator('#door-explore-action')).to_have_text(expected_explore)
            urls=page.locator('#door-grounding a').evaluate_all('as=>as.map(a=>a.href)')
            assert len(urls)==len(set(urls))
            page.locator('#door-flap > summary').click()
            expect(page.locator('#door-observation')).to_have_text(case['door_detail'])
            if case.get('door_reflect'):
                expect(page.locator('#door-reflection')).to_have_text(case['door_reflect'])
                if age > 7:
                    page.locator('#door-young summary').click()
                expect(page.locator('#door-young-text')).to_be_visible()
                expect(page.locator('#door-young-text')).to_have_text(case['door_young'])
            else:
                expect(page.locator('#door-reflection')).to_be_hidden()
                expect(page.locator('#door-young')).to_be_hidden()
            if age == 19:
                expect(page.locator('#door-adult-angle')).to_be_visible()
                expect(page.locator('#door-adult-text')).to_have_text(case['adult_angle'])
            else:
                expect(page.locator('#door-adult-angle')).to_be_hidden()
            expect(page.locator('#door-age-headline')).not_to_have_text('')
            expect(page.locator('#door-next')).to_be_hidden()
            expect(page.locator('#end-next')).to_be_hidden()
            expect(page.locator('#door-unlocked')).to_be_hidden()
            page.locator('#door-complete').click()
            expect(page.locator('#door-lab')).to_be_focused()
            expect(page.locator('#door-unlocked')).to_be_visible()
            if i == 0:
                page.locator('#door-deep-case').click()
                expect(page.locator('#main')).to_be_visible()
                expect(page.locator('#door-visit')).to_be_hidden()
                assert page.evaluate('pick.dossier') == 0
                page.locator('#brand-link').click()
            else:
                page.locator('#door-continue-calendar').click()
                expect(page.locator(f'#calendar-doors [data-door="{i+1}"]')).to_be_focused()
            expect(page.locator(f'#calendar-doors [data-door="{i+1}"]')).to_have_class(re.compile('is-complete'))


def family_journey(browser, url, width, language, native):
    with browser.new_context(locale=language, viewport={'width':width,'height':820},
                             reduced_motion='reduce', offline=not native) as context:
        page = classroom_page(context)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.goto(url + '?lang=' + language)
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('#lab-age')).to_be_hidden()
        start_lesson(page, 5, door=24)
        expect(page.locator('#story')).to_have_text(page.evaluate('corpus.dossiers[23].read_aloud'))
        no_overflow(page, width)
        page.locator('#journey-next').click()
        choices = page.locator('#family-choices input')
        expect(choices).to_have_count(3)
        expect(page.locator('#slider')).to_be_hidden()
        choices.nth(0).check()
        page.locator('#journey-next').click()
        ideas = page.evaluate('corpus.dossiers[23].early_choices')
        assert page.locator('#family-compare dd').all_text_contents() == ideas
        no_overflow(page, width)
        page.locator('#journey-next').click()
        expect(page.locator('#family-final')).to_be_visible()
        page.locator('#family-final input[value="1"]').check()
        expect(page.locator('#family-final-result')).to_contain_text(ideas[1])
        expect(page.locator('#p-rule')).to_have_text(ideas[0])
        expect(page.locator('#p-verdict')).to_have_text(ideas[1])
        expect(page.locator('#end-library')).to_be_visible()
        expect(page.locator('#end-next')).to_be_hidden()
        page.reload()
        expect(page.locator('#family-final')).to_be_visible()
        expect(page.locator('#family-final input[value="1"]')).to_be_checked()
        page.locator('#brand-link').click()
        cards = page.locator('#calendar-doors a')
        expect(cards).to_have_count(24)
        expected_titles = page.evaluate('corpus.dossiers.map(d => d.door_question)')
        assert cards.locator('.door-name').all_text_contents() == expected_titles
        assert cards.evaluate_all("xs => xs.map(x => x.hash)") == [f'#tuer-{i}' for i in range(1,25)]
        assert cards.evaluate_all('xs => xs.every(x => x.getAttribute("aria-label").trim() && x.querySelector(".door-name").textContent.trim())')
        expect(cards.nth(23)).to_have_class(re.compile('is-opened'))
        expect(cards.nth(23)).to_have_class(re.compile('is-complete'))
        no_overflow(page, width)
        enter_door(page,24)
        expect(page.locator('#family-final-result')).to_contain_text(ideas[1])
        page.go_back()
        expect(page.locator('#calendar')).to_be_visible()
        page.go_forward()
        expect(page.locator('#family-final input[value="1"]')).to_be_checked()
        page.locator('#brand-link').click()
        switch_language(page, 'en' if language != 'en' else 'fr')
        expect(cards).to_have_count(24)
        for index in (0,12,23):
            enter_door(page,index+1)
            if index == 23:
                translated = page.evaluate('corpus.dossiers[23].early_choices[1]')
                expect(page.locator('#family-final-result')).to_contain_text(translated)
            else:
                expect(page.locator('#story')).to_have_text(page.evaluate(f'corpus.dossiers[{index}].read_aloud'))
            page.locator('#brand-link').click()
        assert not errors, errors


def adult_journey(browser, url, native):
    with browser.new_context(locale='en-GB', offline=not native, reduced_motion='reduce') as context:
        page = classroom_page(context)
        page.goto(url + '?lang=en')
        expect(page.locator('#calendar')).to_be_visible()
        expect(page.locator('#calendar-resume')).to_be_hidden()
        cards = page.locator('#calendar-doors a')
        # Traverse every public door and verify its actual case and adult question.
        for i in range(24):
            enter_door(page,i+1,19 if i==0 else None)
            expected = page.evaluate(f'corpus.dossiers[{i}].stories[3] + " " + corpus.dossiers[{i}].adult_angle')
            expect(page.locator('#story')).to_have_text(expected)
            expect(page.locator('#title')).to_have_text(page.evaluate(f'corpus.dossiers[{i}].door_titles[5]'))
            page.locator('#brand-link').click()
        enter_door(page,24)
        page.locator('#journey-next').click()
        page.locator('#alternative-rule > summary').click()
        alternative = 'Offer both seating plans and let the two guests decide.'
        page.locator('#alternative').fill(alternative)
        page.locator('#journey-next').click()
        expect(page.locator('#role-proposal dd')).to_have_text(alternative)
        page.locator('#role-button').click()
        page.locator('#journey-next').click()
        expect(page.locator('#argument-proposal dd')).to_have_text(alternative)
        expect(page.locator('#argument-role dd')).not_to_have_text('')
        page.locator('#argument').fill('They know whether they want to meet someone new today.')
        open_stage(page, 'abschluss')
        expect(page.locator('#finish-choice')).to_have_text(alternative)
        expect(page.locator('#p-rule')).to_have_text(alternative)
        page.locator('#brand-link').click()
        enter_door(page,24,4)
        expect(page.locator('#family-final')).to_be_visible()
        expect(page.locator('#family-final input:checked')).to_have_count(0)


def calendar_clock(browser, url):
    with browser.new_context(timezone_id='America/Los_Angeles') as context:
        page = context.new_page()
        page.clock.install(time=datetime(2026,12,23,22,58,tzinfo=timezone.utc))
        page.clock.pause_at(datetime(2026,12,23,22,59,58,tzinfo=timezone.utc))
        page.goto(url + '?lang=en&age=9&bfs=2701')
        today = page.locator('#calendar-today')
        expect(today).to_have_attribute('href','#tuer-23')
        page.clock.fast_forward(4000)
        expect(today).to_have_attribute('href','#tuer-24')
        expect(page.locator('[data-door="24"]')).to_have_attribute('aria-current','date')
        page.clock.fast_forward(24 * 60 * 60 * 1000)
        expect(today).to_be_hidden()
        expect(page.locator('#calendar-doors [aria-current=date]')).to_have_count(0)


if __name__ == '__main__':
    engine = os.environ.get('GERECHT_BROWSER', 'chromium')
    with sync_playwright() as pw:
        browser = getattr(pw,engine).launch(executable_path=os.environ.get('GERECHT_CHROMIUM') if engine=='chromium' else None)
        try:
            standalone = (ROOT/'public/index.html').as_uri()
            calendar_clock(browser, standalone)
            for lang,age in zip(("de","fr","it","rm","en"),(4,8,11,17,19)):
                short_visits(browser, standalone, lang, age)
            with server(ROOT/'build/gerecht') as port:
                for url, native in ((f'http://127.0.0.1:{port}/',True),(standalone,False)):
                    for width, language in ((320,'rm'),(768,'fr'),(1440,'de')):
                        family_journey(browser, url, width, language, native)
                    adult_journey(browser, url, native)
        finally:
            browser.close()
    print(f'{engine}: 24 doors, Zürich midnight, all ages, translated family choices, adult alternatives and mobile layouts passed.')
