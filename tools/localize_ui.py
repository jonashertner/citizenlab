"""Translate visible HTML and identify explicitly marked JavaScript messages."""
import html
import re

# JavaScript messages are static strings or template literals with simple expressions.
MARKED = re.compile(r'''\buiText\(\s*("(?:[^"\\]|\\.)*"|`[^`]*`)\s*,?\s*\)''')
EXPRESSION = re.compile(r'\$\{([^{}]+)\}')
SLOT = re.compile(r'\{(\d+)\}')
TEXT = re.compile(r'(?<=>)([^<>]+)(?=<)')
ATTR = re.compile(r'\b(aria-label|title|placeholder)="([^"]+)"')
IGNORE = {'GERECHT?', 'GERECHT', 'sk-…'}


def translate_markup(template, messages):
    """Look up complete HTML text runs and labels, preserving surrounding whitespace."""
    def translated(source):
        key = re.sub(r'[ \r\n\t]+', ' ', html.unescape(source.strip()))
        if not any(c.isalpha() for c in key) or key in IGNORE or key.startswith(('/*__', '__')):
            return source
        leading = source[:len(source) - len(source.lstrip())]
        trailing = source[len(source.rstrip()):]
        return leading + html.escape(messages[key], quote=True) + trailing

    template = ATTR.sub(lambda m: m[1] + '="' + translated(m[2]) + '"', template)
    return TEXT.sub(lambda m: translated(m[0]), template)
