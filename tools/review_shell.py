"""Build the public reader shell. Review invitations and stories live at the access service."""
from base64 import b64encode
from hashlib import sha256
from html import escape
import json
from pathlib import Path

API = 'https://citizenlab-review.jonashertner.workers.dev/review/'


def write_review_shell(site, ui):
    files = ui / 'review'
    shell = (files / 'shell.html').read_text()
    css = (files / 'reader.css').read_text()
    licences = []
    for token, family in [('__SANS__', 'dm-sans'), ('__SERIF__', 'hedvig-letters-serif')]:
        css = css.replace(token, b64encode((ui / 'fonts' / (family + '.woff2')).read_bytes()).decode('ascii'))
        licences.append((ui / 'fonts' / (family + '-OFL.txt')).read_text())
    labels = json.loads((files / 'labels.json').read_text())
    head = (files / 'head.js').read_text()
    script = (files / 'reader.js').read_text().replace('__LABELS__', json.dumps(labels,ensure_ascii=False,separators=(',',':')))
    def digest(content):
        return "'sha256-" + b64encode(sha256(content.encode()).digest()).decode('ascii') + "'"
    endpoints = ' '.join(API + path for path in ('access','content','logout'))
    policy = (f"default-src 'none'; script-src {digest(head)} {digest(script)}; style-src {digest(css)}; "
              f"img-src 'self'; font-src data:; connect-src {endpoints}; "
              "base-uri 'none'; object-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'")
    shell = shell.replace('__CSP__', escape(policy,quote=True)).replace('__HEAD__', head).replace('__SCRIPT__', script).replace('__CSS__', css)
    shell = shell.replace('</html>', '<!--\n' + '\n'.join(licences) + '\n-->\n</html>')
    target = site / 'review' / 'index.html'
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(shell,encoding='utf-8')
