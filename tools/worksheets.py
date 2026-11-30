"""Print and verify the offline classroom packs for each language and reading level. Requires Playwright and pypdf."""
import argparse
from datetime import date, datetime, timezone
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unicodedata import normalize

from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject, TextStringObject

PUBLIC = Path(__file__).resolve().parents[1] / 'public'
BRANDS = json.loads((PUBLIC.parent / 'ui' / 'brands.json').read_text(encoding='utf-8'))
TITLES = {
    'de': 'Arbeitsblaetter', 'fr': 'Fiches-de-travail', 'it': 'Schede-di-lavoro',
    'rm': 'Fegls-da-lavur', 'en': 'Worksheets',
}


# Each printed classroom pack uses a representative age without specifying a municipality.
LEVELS = {'4-7': 5, '8-9': 8, '10-12': 11, '13-15': 14, '16-18': 17, 'adult': 19}
SCHOOL_TIERS = {'8-9': 0, '10-12': 1, '13-15': 2, '16-18': 3}


def expected_story(case, level):
    if level == '4-7':
        return case['read_aloud']
    if level == 'adult':
        return case['stories'][3] + ' ' + case['adult_angle']
    return case['stories'][SCHOOL_TIERS[level]]


def compact(text):
    return ''.join(normalize('NFKC', text).replace('\u00ad', '').split())


def check_page(page, title, required_text, sources):
    width, height = map(float, (page.mediabox.width, page.mediabox.height))
    if abs(width - 595.28) > 1 or abs(height - 841.89) > 1:
        raise ValueError(f'{title}: expecting portrait A4, got {width} × {height} pt')
    printed = compact(page.extract_text())
    for required in required_text:
        if compact(required) not in printed:
            raise ValueError(f'{title}: missing printed text {required!r}')
    links = {str(ref.get_object()['/A']['/URI']) for ref in page.get('/Annots', [])
             if ref.get_object().get('/Subtype') == '/Link'}
    if links != sources or any(not link.startswith('https://') for link in links):
        raise ValueError(f'{title}: printed links differ from its source and research task ({links})')


def build_pack(browser, lang, level):
    age = LEVELS[level]
    pdf = PdfWriter()
    pdf.metadata = None
    checks = []
    with browser.new_context(offline=True, reduced_motion='reduce', viewport={'width': 1280, 'height': 900}) as context:
        page = context.new_page()
        page.clock.set_fixed_time(datetime(2026, 12, 25, 12, tzinfo=timezone.utc))
        page.goto((PUBLIC / 'index.html').as_uri() + f'?lang={lang}')
        page.locator('#calendar-doors a[data-door="1"]').click()
        for _ in range(2):
            page.locator('#door-next').click()
        page.locator('#door-complete').click()
        page.locator('#door-lab').click()
        page.locator('#lab-age').select_option(str(age))
        page.locator('.case-card').first.click()
        page.locator('#main').wait_for()
        page.wait_for_function("document.getElementById('p-story').textContent.trim().length > 0")
        page.evaluate('document.fonts.ready')
        if page.locator('#edition-language').input_value() != lang:
            raise ValueError(f'Unable to open the {lang} edition')
        if page.evaluate('[placeChosen, pick.age]') != [False, age]:
            raise ValueError(f'Blank {level} packs use age {age} and no selected municipality')
        pdf.root_object[NameObject('/Lang')] = TextStringObject(page.locator('html').get_attribute('lang'))
        book = page.evaluate('({dossiers: editionCorpus.dossiers, portals: editionCorpus.portals})')
        expected_brand = BRANDS[lang]
        mast = page.locator('.print-mast')
        if compact(mast.locator('b').text_content()) != compact(expected_brand):
            raise ValueError(f'{lang}: expected {expected_brand} on the worksheet masthead')
        masthead = expected_brand + ' ' + mast.locator('span').text_content().strip()
        footer = page.locator('.print-foot').text_content().strip()
        if len(book['dossiers']) != 24:
            raise ValueError(f'{lang}: expected 24 calendar doors')
        for index, case in enumerate(book['dossiers']):
            if index:
                page.evaluate('index => openLabCase(index)', index)
            story = expected_story(case, level)
            title = case['door_titles'][list(LEVELS).index(level)]
            page.wait_for_function("title => document.getElementById('p-title').textContent === title", arg=title)
            header = page.locator('#p-meta').text_content()
            if 'Basel' in header or '(BS)' in header:
                raise ValueError(f'{lang}: unchosen municipality on {title}')
            blank = page.locator('#p-rule').text_content()
            expected_blank = not blank if level == '4-7' else '____' in blank
            if not expected_blank:
                raise ValueError(f'{lang}: missing blank worksheet for {title}')
            if page.locator('#p-story').text_content() != story:
                raise ValueError(f'{lang}: the printed story uses the wrong age tier for {title}')
            route = case['research'][0]
            sources = {case['sources'][case['law_refs'][0]]['url'], route.get('url', book['portals'][route['portal']]['url'])}
            raw = PdfReader(BytesIO(page.pdf(prefer_css_page_size=True, print_background=True)))
            if len(raw.pages) != 1:
                raise ValueError(f'{lang}: {title} spans {len(raw.pages)} pages')
            pdf.add_page(raw.pages[0])
            pdf.add_outline_item(title=title, page_number=index)
            required_text = [header, title, story, case['law_simple'] if age <= 12 else case['feynman'], masthead, footer]
            if level == '4-7':
                required_text.extend(case['early_choices'])
                headings = page.locator('.print-sheet section h2')
                required_text.extend(headings.evaluate_all('(nodes) => nodes.map(node => node.firstChild.textContent.trim())'))
                if headings.count() != 3 or headings.locator('small:not([hidden])').count():
                    raise ValueError(f'{lang}: read-aloud activity must have three untimed steps')
            else:
                if len(case['roles']) != 3:
                    raise ValueError(f'{lang}: {title} needs three classroom roles')
                for role in case['roles']:
                    required_text.extend((role['name'], role['body']))
            checks.append((title, required_text, sources))
    pdf.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
    result = BytesIO()
    pdf.write(result)
    verified = PdfReader(result)
    if verified.metadata or len(verified.pages) != len(checks):
        raise ValueError(f'{lang}: invalid output metadata or page count')
    bookmarks = [(item.title, verified.get_destination_page_number(item)) for item in verified.outline]
    if bookmarks != [(case['door_titles'][list(LEVELS).index(level)], i) for i, case in enumerate(book['dossiers'])]:
        raise ValueError(f'{lang}: a case bookmark is missing or opens the wrong page')
    for page, requirements in zip(verified.pages, checks):
        check_page(page, *requirements)
    return result.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--lang', nargs='+', choices=TITLES, default=list(TITLES))
    parser.add_argument('--level', nargs='+', choices=LEVELS, default=list(LEVELS))
    parser.add_argument('--copy-to', type=Path, help='also make dated copies in this directory')
    parser.add_argument('--date', type=date.fromisoformat, default=date.today())
    args = parser.parse_args()
    packs = []
    for lang in args.lang:
        base = 'arbeitsblaetter' if lang == 'de' else f'arbeitsblaetter-{lang}'
        brand = BRANDS[lang].rstrip('?').rstrip()
        for level in args.level:
            # Existing classroom links continue to open the age 10–12 edition.
            suffix = '' if level == '10-12' else '-' + level
            name = f'{base}{suffix}.pdf'
            dated = f'{brand}-{TITLES[lang]}{suffix}-{args.date}.pdf'
            packs.append((lang, level, name, dated))

    with sync_playwright() as playwright, TemporaryDirectory(dir=PUBLIC) as staging:
        browser = playwright.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM') or None)
        for lang, level, name, dated in packs:
            (Path(staging) / name).write_bytes(build_pack(browser, lang, level))
            print(f'{lang} {level}: 24 A4 worksheets and bookmarks verified', flush=True)
        browser.close()
        if args.copy_to:
            args.copy_to.mkdir(parents=True, exist_ok=True)
        for _, _, name, dated in packs:
            path = PUBLIC / name
            (Path(staging) / name).replace(path)
            if args.copy_to:
                (args.copy_to / dated).write_bytes(path.read_bytes())


if __name__ == '__main__':
    main()
