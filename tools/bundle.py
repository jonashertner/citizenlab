"""Build native curriculum tables and a fully standalone HTML from the same sources."""
import base64
import csv
import hashlib
import json
import re
import sys
from pathlib import Path
from editions import editions, translated_interface

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'ui'
DATA = ROOT / 'data'
BUILD = ROOT / 'build'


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
    assert len(content['dossiers']) == 12
    for dossier in content['dossiers']:
        plain = {k: v for k,v in dossier.items() if k!='stories'}
        assert len(dossier['stories']) == 4
        tiers = [c_string(compact(dict(plain, story=story)), 8192) for story in dossier['stories']]
        out.append('    {'+c_string(dossier['title'],112)+', {\n        '+',\n        '.join(tiers)+'\n    }},')
    (BUILD / 'content.h').write_text('\n'.join(out+['};','']), encoding='utf-8')


def native_editions(content):
    books = editions(content)
    out = ['/* Localised classroom records; numeric and census data remain in the mmap. */',
           'static const struct { const char *ages[10], *titles[MAX_DOSSIERS], *tiers[MAX_DOSSIERS][4]; } translated[] = {']
    for lang, book in books.items():
        if lang == 'de':
            continue
        ages = [c_string(compact({k:v for k,v in a.items() if k!='age'}), 1500) for a in book['ages']]
        titles = [c_string(d['title'],256) for d in book['dossiers']]
        rows = []
        for d in book['dossiers']:
            shared = {k:v for k,v in d.items() if k!='stories'}
            rows.append('{' + ','.join(c_string(compact(dict(shared,story=t)),14000) for t in d['stories']) + '}')
        out.append('{{' + ','.join(ages) + '},{' + ','.join(titles) + '},{' + ',\n'.join(rows) + '}},')
    (BUILD/'editions.h').write_text('\n'.join(out + ['};','']), encoding='utf-8')


def voice_titles(content):
    titles = {lang:[d['title'] for d in book['dossiers']] for lang,book in editions(content).items()}
    (ROOT/'cloud'/'titles.json').write_text(json.dumps(titles, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def asset(file, mime):
    return 'data:'+mime+';base64,'+base64.b64encode((UI / file).read_bytes()).decode('ascii')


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
        return f"- **{target}** {entry['task']} {via} · {link(catalog['short'], catalog['url'])}\n  - {labels[4]} · {entry['first_step']}"

    lines = [f'# {labels[0]}', '', labels[1], '', f'## {labels[2]}', '']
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


def browser(content):
    with (DATA/'municipalities.csv').open(encoding='utf-8', newline='') as src:
        municipalities = [[int(r['bfs_id']), r['name'], r['canton'], r['lang'], *[int(r[k] or 0) for k in ('yes','valid','canton_yes','canton_valid')]] for r in csv.DictReader(src)]
    css=((UI/'style.css').read_text()+'\n'+(UI/'workshop.css').read_text()).replace('__ART__',asset('scenes.webp','image/webp'))
    css=css.replace('__SERIF__',asset('fonts/hedvig-letters-serif.woff2','font/woff2')).replace('__SANS__',asset('fonts/dm-sans.woff2','font/woff2'))
    css=css.replace('__MORE_ART__',asset('more-scenes.webp','image/webp'))
    css=css.replace('__WATER_ART__',asset('wasserqualitaet.webp','image/webp')).replace('__WORK_ART__',asset('lehrstellenfilter.webp','image/webp'))
    js='\n'.join((UI/name).read_text() for name in ('app.js','rule-language.js','workshop.js','thought.js','navigation.js','voice.js'))
    template, js, messages = translated_interface((UI/'index.template.html').read_text(), js)
    js = (UI/'bootstrap.js').read_text() + '\n' + js
    data=compact(dict(editions=editions(content), municipalities=municipalities, messages=messages)).replace('<','\\u003c')
    html=template.replace('/*__STYLE__*/',css).replace('/*__STUDENT__*/',(UI/'student.css').read_text()).replace('__DATA__',data).replace('/*__APP__*/',js)
    licenses='\n'.join(p.read_text() for p in sorted((UI/'fonts').glob('*-OFL.txt')))
    html=html.replace('</head>', '<script type="text/plain" id="font-licenses">'+licenses+'</script></head>')
    def source_hash(tag):
        source = re.search(fr'<{tag}>(.*?)</{tag}>', html, re.S).group(1)
        digest = hashlib.sha256(source.encode()).digest()
        return "'sha256-" + base64.b64encode(digest).decode() + "'"

    policy = (f"default-src 'none'; script-src {source_hash('script')}; style-src {source_hash('style')}; "
              "script-src-attr 'none'; style-src-attr 'none'; img-src data:; font-src data:; media-src blob: mediastream:; "
              "connect-src 'self' https://api.openai.com/v1/realtime/calls https://citizenlab-voice.jonashertner.workers.dev/api/realtime/session; "
              "worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
    html=html.replace('<!--__POLICY__-->', '<meta http-equiv="Content-Security-Policy" content="'+policy+'">')
    (ROOT/'public'/'index.html').write_text(html,encoding='utf-8')


if __name__=='__main__':
    content=json.loads((DATA/'labor.json').read_text())
    {'native':native,'editions':native_editions,'titles':voice_titles,'browser':browser,'guide':guides}[sys.argv[1]](content)
