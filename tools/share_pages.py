"""Write static social previews from the public subject and illustration of each Advent door."""
from html import escape
from pathlib import Path
from xml.etree import ElementTree as ET

ORIGIN = 'https://citizenlab.ch'
EDITIONS = {
    'de': ('de-CH', 'Kalender öffnen'),
    'fr': ('fr-CH', 'Ouvrir le calendrier'),
    'it': ('it-CH', 'Apri il calendario'),
    'rm': ('rm-CH', 'Avrir il chalender'),
    'en': ('en-GB', 'Open the calendar'),
}


def social_meta(url, language, card):
    image = ORIGIN + '/' + card.path.lstrip('/')
    og = {
        'type': 'website', 'site_name': 'Citizenlab', 'locale': EDITIONS[language][0].replace('-', '_'),
        'url': url, 'title': card.title, 'description': card.description, 'image': image,
        'image:type': 'image/jpeg', 'image:width': '1200', 'image:height': '630', 'image:alt': card.alt,
    }
    twitter = {
        'card': 'summary_large_image', 'title': card.title, 'description': card.description,
        'image': image, 'image:alt': card.alt,
    }
    tags = [f'<meta property="og:{key}" content="{escape(value, quote=True)}">' for key, value in og.items()]
    tags.extend(f'<meta name="twitter:{key}" content="{escape(value, quote=True)}">' for key, value in twitter.items())
    return '\n'.join(tags)


def write_share_pages(site: Path, catalog):
    """Serve crawler-readable social metadata, then take the visitor to the date-gated calendar."""
    for language, cards in catalog.items():
        tag, action = EDITIONS[language]
        for day, card in cards.items():
            if not (site / card.path.lstrip('/')).is_file():
                raise FileNotFoundError(card.path)
            route = f'/s/{language}/' + (f'{day}/' if day else '')
            target = f'/{language}/#' + (f'tuer-{day}' if day else 'kalender')
            meta = social_meta(ORIGIN + route, language, card)
            markup = f'''<!doctype html>
<html lang="{tag}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">
<title>{escape(card.title)}</title>
<meta name="description" content="{escape(card.description, quote=True)}">
<meta name="robots" content="noindex,follow">
{meta}
<meta http-equiv="refresh" content="0; url={escape(target, quote=True)}">
</head><body><h1>{escape(card.title)}</h1><p><a href="{escape(target, quote=True)}">{escape(action)}</a></p></body></html>
'''
            file = site / route.strip('/') / 'index.html'
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(markup, encoding='utf-8')
    write_search_files(site)


def write_search_files(site: Path):
    """List the canonical entry points. Numbered share cards are redirect helpers."""
    namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9'
    ET.register_namespace('', namespace)
    sitemap = ET.Element(f'{{{namespace}}}urlset')
    # The root is a multilingual language index with its own canonical URL.
    for path in ['/', *(f'/{language}/' for language in EDITIONS)]:
        entry = ET.SubElement(sitemap, f'{{{namespace}}}url')
        ET.SubElement(entry, f'{{{namespace}}}loc').text = ORIGIN + path
    ET.indent(sitemap, space='  ')
    ET.ElementTree(sitemap).write(site/'sitemap.xml', encoding='utf-8', xml_declaration=True)
    (site/'robots.txt').write_text(f'User-agent: *\nAllow: /\n\nSitemap: {ORIGIN}/sitemap.xml\n', encoding='utf-8')
