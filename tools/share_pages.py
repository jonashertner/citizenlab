"""Write static social previews from the public subject and illustration of each Advent door."""
from html import escape
from pathlib import Path
from urllib.parse import quote

from editions import BRANDS

ORIGIN = 'https://citizenlab.ch'
# Only general calendar copy belongs in these permanently public pages.
COPY = {
    'de': ('de-CH', 'Adventskalender 2026', 'Tür', '24 Fragen aus dem Alltag für Kinder und Erwachsene. Vom 1. bis 24. Dezember öffnet sich jeden Tag eine Tür.', 'Kalender öffnen'),
    'fr': ('fr-CH', 'Calendrier de l’avent 2026', 'Porte', '24 questions de la vie quotidienne pour les enfants et les adultes. Du 1er au 24 décembre, une porte s’ouvre chaque jour.', 'Ouvrir le calendrier'),
    'it': ('it-CH', 'Calendario dell’Avvento 2026', 'Porta', '24 domande sulla vita di tutti i giorni per bambini e adulti. Dal 1° al 24 dicembre si apre una porta al giorno.', 'Apri il calendario'),
    'rm': ('rm-CH', 'Chalender d’advent 2026', 'Porta', '24 dumondas dal mintgadi per uffants e creschids. Dal 1. fin ils 24 da december s’avra mintga di ina porta.', 'Avrir il chalender'),
    'en': ('en-GB', 'Advent calendar 2026', 'Door', '24 questions from everyday life for children and adults. A door opens each day from 1 to 24 December.', 'Open calendar'),
}


def write_page(site, language, day, subject, picture, alt):
    tag, calendar, door, description, action = COPY[language]
    route = f'/s/{language}/' + (f'{day}/' if day else '')
    target = f'/?lang={language}#' + (f'tuer-{day}' if day else 'kalender')
    title = f'{door} {day} · {subject} | {BRANDS[language]}' if day else f'{BRANDS[language]} · {calendar}'
    image = ORIGIN + '/' + picture
    locale = tag.replace('-', '_')
    og = {
        'type': 'website', 'site_name': 'Citizenlab', 'locale': locale, 'url': ORIGIN + route,
        'title': title, 'description': description, 'image': image,
        'image:type': 'image/webp' if day else 'image/jpeg', 'image:alt': alt,
    }
    if not day:
        og.update({'image:width': '1200', 'image:height': '630'})
    twitter = {
        'card': 'summary_large_image', 'title': title, 'description': description,
        'image': image, 'image:alt': alt,
    }
    tags = [f'<meta property="og:{key}" content="{escape(value, quote=True)}">' for key, value in og.items()]
    tags.extend(f'<meta name="twitter:{key}" content="{escape(value, quote=True)}">' for key, value in twitter.items())
    meta = '\n'.join(tags)
    markup = f'''<!doctype html>
<html lang="{tag}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'">
<title>{escape(title)}</title>
<meta name="description" content="{escape(description, quote=True)}">
<link rel="canonical" href="{ORIGIN}{route}">
{meta}
<meta http-equiv="refresh" content="0; url={escape(target, quote=True)}">
</head><body><h1>{escape(title)}</h1><p><a href="{escape(target, quote=True)}">{escape(action)}</a></p></body></html>
'''
    file = site / route.strip('/') / 'index.html'
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(markup, encoding='utf-8')


def write_share_pages(site: Path, books: dict):
    """Create 5 calendar and 120 numbered previews, independently of the release clock."""
    for language, book in books.items():
        write_page(site, language, None, '', 'kalender.jpg', book['calendar_image_alt'])
        for day, case in enumerate(book['dossiers'], 1):
            slug = case['slug']
            path = Path('illustrations', slug + '.webp')
            if not (site / path).is_file():
                raise FileNotFoundError(f'Missing social preview image {path}')
            write_page(site, language, day, case['short'], quote(path.as_posix()), case['image_alt'])
