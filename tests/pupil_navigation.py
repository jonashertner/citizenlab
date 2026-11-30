"""Use the classroom controls a pupil can reach with a keyboard or touchscreen."""
from datetime import datetime, timezone

from playwright.sync_api import expect


def classroom_page(context, *, advance_clock=False):
    """Exercise all published doors without depending on the test runner’s date."""
    page = context.new_page()
    after_advent = datetime(2027, 1, 5, 12, tzinfo=timezone.utc)
    if advance_clock:
        page.clock.install(time=after_advent)
    else:
        page.clock.set_fixed_time(after_advent)
    return page


def finish_short_door(page):
    expect(page.locator('#door-visit')).to_be_visible()
    for _ in range(2):
        if page.locator('#door-next').is_visible():
            page.locator('#door-next').click()
    if page.locator('#door-complete').is_visible():
        page.locator('#door-complete').click()
        expect(page.locator('#door-lab')).to_be_focused()
    expect(page.locator('#door-lab')).to_be_visible()


def open_catalogue(page, door=1):
    if page.locator('#library').is_visible():
        return
    if page.locator('#main').is_visible():
        page.locator('#brand-link').click()
    if not page.locator('#door-visit').is_visible():
        expect(page.locator('#calendar')).to_be_visible()
        if page.locator('#calendar-lab').is_visible():
            page.locator('#calendar-lab').click()
        else:
            opened = page.locator(f'#calendar-doors a[data-door="{door}"]')
            (opened if opened.count() else page.locator('#calendar-doors a').first).click()
            expect(page.locator('#door-visit')).to_be_visible()
    if page.locator('#door-visit').is_visible():
        finish_short_door(page)
        page.locator('#door-lab').click()
    expect(page.locator('#library')).to_be_visible()
    expect(page.locator('.case-card')).to_have_count(24)


def enter_door(page, door, age=None):
    """Reach a detailed case via the public door and the optional lab age selector."""
    page.evaluate('calendarReady')
    if age is None and page.locator('#main').is_visible() and page.evaluate('pick.dossier') == door - 1:
        return
    open_catalogue(page,door)
    if age is not None:
        page.locator('#lab-age').select_option(str(age))
    page.locator('.case-card').nth(door - 1).click()
    expect(page.locator('#main')).to_be_visible()


def start_lesson(page, age, door=1):
    enter_door(page,door,age)


def open_stage(page, stage):
    page.locator('#nav-open').click()
    page.locator(f'.chapter-menu a[href="#{stage}"]').click()
    expect(page.locator('#' + stage)).to_be_visible()


def open_tool(page, tool):
    mast_button = page.locator('#' + tool)
    if mast_button.is_visible():
        mast_button.click()
        return
    page.locator('#nav-open').click()
    page.locator(f'#navigation [data-nav-tool="{tool}"]:visible, #navigation #{tool}:visible').first.click()


def choose_case(page, index):
    if not page.locator('#calendar').is_visible():
        page.locator('#brand-link').click()
    enter_door(page,index+1)


def switch_language(page, language):
    door = page.evaluate('pick.dossier + 1') if page.locator('#main').is_visible() else None
    chooser = page.locator('#edition-language')
    if not chooser.is_visible():
        page.locator('#nav-open').click()
        chooser = page.locator('#menu-language')
    chooser.select_option(language)
    edition_tag = 'en' if language == 'en' else language + '-CH'
    expect(page.locator('html')).to_have_attribute('lang', edition_tag)
    if door is not None:
        enter_door(page, door)
