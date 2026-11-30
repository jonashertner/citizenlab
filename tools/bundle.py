"""Build native curriculum tables and a fully standalone HTML from the same sources."""
import base64
import csv
import hashlib
import json
import re
import sys
from pathlib import Path
from audiences import attach_audiences, reading_versions
from editions import editions, translated_interface
from door_editions import door_editions

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'ui'
DATA = ROOT / 'data'
BUILD = ROOT / 'build'
ILLUSTRATIONS = ROOT / 'public/illustrations'


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def c_string(value, limit):
    if len(value.encode()) >= limit:
        raise ValueError(f'Content exceeds native record width {limit}: {value[:60]}')
    return json.dumps(value, ensure_ascii=False)


def native(content):
    out = ['/* Generated from data/labor.json. */', 'static const age_milestone_t lesson_ages[MAX_AGES] = {']
    assert [a['age'] for a in content['ages']] == list(range(9, 19))
    for age in content['ages']:
        # The request supplies the exact age, including separate ages 8 and 9.
        out.append('    {' + c_string(compact({k:v for k,v in age.items() if k!='age'}), 1024) + '},')
    out.extend(['};', 'static const dossier_record_t lesson_dossiers[MAX_DOSSIERS] = {'])
    assert len(content['dossiers']) == 24
    attach_audiences(content, 'de')
    for dossier in content['dossiers']:
        plain = {k: v for k,v in dossier.items() if k!='stories'}
        assert len(dossier['stories']) == 4
        shared = c_string(compact(plain), 12288)
        stories = ',\n        '.join(c_string(compact(story), 4096) for story in dossier['stories'])
        out.append('    {.title = ' + c_string(dossier['title'], 112) +
                   ', .lesson = {.shared = ' + shared + ', .stories = {\n        ' + stories + '\n    }}},')
    (BUILD / 'content.h').write_text('\n'.join(out+['};','']), encoding='utf-8')


def native_editions(content):
    books = editions(content)
    out = ['/* Localised classroom records; numeric and census data remain in the mmap. */',
           'static const struct { const char *ages[12], *titles[MAX_DOSSIERS], *tiers[MAX_DOSSIERS][6]; } translated[] = {']
    for lang, book in books.items():
        ages = [c_string(compact({k:v for k,v in a.items() if k!='age'}), 1500) for a in [*book['ages'],*book['audiences']]]
        titles = [c_string(d['title'],256) for d in book['dossiers']]
        rows = []
        for d in book['dossiers']:
            shared = {k:v for k,v in d.items() if k!='stories'}
            rows.append('{' + ','.join(c_string(compact(dict(shared,story=t)),16000) for t in reading_versions(d)) + '}')
        out.append('{{' + ','.join(ages) + '},{' + ','.join(titles) + '},{' + ',\n'.join(rows) + '}},')
    out.append('};')
    # The native and public services use the same reviewable case and debate instructions.
    method, cards = debate_cards(books)
    out.append('static const char *const debate_payload[][MAX_DOSSIERS] = {')
    for cases in cards.values():
        row = []
        for case in cases:
            body = {'expires_after': {'anchor': 'created_at', 'seconds': 60}, 'session': {
                'type': 'realtime', 'model': 'gpt-realtime', 'audio': {'output': {'voice': 'marin'}},
                'instructions': method + '\n' + case}}
            row.append(c_string(compact(body), 12000))
        out.append('{' + ',\n'.join(row) + '},')
    out.append('};')
    (BUILD/'editions.h').write_text('\n'.join(out + ['']), encoding='utf-8')


def debate_cards(books):
    method = (DATA/'debate-coach.txt').read_text().strip()
    languages = {'de':'Schweizer Hochdeutsch', 'fr':'Französisch', 'it':'Italienisch',
                 'rm':'Rumantsch Grischun', 'en':'Englisch'}
    labels = {
        'de': ('Gedankenexperiment', 'Rechtlicher Vergleich', 'Originalquelle'),
        'fr': ('Expérience de pensée', 'Repère juridique', 'Source originale'),
        'it': ('Esperimento mentale', 'Confronto con il diritto', 'Fonte originale'),
        'rm': ('Experiment da patratg', 'Cumparegliaziun cun il dretg', 'Funtauna originala'),
        'en': ('Thought experiment', 'Legal comparison', 'Original source'),
    }
    cards = {}
    for lang, book in books.items():
        cases = []
        experiment_label, law_label, source_label = labels[lang]
        for d in book['dossiers']:
            experiment = d['thought']
            source = d['sources'][d['law_refs'][0]]
            if d.get('options'):
                choices = ' / '.join(d['options'])
            elif d['format'] == 'budget':
                choices = f"CHF {1000 * d['slider_min']}–{1000 * d['slider_max']} (1 = CHF 1000)"
            else:
                choices = f"{d['slider_min']}–{d['slider_max']}{d['unit']}"
            cases.append('\n'.join([
                f"Sprich auf {languages[lang]}. Fall «{d['title']}».",
                d['stories'][3], d['slider_label'] + " (" + choices + ")",
                f"{experiment_label}: {experiment['shared']} A: {experiment['a']} B: {experiment['b']}",
                f"{law_label}: {d['feynman']}",
                f"{source_label}: {source['label']} ({source['url']})"
            ]))
        cards[lang] = cases
    return method, cards


def debate_export(content):
    method, cases = debate_cards(editions(content))
    (ROOT/'cloud/debate.json').write_text(json.dumps({'method':method, 'cases':cases},
                                                    ensure_ascii=False, indent=2)+'\n')


def voice_titles(content):
    titles = {lang:[d['title'] for d in book['dossiers']] for lang,book in editions(content).items()}
    (ROOT/'cloud'/'titles.json').write_text(json.dumps(titles, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def asset(file, mime, directory=None):
    source = UI / file
    data = source.read_bytes()
    if directory is None:
        return 'data:' + mime + ';base64,' + base64.b64encode(data).decode('ascii')
    digest = hashlib.sha256(data).hexdigest()[:20]
    name = f'{source.stem}.{digest}{source.suffix}'
    (directory / name).write_bytes(data)
    return f'/assets/{name}'


def research_guide(content, lang, labels):
    collections = content['collections']
    portals = content['portals']

    def link(label, url):
        return f'[{label}]({url})'

    def item(entry):
        portal = portals[entry['portal']]
        catalog = collections[portal['catalog']]
        target = link(entry['label'], entry.get('url', portal['url']))
        via = link(portal['label'], portal['url']) if 'url' in entry else portal['label']
        description = f"- **{target}** {entry['task']} {via} · {link(catalog['short'], catalog['url'])}"
        if entry['first_step'] != entry['task']:
            description += f"\n  - {labels[4]} · {entry['first_step']}"
        return description

    lines = [f'# {labels[0]}', '', labels[1], '', f'## {labels[9]}', '',
             *[f'- {tip}' for tip in [labels[17], *labels[10:14], labels[18]]], '', f'### {labels[14]}', '', labels[15], '', labels[16], '',
             f'## {labels[2]}', '']
    for catalog in collections.values():
        snapshot = f"https://github.com/rnckp/{catalog['repo']}/blob/{catalog['revision']}/README.md"
        lines.append(f"- **{link(catalog['label'], catalog['url'])}** {catalog['about']} {link(labels[3], snapshot)}")
    for case in content['dossiers']:
        lines.extend(['', f"## {case['short']}", '', case['title'], '', f'### {labels[5]}', ''])
        sources = [s for s in case['sources'] if 'kind' not in s]
        if case['politics']['source']['url'] not in {s['url'] for s in sources}:
            sources.append(case['politics']['source'])
        lines.extend('- ' + link(s['label'], s['url']) for s in sources)
        context = [s for s in case['sources'] if s.get('kind') == 'context']
        if context:
            lines.extend(['', f'### {labels[6]}', ''])
            lines.extend('- ' + link(s['label'], s['url']) for s in context)
        lines.extend(['', f'### {labels[7]}', ''])
        lines.extend(item(entry) for entry in case['research'])
    lines.extend(['', f'## {labels[8]}', ''])
    lines.extend(item(entry) for entry in content['ai_research'])
    (DATA/('RECHERCHE.md' if lang=='de' else f'RECHERCHE-{lang}.md')).write_text('\n'.join(lines)+'\n', encoding='utf-8')


def guides(content):
    labels = json.loads((UI/'guide-labels.json').read_text())
    for lang, book in editions(content).items():
        research_guide(book, lang, labels[lang])


def browser_policy(script_sources, style_sources, font_sources):
    return (f"default-src 'none'; script-src {script_sources}; style-src {style_sources}; "
            f"script-src-attr 'none'; style-src-attr 'none'; img-src 'self' data:; font-src {font_sources}; media-src blob: mediastream:; "
            "connect-src 'self' https://api.openai.com/v1/realtime/calls https://citizenlab-voice.jonashertner.workers.dev/api/realtime/session https://citizenlab-voice.jonashertner.workers.dev/api/sponsored/ https://citizenlab-voice.jonashertner.workers.dev/api/calendar/ https://citizenlab-voice.jonashertner.workers.dev/api/lab/cases/; "
            "worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")


def browser(content, hosted=False):
    with (DATA/'municipalities.csv').open(encoding='utf-8', newline='') as src:
        municipalities = [[int(r['bfs_id']), r['name'], r['canton'], r['lang'], *[int(r[k] or 0) for k in ('yes','valid','canton_yes','canton_valid')]] for r in csv.DictReader(src)]
    target = BUILD/'site' if hosted else ROOT/'public'
    target.mkdir(parents=True, exist_ok=True)
    directory = target/'assets' if hosted else None
    if directory is not None:
        directory.mkdir(exist_ok=True)
    css = '\n'.join((UI/name).read_text() for name in ('style.css', 'workshop.css', 'sharing.css', 'door.css'))
    assets = {
        '__SERIF__': ('fonts/hedvig-letters-serif.woff2', 'font/woff2'),
        '__SANS__': ('fonts/dm-sans.woff2', 'font/woff2'),
        '__ADVENT_FIRST__': ('advent-first.webp', 'image/webp'),
        '__ADVENT_STORIES__': ('advent-stories.webp', 'image/webp'),
        '__ADVENT_VILLAGE__': ('advent-village.webp', 'image/webp'),
        '__ADVENT_PORTRAIT__': ('advent-portrait.webp', 'image/webp'),
    }
    # The same 3:2 original is used for the opened door, classroom and picture viewer.
    # Closed doors use the small square atlas, so none of the originals are fetched on entry.
    illustrations = json.loads((DATA/'advent-illustrations.json').read_text())
    for slug, painting in illustrations.items():
        if painting.get('landscape'):
            path = 'illustrations/' + slug + '.webp'
            url = '/' + path if hosted else 'data:image/webp;base64,' + base64.b64encode((ILLUSTRATIONS/(slug+'.webp')).read_bytes()).decode('ascii')
            css += f'\n[data-painting="{slug}"] {{ --whole-painting: url({url}); }}'
    for token, (file, mime) in assets.items():
        css = css.replace(token, asset(file, mime, directory))
    js='\n'.join((UI/name).read_text() for name in ('app.js','rule-language.js','workshop.js','thought.js','navigation.js','calendar.js','visit-navigation.js','door.js','family.js','sharing.js','sponsored-voice.js','voice.js'))
    template, js, messages = translated_interface((UI/'index.template.html').read_text(), js)
    js = (UI/'bootstrap.js').read_text() + '\n' + js
    books = door_editions(editions(content))
    if hosted:
        from social_cards import card_catalog
        catalog = card_catalog(books)
        keys = ('slug','short','title','door_titles','door_question','image_alt','landscape_art','category','slider_min','slider_max','slider_default','step')
        for book in books.values():
            book['dossiers'] = [{k:d[k] for k in keys if k in d} for d in book['dossiers']]
    data=compact(dict(editions=books, municipalities=municipalities, messages=messages, hosted=hosted)).replace('<','\\u003c')
    student_css = (UI/'student.css').read_text()
    licenses='\n'.join(p.read_text() for p in sorted((UI/'fonts').glob('*-OFL.txt')))
    if hosted:
        from calendar_landing import write_landings
        board_sheets = {part: asset(f'board-{part}.webp', 'image/webp', directory) for part in ('first', 'stories')}
        write_landings(target, template, css, js, data, student_css, licenses, browser_policy, board_sheets, catalog)
        return catalog
    html=template.replace('/*__STYLE__*/',css).replace('/*__STUDENT__*/',student_css).replace('__DATA__',data).replace('/*__APP__*/',js)
    html=html.replace('</head>', '<script type="text/plain" id="font-licenses">'+licenses+'</script></head>')
    def source_hash(tag):
        source = re.search(fr'<{tag}>(.*?)</{tag}>', html, re.S).group(1)
        digest = hashlib.sha256(source.encode()).digest()
        return "'sha256-" + base64.b64encode(digest).decode() + "'"

    policy = browser_policy(source_hash('script'), source_hash('style'), 'data:')
    html=html.replace('<!--__POLICY__-->', '<meta http-equiv="Content-Security-Policy" content="'+policy+'">')
    (target/'index.html').write_text(html,encoding='utf-8')


def calendar_export(content):
    books = door_editions(editions(content))
    payload = {lang: book['dossiers'] for lang, book in books.items()}
    (ROOT/'cloud'/'calendar-cases.json').write_text(compact(payload)+'\n',encoding='utf-8')


def hosted_site(content):
    from shutil import copyfile, copytree
    catalog = browser(content, hosted=True)
    target = BUILD/'site'
    copytree(ROOT/'public'/'illustrations',target/'illustrations',dirs_exist_ok=True)
    copyfile(ROOT/'public'/'kalender.jpg',target/'kalender.jpg')
    from share_pages import write_share_pages
    from social_cards import write_social_cards
    write_social_cards(target, catalog)
    write_share_pages(target, catalog)
    from review_shell import write_review_shell
    write_review_shell(target, UI)
    # GitHub Pages has no path routing. Preserve legacy PDF bookmarks through the dated download endpoint.
    copyfile(ROOT/'ui'/'not-found.html',target/'404.html')
    for name in ['CNAME','.nojekyll']:
        if (ROOT/'public'/name).is_file(): copyfile(ROOT/'public'/name,target/name)


if __name__=='__main__':
    content=json.loads((DATA/'labor.json').read_text())
    {'native':native,'editions':native_editions,'titles':voice_titles,'debate':debate_export,'browser':browser,'hosted':hosted_site,'calendar':calendar_export,'guide':guides}[sys.argv[1]](content)
