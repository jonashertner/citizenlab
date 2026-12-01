"""Assemble the short calendar visits from their own editorial content."""
import json
from pathlib import Path
from urllib.parse import urlsplit

DATA = Path(__file__).resolve().parents[1] / 'data'

# Source references and the chosen research activity for each classroom topic.
# Indices address the translated lists in the same dossier.
DOOR_REFERENCES = {
    'pausenplatz': ((5, 1), 0), 'stimmrecht16': ((0, 1), 0),
    'bussen': ((0, 2), 0), 'schulzeitung': ((), 0),
    'velokamera': ((), 0), 'haltestelle': ((1, 2), 0),
    'ferienjob': ((0, 2), 0), 'einbuergerung': ((1, 2), 0),
    'restwasser': ((0, 2), 0), 'schulzirkus': ((), 0),
    'wasserqualitaet': ((0, 1), 0), 'lehrstellenfilter': ((0, 1), 1),
    'fundsache': ((0, 1), 0), 'waldbeeren': ((0, 1), 1),
    'sankt-galler-globus': ((), 0), 'spielstrasse': ((), 0),
    'biberweg': ((), 0), 'elektrosammlung': ((0, 1), 1),
    'buecherfrist': ((0, 1), 0), 'torentscheid': ((), 0),
    'veloplatz': ((0, 1), 0), 'schulausflug': ((1,), 0),
    'strassenname': ((0, 1), 1), 'offener-tisch': ((0, 1), 1),
}

def door_editions(books):
    briefs = json.loads((DATA / 'advent-briefs.json').read_text())
    rulings = json.loads((DATA / 'advent-rulings.json').read_text())
    details = json.loads((DATA / 'advent-details.json').read_text())
    voices = json.loads((DATA / 'advent-voices.json').read_text())
    trails = json.loads((DATA / 'advent-source-trails.json').read_text())
    for lang, book in books.items():
        cases = book['dossiers']
        slugs = {case['slug'] for case in cases}
        if set(briefs[lang]) != slugs or set(voices[lang]) != slugs or set(trails[lang]) != slugs or set(DOOR_REFERENCES) != slugs:
            raise ValueError(f'Incomplete calendar in {lang}')
        for case in cases:
            slug = case['slug']
            indices, activity = DOOR_REFERENCES[slug]
            fields = briefs[lang][slug]
            people = voices[lang][slug]
            expected = {'door_question', 'quick_opening', 'door_law', 'door_discussion', 'door_reflect', 'door_young'}
            if not indices:
                expected |= {'door_sources'}
            if (set(fields) != expected or not all(fields.values())
                    or len(people) != 3 or len({person['name'] for person in people}) != 3
                    or not all(person['line'] for person in people)):
                raise ValueError(f'Incomplete door {lang}/{slug}')
            case.update(fields, door_voices=people, door_detail=details[lang][slug])
            if indices:
                case['door_sources'] = [case['sources'][i] for i in indices]
            if not all(item.get('label') and urlsplit(item['url']).scheme == 'https' for item in case['door_sources']):
                raise ValueError(f'Invalid original source in {lang}/{slug}')
            if slug in rulings:
                ruling = next(s for s in case['sources'] if urlsplit(s['url']).hostname in ('www.bger.ch', 'search.bger.ch', 'relevancy.bger.ch'))
                case['door_ruling'] = dict(ruling, summary=rulings[slug][lang])
                full_text = next(s for s in case['sources'] if urlsplit(s['url']).hostname == 'mcp.opencaselaw.ch')
                case['door_sources'].append(full_text)
            trail = trails[lang][slug]
            target = trail['source']
            has_source = ('door_ruling' in case if target == 'ruling' else
                          type(target) is int and 0 <= target < len(case['door_sources']))
            if not has_source or not all(isinstance(trail[k], str) and trail[k].strip() for k in ('detail', 'question')):
                raise ValueError(f'Incomplete source exploration in {lang}/{slug}')
            case['door_source_trail'] = trail
            exercise = case['research'][activity]
            portal = book['portals'][exercise['portal']]
            collection = book['collections'][portal['catalog']]
            case['door_explore'] = {
                'label': exercise['label'], 'url': exercise.get('url') or portal['url'],
                'action': exercise['first_step'], 'task': exercise['task'],
                'publisher': portal['label'],
                'collection': {'label': collection['short'], 'url': collection['url']},
            }
    return books
