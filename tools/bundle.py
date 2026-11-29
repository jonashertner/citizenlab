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
    assert len(content['dossiers']) == 10
    for dossier in content['dossiers']:
        plain = {k: v for k,v in dossier.items() if k!='stories'}
        assert len(dossier['stories']) == 4
        tiers = [c_string(compact(dict(plain, story=story)), 8192) for story in dossier['stories']]
        out.append('    {'+c_string(dossier['title'],112)+', {\n        '+',\n        '.join(tiers)+'\n    }},')
    (BUILD / 'content.h').write_text('\n'.join(out+['};','']), encoding='utf-8')


def asset(file, mime):
    return 'data:'+mime+';base64,'+base64.b64encode((UI / file).read_bytes()).decode('ascii')


def browser(content):
    with (DATA/'municipalities.csv').open(encoding='utf-8', newline='') as src:
        content['municipalities'] = [[int(r['bfs_id']), r['name'], r['canton'], r['lang'], *[int(r[k] or 0) for k in ('yes','valid','canton_yes','canton_valid')]] for r in csv.DictReader(src)]
    css=((UI/'style.css').read_text()+'\n'+(UI/'workshop.css').read_text()).replace('__ART__',asset('scenes.webp','image/webp'))
    css=css.replace('__SERIF__',asset('fonts/hedvig-letters-serif.woff2','font/woff2')).replace('__SANS__',asset('fonts/dm-sans.woff2','font/woff2'))
    css=css.replace('__MORE_ART__',asset('more-scenes.webp','image/webp'))
    js='\n'.join((UI/name).read_text() for name in ('app.js','rule-language.js','workshop.js','thought.js','voice.js'))
    data=compact(content).replace('<','\\u003c')
    html=(UI/'index.template.html').read_text().replace('/*__STYLE__*/',css).replace('/*__STUDENT__*/',(UI/'student.css').read_text()).replace('__DATA__',data).replace('/*__APP__*/',js)
    licenses='\n'.join(p.read_text() for p in sorted((UI/'fonts').glob('*-OFL.txt')))
    html=html.replace('</head>', '<script type="text/plain" id="font-licenses">'+licenses+'</script></head>')
    script=re.search(r'<script>(.*?)</script>',html,re.S).group(1)
    script_hash=base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    policy=(f"default-src 'none'; script-src 'sha256-{script_hash}'; style-src 'unsafe-inline'; "
            "img-src data:; font-src data:; media-src blob: mediastream:; connect-src 'self' https://api.openai.com https://citizenlab-voice.jonashertner.workers.dev; "
            "object-src 'none'; base-uri 'none'; form-action 'none'")
    html=html.replace('<!--__POLICY__-->', '<meta http-equiv="Content-Security-Policy" content="'+policy+'">')
    (ROOT/'public'/'index.html').write_text(html,encoding='utf-8')


if __name__=='__main__':
    content=json.loads((DATA/'labor.json').read_text())
    {'native':native,'browser':browser}[sys.argv[1]](content)
