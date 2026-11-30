"""Use the classroom controls a pupil can reach with a keyboard or touchscreen."""
from playwright.sync_api import expect


def start_lesson(page, age, municipality='2701'):
    expect(page.locator('#welcome')).to_be_visible()
    page.locator('#welcome-age').select_option(str(age))
    page.locator('#welcome-place').fill(municipality)
    page.locator('#welcome-start').click()
    expect(page.locator('#main')).to_be_visible()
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
    chooser = page.locator('#edition-language')
    if not chooser.is_visible():
        page.locator('#nav-open').click()
        chooser = page.locator('#menu-language')
    chooser.select_option(language)
