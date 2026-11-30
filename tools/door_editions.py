"""Assemble the short calendar visits from their own editorial content."""
import json
from pathlib import Path
from urllib.parse import urlsplit

DATA = Path(__file__).resolve().parents[1] / 'data'

# Links index the common source list so language-specific URLs remain intact.
SOURCE_INDICES = (
    (5, 1), (0, 1), (0, 2), (2, 1), (0, 3), (1, 2), (0, 2), (1, 2),
    (0, 2), (1, 0), (0, 1), (0, 1), (0, 1), (0, 1), (0, 1), (0, 1),
    (0, 1), (0, 1), (0, 1), (0, 1), (0, 1), (1,), (0, 1), (0, 1),
)

def door_editions(books):
    briefs = json.loads((DATA / 'advent-briefs.json').read_text())
    rulings = json.loads((DATA / 'advent-rulings.json').read_text())
    details = json.loads((DATA / 'advent-details.json').read_text())
    voices = json.loads((DATA / 'advent-voices.json').read_text())
    for lang, book in books.items():
        cases = book['dossiers']
        slugs = {case['slug'] for case in cases}
        if set(briefs[lang]) != slugs or set(voices[lang]) != slugs or len(cases) != len(SOURCE_INDICES):
            raise ValueError(f'Incomplete calendar in {lang}')
        for case, indices in zip(cases, SOURCE_INDICES):
            slug = case['slug']
            fields = briefs[lang][slug]
            people = voices[lang][slug]
            if (set(fields) != {'door_question', 'quick_opening', 'door_law'} or not all(fields.values())
                    or len(people) != 3 or len({person['name'] for person in people}) != 3
                    or not all(person['line'] for person in people)):
                raise ValueError(f'Incomplete door {lang}/{slug}')
            case.update(fields, door_voices=people, door_detail=details[lang][slug])
            if slug in rulings:
                ruling = next(s for s in case['sources'] if urlsplit(s['url']).hostname in ('www.bger.ch', 'search.bger.ch'))
                case['door_ruling'] = dict(ruling, summary=rulings[slug][lang])
            sources = [case['sources'][i] for i in indices]
            urls = {s['url'] for s in sources}
            portals = book['portals']
            for exercise in case['research']:
                url = exercise.get('url') or portals[exercise['portal']]['url']
                if url not in urls:
                    sources.append({'url': url, 'label': exercise['label']})
                    break
            case['door_sources'] = sources
    return books
