"""Build native curriculum tables and a fully standalone HTML from the same sources."""
import base64
import csv
import hashlib
import json
import re
import sys
from pathlib import Path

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


def asset(file, mime):
    return 'data:'+mime+';base64,'+base64.b64encode((UI / file).read_bytes()).decode('ascii')


def research_guide(content):
    collections = content['collections']
    portals = content['portals']

    def link(label, url):
        return f'[{label}]({url})'

    def item(entry):
        portal = portals[entry['portal']]
        catalog = collections[portal['catalog']]
        target = link(entry['label'], entry.get('url', portal['url']))
        via = link(portal['label'], portal['url']) if 'url' in entry else portal['label']
        return f"- **{target}** {entry['task']} {via} · {link(catalog['short'], catalog['url'])}\n  - Einstieg bis 12 Jahre · {entry['first_step']}"

    lines = ['# Quellen für den Unterricht', '',
             'Die Originalquellen belegen die rechtlichen und politischen Vergleiche. Zu jedem Fall führen zwei Rechercheaufträge zu Daten, Urteilen oder öffentlichen Registern. Das Material lässt sich im Klassenzimmer auch ohne Internet bearbeiten. Für die verlinkten Quellen braucht es eine Verbindung.', '',
             '## Die drei Sammlungen', '']
    for catalog in collections.values():
        snapshot = f"https://github.com/rnckp/{catalog['repo']}/blob/{catalog['revision']}/README.md"
        lines.append(f"- **{link(catalog['label'], catalog['url'])}** {catalog['about']} {link('Verzeichnisstand dieser Ausgabe', snapshot)}")
    for case in content['dossiers']:
        lines.extend(['', f"## {case['short']}", '', case['title'], '', '### Originalquellen', ''])
        sources = [s for s in case['sources'] if 'kind' not in s]
        if case['politics']['source']['url'] not in {s['url'] for s in sources}:
            sources.append(case['politics']['source'])
        lines.extend('- ' + link(s['label'], s['url']) for s in sources)
        context = [s for s in case['sources'] if s.get('kind') == 'context']
        if context:
            lines.extend(['', '### Weitere Lektüre', ''])
            lines.extend('- ' + link(s['label'], s['url']) for s in context)
        lines.extend(['', '### Selbst weiterforschen', ''])
        lines.extend(item(entry) for entry in case['research'])
    lines.extend(['', '## Sprachmodelle in der Regelwerkstatt', ''])
    lines.extend(item(entry) for entry in content['ai_research'])
    (DATA/'RECHERCHE.md').write_text('\n'.join(lines)+'\n', encoding='utf-8')


def browser(content):
    with (DATA/'municipalities.csv').open(encoding='utf-8', newline='') as src:
        content['municipalities'] = [[int(r['bfs_id']), r['name'], r['canton'], r['lang'], *[int(r[k] or 0) for k in ('yes','valid','canton_yes','canton_valid')]] for r in csv.DictReader(src)]
    css=((UI/'style.css').read_text()+'\n'+(UI/'workshop.css').read_text()).replace('__ART__',asset('scenes.webp','image/webp'))
    css=css.replace('__SERIF__',asset('fonts/hedvig-letters-serif.woff2','font/woff2')).replace('__SANS__',asset('fonts/dm-sans.woff2','font/woff2'))
    css=css.replace('__MORE_ART__',asset('more-scenes.webp','image/webp'))
    css=css.replace('__WATER_ART__',asset('wasserqualitaet.webp','image/webp')).replace('__WORK_ART__',asset('lehrstellenfilter.webp','image/webp'))
    js='\n'.join((UI/name).read_text() for name in ('app.js','rule-language.js','workshop.js','thought.js','navigation.js','voice.js'))
    data=compact(content).replace('<','\\u003c')
    html=(UI/'index.template.html').read_text().replace('/*__STYLE__*/',css).replace('/*__STUDENT__*/',(UI/'student.css').read_text()).replace('__DATA__',data).replace('/*__APP__*/',js)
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
    {'native':native,'browser':browser,'guide':research_guide}[sys.argv[1]](content)
