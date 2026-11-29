"""Print and verify the five offline classroom packs. Requires Playwright and pypdf."""
import argparse
from datetime import date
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


def compact(text):
    return ''.join(normalize('NFKC', text).replace('\u00ad', '').split())


def check_page(page, title, masthead, footer, sources):
    width, height = map(float, (page.mediabox.width, page.mediabox.height))
    if abs(width - 595.28) > 1 or abs(height - 841.89) > 1:
        raise ValueError(f'{title}: expecting portrait A4, got {width} × {height} pt')
    printed = compact(page.extract_text())
    for required in (masthead, title, footer):
        if compact(required) not in printed:
            raise ValueError(f'{title}: missing printed text {required!r}')
    links = {str(ref.get_object()['/A']['/URI']) for ref in page.get('/Annots', [])
             if ref.get_object().get('/Subtype') == '/Link'}
    if links != sources or any(not link.startswith('https://') for link in links):
        raise ValueError(f'{title}: printed links differ from its source and research task ({links})')


def build_pack(browser, lang):
    pdf = PdfWriter()
    pdf.metadata = None
    checks = []
    with browser.new_context(offline=True, reduced_motion='reduce', viewport={'width': 1280, 'height': 900}) as context:
        page = context.new_page()
        page.goto((PUBLIC / 'index.html').as_uri() + f'?lang={lang}')
        page.locator('#p-story').wait_for(state='attached')
        page.evaluate('document.fonts.ready')
        if page.locator('#edition-language').input_value() != lang:
            raise ValueError(f'Unable to open the {lang} edition')
        if page.evaluate('[pick.bfs, pick.age]') != [2701, 11]:
            raise ValueError('Blank packs use the Basel, age 11 classroom profile')
        pdf.root_object[NameObject('/Lang')] = TextStringObject(page.locator('html').get_attribute('lang'))
        book = page.evaluate('({dossiers: editionCorpus.dossiers, portals: editionCorpus.portals})')
        expected_brand = BRANDS[lang]
        mast = page.locator('.print-mast')
        if compact(mast.locator('b').text_content()) != compact(expected_brand):
            raise ValueError(f'{lang}: expected {expected_brand} on the worksheet masthead')
        masthead = expected_brand + ' ' + mast.locator('span').text_content().strip()
        footer = page.locator('.print-foot').text_content().strip()
        if len(book['dossiers']) != 12:
            raise ValueError(f'{lang}: expected twelve cases')
        for index, case in enumerate(book['dossiers']):
            page.locator('#library-open').click()
            page.locator('.case-card').nth(index).click()
            title = case['title']
            if page.locator('#p-title').text_content() != title or '____' not in page.locator('#p-rule').text_content():
                raise ValueError(f'{lang}: missing blank worksheet for {title}')
            if page.locator('#p-story').text_content() != case['stories'][1]:
                raise ValueError(f'{lang}: the printed story uses the wrong age tier for {title}')
            route = case['research'][0]
            sources = {case['sources'][case['law_refs'][0]]['url'], route.get('url', book['portals'][route['portal']]['url'])}
            raw = PdfReader(BytesIO(page.pdf(prefer_css_page_size=True, print_background=True)))
            if len(raw.pages) != 1:
                raise ValueError(f'{lang}: {title} spans {len(raw.pages)} pages')
            pdf.add_page(raw.pages[0])
            pdf.add_outline_item(title=case['short'], page_number=index)
            checks.append((title, masthead, footer, sources))
    pdf.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
    result = BytesIO()
    pdf.write(result)
    verified = PdfReader(result)
    if verified.metadata or len(verified.pages) != len(checks):
        raise ValueError(f'{lang}: invalid output metadata or page count')
    bookmarks = [(item.title, verified.get_destination_page_number(item)) for item in verified.outline]
    if bookmarks != [(case['short'], i) for i, case in enumerate(book['dossiers'])]:
        raise ValueError(f'{lang}: a case bookmark is missing or opens the wrong page')
    for page, requirements in zip(verified.pages, checks):
        check_page(page, *requirements)
    return result.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--lang', nargs='+', choices=TITLES, default=list(TITLES))
    parser.add_argument('--copy-to', type=Path, help='also make dated copies in this directory')
    parser.add_argument('--date', type=date.fromisoformat, default=date.today())
    args = parser.parse_args()
    names = {lang: 'arbeitsblaetter.pdf' if lang == 'de' else f'arbeitsblaetter-{lang}.pdf' for lang in args.lang}
    with sync_playwright() as playwright, TemporaryDirectory(dir=PUBLIC) as staging:
        browser = playwright.chromium.launch(executable_path=os.environ.get('GERECHT_CHROMIUM') or None)
        for lang, name in names.items():
            (Path(staging) / name).write_bytes(build_pack(browser, lang))
            print(f'{lang}: 12 A4 worksheets and bookmarks verified', flush=True)
        browser.close()
        if args.copy_to:
            args.copy_to.mkdir(parents=True, exist_ok=True)
        for lang, name in names.items():
            path = PUBLIC / name
            (Path(staging) / name).replace(path)
            if args.copy_to:
                brand = BRANDS[lang].removesuffix('?').rstrip()
                (args.copy_to / f'{brand}-{TITLES[lang]}-{args.date}.pdf').write_bytes(path.read_bytes())


if __name__ == '__main__':
    main()
