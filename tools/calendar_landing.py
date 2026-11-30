"""Publish a crawlable language gateway and five calendar pages with one shared runtime."""
from base64 import b64encode
from hashlib import sha256
from html import escape
import json
import re

from editions import BRANDS, NAMES, PICKER, WORKSHEETS

from share_pages import ORIGIN, social_meta

TAGS = {'de':'de-CH', 'fr':'fr-CH', 'it':'it-CH', 'rm':'rm-CH', 'en':'en'}
COPY = {
    'de': {
        'title':'Adventskalender zu Recht und Demokratie', 'heading':'Der Schweizer Adventskalender für kleine und grosse Fragen',
        'description':'24 Fragen zur Gerechtigkeit im Schweizer Alltag. Entdecke mit deiner Familie oder Klasse drei Sichtweisen, diskutiere eure Ideen und lies die Originalquellen.',
        'about':'Über den Kalender', 'method':'Jede Tür beginnt mit einer kurzen Geschichte. Drei Menschen sehen die Sache verschieden. Wie würdest du entscheiden? Anschliessend kannst du nachlesen, was in der Schweiz gilt.',
        'dates':'Vom 1. bis zum 24. Dezember 2026 öffnet sich nach Schweizer Zeit täglich eine Tür. Einmal geöffnete Türen bleiben auch danach zugänglich.',
        'javascript':'Aktiviere JavaScript, um die interaktiven Türen zu öffnen.',
        'sources':'Schweizer Datenquellen entdecken', 'adult':'Erwachsene', 'packs':'Alle Arbeitsblätter sind ab dem 24. Dezember 2026 als PDF verfügbar.'},
    'fr': {
        'title':'Un calendrier de l’avent pour parler de justice', 'heading':'Un calendrier suisse de l’avent pour parler de justice',
        'description':'24 questions de justice tirées de la vie quotidienne en Suisse. En famille ou en classe, découvre trois points de vue, discute de tes idées et consulte les sources.',
        'about':'À propos du calendrier', 'method':'Chaque porte s’ouvre sur une petite histoire. Trois personnes la voient différemment. Que déciderais-tu ? Tu peux ensuite consulter les sources pour découvrir ce que prévoit le droit suisse.',
        'dates':'Du 1er au 24 décembre 2026, une porte s’ouvre chaque jour, selon l’heure suisse. Les portes restent accessibles après cette date.',
        'javascript':'Active JavaScript pour ouvrir les portes interactives.',
        'sources':'Découvrir les sources de données suisses', 'adult':'Adultes', 'packs':'Les fiches de travail sont disponibles en PDF dès le 24 décembre 2026.'},
    'it': {
        'title':'Calendario dell’Avvento su diritto e democrazia', 'heading':'Un calendario svizzero dell’Avvento per discutere di giustizia',
        'description':'24 domande su ciò che è giusto nella vita quotidiana in Svizzera. In famiglia o in classe, scopri tre punti di vista, confronta le idee e consulta le fonti.',
        'about':'Come funziona il calendario', 'method':'Dietro ogni porta trovi una breve storia. Tre persone la vedono in modo diverso. Tu che cosa decideresti? Puoi poi leggere le fonti e scoprire che cosa prevede il diritto svizzero.',
        'dates':'Dal 1° al 24 dicembre 2026 si apre una porta al giorno, secondo l’ora svizzera. Le porte già aperte restano accessibili anche dopo questa data.',
        'javascript':'Attiva JavaScript per aprire le porte interattive.',
        'sources':'Esplora le fonti di dati svizzere', 'adult':'Adulti', 'packs':'Le schede di lavoro sono disponibili in PDF dal 24 dicembre 2026.'},
    'rm': {
        'title':'Chalender d’advent davart il dretg e la democrazia', 'heading':'In chalender d’advent svizzer per discutar da giustia',
        'description':'24 dumondas davart quai ch’è gist en la vita da mintgadi en Svizra. En famiglia u en classa pos ti scuvrir trais puntgs da vista, discutar tias ideas e leger las funtaunas.',
        'about':'Davart il chalender', 'method':'Davos mintga porta chattas ti in’istorgia curta. Trais persunas vesan la chaussa differentamain. Co decidessas ti? Suenter pos ti leger las funtaunas e scuvrir tge che vala en Svizra.',
        'dates':'Dal 1. fin ils 24 da december 2026 s’avra mintga di ina porta tenor l’ura svizra. Las portas avertas restan accessiblas er suenter.',
        'javascript':'Activescha JavaScript per avrir las portas interactivas.',
        'sources':'Scuvrir funtaunas da datas svizras', 'adult':'Creschids', 'packs':'Ils fegls da lavur stattan a disposiziun sco PDF a partir dals 24 da december 2026.'},
    'en': {
        'title':'A Swiss Advent calendar about justice and democracy', 'heading':'A Swiss Advent calendar about what is fair',
        'description':'Explore 24 questions about fairness in everyday Swiss life. Read three perspectives with your family or class, discuss what you would do and check the original sources.',
        'about':'About the calendar', 'method':'Each door opens with a short story. Three people see it differently. What would you decide? You can then read the original sources to see how the issue is handled in Switzerland.',
        'dates':'One door opens each day from 1 to 24 December 2026, on Swiss time. Once a door has opened, you can return to it throughout the year.',
        'javascript':'Enable JavaScript to open the interactive doors.',
        'sources':'Explore Swiss data sources', 'adult':'Adults', 'packs':'The worksheets are available as PDFs from 24 December 2026.'},
}

# No scripts or date-dependent study material belong in the visible discovery text.
STYLE = '''
.calendar-discovery{max-width:68rem;margin:clamp(1rem,3vw,3rem) auto;padding:0 clamp(1rem,4vw,3rem);color:#183d33;line-height:1.55;overflow-wrap:anywhere}
.calendar-discovery h1{max-width:24ch;font:400 clamp(2.1rem,5vw,4.3rem)/1.06 Hedvig,Georgia,serif;letter-spacing:-.04em;margin:0 0 1rem}
.calendar-discovery p{max-width:64ch;margin:.65rem 0}
.calendar-discovery a{color:#174e41;text-decoration:underline;text-underline-offset:.18em}
.calendar-discovery :is(summary,a):focus-visible{outline:3px solid #a03924;outline-offset:3px}
.calendar-discovery summary{min-height:44px;cursor:pointer;padding:.55rem 0;font-weight:650;color:#23473c}
.calendar-discovery nav{display:flex;flex-wrap:wrap;align-items:center;gap:.2rem 1rem;margin:.4rem 0}
.calendar-discovery nav a{padding:.45rem 0;min-height:44px}
.calendar-discovery ul{padding-inline-start:1.25rem}
.calendar-discovery li{margin:.5rem 0}.calendar-discovery li p{margin:0}
.calendar-discovery .worksheet-links{display:flex;flex-wrap:wrap;gap:.5rem 1rem}
html[data-view] .calendar-discovery{max-width:none;margin:0 auto 1rem;width:min(100%,79rem);padding:0 clamp(1rem,4vw,3rem);font-size:.91rem}
html[data-view] .calendar-discovery h1,html[data-view]:not([data-view=calendar]) .calendar-discovery{display:none}
@media print{.calendar-discovery{display:none!important}}
'''


def route(lang):
    return f'/{lang}/' if lang else '/'


def alternate_links():
    return '\n'.join(f'<link rel="alternate" hreflang="{lang or "x-default"}" href="{ORIGIN}{route(lang)}">'
                     for lang in (*NAMES, None))


def title(lang):
    return f'{BRANDS[lang]} {COPY[lang]["title"]} | Citizenlab'


def language_links(lang):
    links = []
    for code, label in NAMES.items():
        current = ' aria-current="page"' if code == lang else ''
        links.append(f'<a lang="{TAGS[code]}" hreflang="{code}" href="{route(code)}"{current}>{escape(label)}</a>')
    return f'<nav aria-label="{escape(PICKER[lang])}">{" ".join(links)}</nav>'


def worksheets(lang):
    copy = COPY[lang]
    base = 'arbeitsblaetter' + ('' if lang == 'de' else '-' + lang)
    editions = [('4–7','-4-7'), ('8–9','-8-9'), ('10–12',''), ('13–15','-13-15'),
                ('16–18','-16-18'), (copy['adult'],'-adult')]
    links = [f'<a href="https://citizenlab-voice.jonashertner.workers.dev/api/calendar/worksheets/{base}{suffix}.pdf">{label}</a>'
             for label,suffix in editions]
    return f'<details><summary>{WORKSHEETS[lang]} (PDF)</summary><p>{escape(copy["packs"])}</p><div class="worksheet-links">{" ".join(links)}</div></details>'


def discovery(lang):
    if lang is None:
        entries = []
        for code in NAMES:
            copy = COPY[code]
            entries.append(f'<li lang="{TAGS[code]}"><a href="{route(code)}" hreflang="{code}">{NAMES[code]} · '
                           f'{escape(BRANDS[code])}</a><p>{escape(copy["description"])}</p></li>')
        return ('<section class="calendar-discovery" id="calendar-discovery" role="main" aria-labelledby="discovery-heading"><h1 id="discovery-heading">Citizenlab</h1>'
                '<details open><summary>Deutsch · Français · Italiano · Rumantsch · English</summary>'
                '<ul>' + ''.join(entries) + '</ul></details></section>')
    copy = COPY[lang]
    return f'''<section id="calendar-discovery" class="calendar-discovery" lang="{TAGS[lang]}" role="main" aria-labelledby="discovery-heading">
<h1 id="discovery-heading">{escape(copy['heading'])}</h1><details open><summary>{escape(copy['about'])}</summary>
<p>{escape(copy['description'])}</p><p>{escape(copy['method'])}</p><p>{escape(copy['dates'])}</p>
<p><a href="https://rnckp.github.io/awesome-ogd-switzerland/">{escape(copy['sources'])}</a></p>
{language_links(lang)}<noscript><p>{escape(copy['javascript'])}</p>{worksheets(lang)}</noscript>
</details></section>'''


def save_asset(directory, suffix, contents):
    data = contents.encode('utf-8')
    digest = sha256(data).digest()
    name = f'calendar.{digest.hex()[:20]}.{suffix}'
    (directory / name).write_bytes(data)
    return '/assets/' + name, 'sha256-' + b64encode(digest).decode('ascii')


def write_landings(site, template, css, program, data, student_css, licences, policy, board_sheets, catalog):
    public = site / 'assets'
    board_style = ('@media screen { :root {'
                   f'--board-first:url({board_sheets["first"]}); --board-stories:url({board_sheets["stories"]});'
                   '} #calendar-doors .door-picture {'
                   f'--advent-first:url({board_sheets["first"]}); --advent-stories:url({board_sheets["stories"]});'
                   '} }')
    style_url, style_hash = save_asset(public, 'css', '\n'.join((css, STYLE, board_style)))
    faces = re.findall(r'@font-face\s*\{[^}]+\}', css)
    export_fonts = json.dumps({'faces': faces, 'licence': licences}, ensure_ascii=False)
    js_url, js_hash = save_asset(public, 'js', 'const publishedCalendarData = ' + data +
                                 ';\nconst publishedExportFonts = ' + export_fonts + ';\n' + program)
    templates = {}
    for match in re.finditer(r'<template id="edition-(de|fr|it|rm|en)"[^>]*>.*?</template>',template,re.S):
        lang = match.group(1)
        templates[lang] = match.group().replace('<template ',f'<template data-calendar-title="{escape(title(lang))}" ',1)
    if list(templates) != list(NAMES):
        raise ValueError('Incomplete localized calendar templates')
    icon = re.search(r'<link\s+rel="icon".*?/>',template,re.S).group()
    common_links = alternate_links()
    csp = policy(f"'{js_hash}'", "'self'", "'self'")
    # The root is a real language index before hydration. Explicit language paths always retain their own edition.
    for lang in (None, *NAMES):
        active = lang or 'de'
        page_title = title(lang) if lang else 'Citizenlab | Schweizer Adventskalender in fünf Sprachen'
        desc = COPY[active]['description'] if lang else 'Ein Schweizer Adventskalender in Deutsch, Französisch, Italienisch, Rumantsch Grischun und Englisch. Wähle die Sprache für deine Familie oder Klasse.'
        loc = TAGS[active]
        canonical = ORIGIN + route(lang)
        path_attr = f' data-calendar-language="{lang}"' if lang else ''
        body_templates = templates[lang] if lang else '\n'.join(templates.values())
        meta = social_meta(canonical, active, catalog[active][0])
        page = f'''<!doctype html>
<html lang="{loc}"{path_attr}><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="{escape(csp,quote=True)}">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light">
<title>{escape(page_title)}</title><meta name="description" content="{escape(desc)}">
<link rel="canonical" href="{canonical}">
{common_links}
{meta}
{icon}<link rel="stylesheet" href="{style_url}" integrity="{style_hash}">
<script defer src="{js_url}" integrity="{js_hash}"></script>
</head><body>{discovery(lang)}
{body_templates}<script type="text/plain" id="student-styles">{student_css}</script>
</body></html>'''
        dest = site / (lang or '')
        dest.mkdir(exist_ok=True)
        (dest / 'index.html').write_text(page,encoding='utf-8')
