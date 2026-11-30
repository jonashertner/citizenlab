"""Age-specific classroom editions use 19 as the public adult-profile identifier."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AUDIENCES = json.loads((ROOT/'data/advent-audiences.json').read_text())
ILLUSTRATIONS = json.loads((ROOT/'data/advent-illustrations.json').read_text())
AGE_LABELS = {
    'de': ('Gemeinsam entdecken', 'Eine erwachsene Person kann vorlesen. Du kannst zeigen, erzählen und deine Meinung ändern.', 'Erwachsene', 'Prüfe Interessen, Belege und den stärksten Einwand gegen deine Regel.'),
    'fr': ('Découvrir ensemble', 'Un adulte peut lire. Tu peux montrer ton choix, raconter et changer d’avis.', 'Adultes', 'Examinez les intérêts, les preuves et l’objection la plus forte à votre règle.'),
    'it': ('Scoprire insieme', 'Un adulto può leggere. Puoi indicare, raccontare e cambiare idea.', 'Adulti', 'Esamina gli interessi, le prove e l’obiezione più forte alla tua regola.'),
    'rm': ('Scuvrir ensemen', 'Ina persuna creschida po preleger. Ti pos mussar, raquintar e midar tia opiniun.', 'Creschids', 'Examina ils interess, las cumprovas e la pli ferma objecziun cunter tia regla.'),
    'en': ('Discover together', 'A grown-up can read. You can point, tell your story and change your mind.', 'Adults', 'Examine the competing interests, evidence and strongest objection to your rule.'),
}


def attach_audiences(book, language):
    preschool, help_text, adult, challenge = AGE_LABELS[language]
    book['calendar_image_alt'] = ILLUSTRATIONS['village'][language]
    book['audiences'] = [
        dict(cycle='4–7', headline=preschool, summary=help_text, norm='', olc_url=''),
        dict(cycle=adult, headline=adult, summary=challenge, norm='', olc_url=''),
    ]
    for case in book['dossiers']:
        case.update(AUDIENCES[language][case['slug']])
        painting = ILLUSTRATIONS[case['slug']]
        case['image_alt'] = painting[language]
        if painting.get('landscape'):
            case['landscape_art'] = True
        case['caption'] = painting['caption'][language]
        if not all(case.get(k) for k in ('read_aloud', 'adult_angle', 'early_choices')):
            raise ValueError(f"Incomplete age adaptations for {language}/{case['slug']}")


def reading_versions(case):
    return [*case['stories'], case['read_aloud'], case['stories'][3] + ' ' + case['adult_angle']]
