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


def enter_door(page, door):
    expect(page.locator('#calendar')).to_be_visible()
    expect(page.locator('#main')).to_be_hidden()
    page.locator(f'#calendar-doors a[data-door="{door}"]').click()
    expect(page.locator('#main')).to_be_visible()


def start_lesson(page, age, municipality='2701', door=1):
    expect(page.locator('#welcome')).to_be_visible()
    if page.locator('#welcome-place').is_visible():
        page.locator('#welcome-previous').click()
    page.locator('#welcome-age').select_option(str(age))
    page.locator('#welcome-start').click()
    page.locator('#welcome-place').fill(municipality)
    page.locator('#welcome-start').click()
    enter_door(page, door)
    expect(page.locator('#welcome')).not_to_be_visible()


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
    open_tool(page, 'library-open')
    page.locator('.case-card').nth(index).click()


def switch_language(page, language):
    door = page.evaluate('pick.dossier + 1') if page.locator('#main').is_visible() else None
    chooser = page.locator('#edition-language')
    if not chooser.is_visible():
        page.locator('#nav-open').click()
        chooser = page.locator('#menu-language')
    chooser.select_option(language)
    if door is not None:
        enter_door(page, door)
