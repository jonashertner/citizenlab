"""Build the five teaching editions from shared classroom facts and translations."""
from copy import deepcopy
import html
import json
import re
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
from audiences import attach_audiences
from localize_ui import MARKED, EXPRESSION, SLOT, translate_markup

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / 'ui/locales'
BRANDS = json.loads((ROOT/'ui/brands.json').read_text())
NAMES = {'de': 'Deutsch', 'fr': 'Français', 'it': 'Italiano', 'rm': 'Rumantsch', 'en': 'English'}
PICKER = {
    'de': 'Sprache wählen', 'fr': 'Choisir la langue', 'it': 'Scegli la lingua',
    'rm': 'Tscherner la lingua', 'en': 'Choose language',
}
WORKSHEETS = {
    'de': 'Arbeitsblätter', 'fr': 'Fiches de travail', 'it': 'Schede di lavoro',
    'rm': 'Fegls da lavur', 'en': 'Worksheets',
}


SOURCE_NOTE = {
    'de': 'Ein Sprachkürzel zeigt, in welcher Sprache sich eine anderssprachige Quelle öffnet.',
    'fr': 'Un sigle indique la langue du document quand la source s’ouvre dans une autre langue.',
    'it': 'Se una fonte si apre in un’altra lingua, la sigla indica la lingua del documento.',
    'rm': 'Ina scursanida sper il link inditgescha sche la funtauna s’avra en in’autra lingua. Per las leschas federalas fan las versiuns tudestga, franzosa e taliana fe.',
    'en': 'A language code beside a link tells you when a source opens in another language. English translations on Fedlex are for information. The German, French and Italian versions are authoritative.',
}


SHARED_FIELDS = {'slug', 'format', 'kind', 'url', 'ocl_url', 'olc_url', 'repo', 'revision',
                 'catalog', 'portal', 'code', 'previous_code', 'left', 'right'}


def merge(base, overlay, path=()):
    """An omitted field or null list entry inherits the shared master value."""
    if overlay is None:
        return deepcopy(base)
    if isinstance(base, dict):
        if not isinstance(overlay, dict) or overlay.keys() - base.keys():
            raise ValueError('Unknown curriculum field')
        return {k: merge(v, overlay.get(k), (*path, k)) for k, v in base.items()}
    if isinstance(base, list):
        if not isinstance(overlay, list) or len(overlay) != len(base):
            raise ValueError('Translated list has a different length')
        return [merge(v, t, path) for v, t in zip(base, overlay)]
    if not isinstance(base, str) or not isinstance(overlay, str) or not overlay.strip():
        raise ValueError(f'Invalid translation of {base!r}')
    if (path[-1] in SHARED_FIELDS or path[-2:] == ('fields', 'name')) and base != overlay:
        raise ValueError(f'Translation changed a shared identifier or source at {".".join(path)}')
    return overlay


def editions(master):
    published = json.loads((ROOT/'data/fedlex-languages.json').read_text())
    source_editions = json.loads((ROOT/'data/source-editions.json').read_text())

    def primary(url, lang):
        parts = urlsplit(url)
        act = parts.path.rpartition('/')[0]
        if parts.hostname == 'www.fedlex.admin.ch' and act in published and lang in published[act]['languages']:
            return urlunsplit(parts._replace(path=f'{act}/{lang}'))
        return source_editions.get(url, {}).get(lang, url)

    books = {}
    for lang in NAMES:
        if lang == 'de':
            books[lang] = deepcopy(master)
            attach_audiences(books[lang], lang)
            continue
        book = merge(master, json.loads((LOCALES/f'{lang}.json').read_text()))
        for age in book['ages']:
            age['olc_url'] = primary(age['olc_url'], lang)
        for case in book['dossiers']:
            for source in [*case['sources'], case['politics']['source']]:
                source['url'] = primary(source['url'], lang)
            for exercise in case['research']:
                url = exercise.get('url', '')
                if urlsplit(url).hostname == 'www.fedlex.admin.ch':
                    exercise['url'] = primary(url, lang)
        attach_audiences(book, lang)
        books[lang] = book
    return books


def picker(lang, control_id):
    entries = []
    for code, name in NAMES.items():
        selected = ' selected' if code == lang else ''
        entries.append(f'<option value="{code}" lang="{code}"{selected}>{name}</option>')
    options = ''.join(entries)
    return ('<label class="language-picker"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>'
            '<ellipse cx="12" cy="12" rx="4.2" ry="9"/><path d="M3 12h18"/></svg>'
            f'<select id="{control_id}" data-edition-picker aria-label="{PICKER[lang]}">{options}</select></label>')


def translated_interface(template, program):
    """One executable for all five languages. Interpolate original expressions as plain text."""
    dictionaries = {lang: json.loads((LOCALES/f'interface-{lang}.json').read_text()) for lang in NAMES if lang!='de'}
    messages = {lang: [] for lang in NAMES}

    def message(match):
        raw = match[1]
        values = []

        def numbered(expr):
            values.append(expr[1])
            return '{' + str(len(values) - 1) + '}'

        source = json.loads(raw) if raw.startswith('"') else EXPRESSION.sub(numbered, raw[1:-1])
        key = source.strip()
        index = len(messages['de'])
        for lang in NAMES:
            target = source if lang=='de' else source.replace(key, dictionaries[lang][key], 1)
            if sorted(map(int,SLOT.findall(target))) != list(range(len(values))):
                raise ValueError(f'{lang}: misplaced placeholder in {key}')
            messages[lang].append(target.replace('GERECHT?', BRANDS[lang]))
        return 'editionText(' + ', '.join([str(index), *values]) + ')'

    program = MARKED.sub(message, program)
    if re.search(r'\buiText\s*\(', program):
        raise ValueError('An interface message must use a literal string or template')
    delimiter = '<script type="text/plain" id="student-styles">'
    templates = []
    for lang in NAMES:
        page = template if lang == 'de' else translate_markup(template, dictionaries[lang])
        brand = BRANDS[lang]
        stem = brand[:-1].rstrip()
        punctuation = brand[len(stem):]
        page = (page.replace('GERECHT?', brand).replace('aria-label="Gerecht? ', f'aria-label="{brand} ')
                    .replace('__BRAND_STEM__', stem).replace('__BRAND_PUNCT__', punctuation))
        title = html.escape(html.unescape(re.search(r'<title>(.*?)</title>',page).group(1)),quote=True)
        body = page.split('<body>',1)[1].split(delimiter,1)[0].replace('<!--__LANG_PICKER__-->', picker(lang, 'edition-language'))
        body = body.replace('<!--__MENU_LANGUAGE__-->', picker(lang, 'menu-language'))
        body = body.replace('<!--__SOURCE_LANGUAGE_NOTE__-->', '<p class="source-language-note">' + html.escape(SOURCE_NOTE[lang]) + '</p>')
        if lang != 'de':
            body = body.replace('citizenlab.ch/arbeitsblaetter.pdf',f'citizenlab.ch/arbeitsblaetter-{lang}.pdf')
        templates.append(f'<template id="edition-{lang}" data-title="{title}" data-brand="{html.escape(brand, quote=True)}">{body}</template>')
    body = template.split('<body>',1)[1].split(delimiter,1)[0]
    book_adults = {'de':'Erwachsene', 'fr':'Adultes', 'it':'Adulti', 'rm':'Creschids', 'en':'Adults'}
    links = []
    for lang, name in NAMES.items():
        base = 'arbeitsblaetter' if lang == 'de' else f'arbeitsblaetter-{lang}'
        tiers = [('4–7', '-4-7'), ('8–9', '-8-9'), ('10–12', ''), ('13–15', '-13-15'), ('16–18', '-16-18'), (book_adults[lang], '-adult')]
        downloads = ' · '.join(f'<a href="https://citizenlab-voice.jonashertner.workers.dev/api/calendar/worksheets/{base}{suffix}.pdf">{label}</a>' for label, suffix in tiers)
        links.append(f'<li lang="{lang}">{BRANDS[lang]} · {name} · {WORKSHEETS[lang]} (PDF): {downloads}</li>')
    fallback = '<noscript><main class="wrap"><h1>Citizenlab</h1><ul>' + ''.join(links) + '</ul></main></noscript>'
    all_bodies = '\n' + fallback + '\n' + '\n'.join(templates) + '\n'
    return template.replace(body, all_bodies), program, messages
