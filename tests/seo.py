"""Validate the search-facing HTML that the Pages workflow actually uploads."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

from PIL import Image


SITE = Path(__file__).resolve().parents[1] / 'build' / 'site'
ORIGIN = 'https://citizenlab.ch'
LANGUAGES = ('de', 'fr', 'it', 'rm', 'en')
ROUTES = {lang: f'{ORIGIN}/{lang}/' for lang in LANGUAGES}
ROUTES['x-default'] = ORIGIN + '/'


class Document(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.tags = []
        self.inert = 0
        self.in_title = False
        self.title = ''
        self.feed(path.read_text(encoding='utf-8'))

    def handle_starttag(self, tag, attrs):
        if tag in ('template', 'script', 'style'):
            self.inert += 1
        if not self.inert:
            self.tags.append((tag, dict(attrs)))
            if tag == 'title':
                self.in_title = True

    def handle_endtag(self, tag):
        if tag in ('template', 'script', 'style'):
            self.inert -= 1
        if tag == 'title':
            self.in_title = False

    def handle_data(self, text):
        if self.in_title:
            self.title += text

    def select(self, tag, **attrs):
        return [a for t, a in self.tags if t == tag and all(a.get(k) == v for k, v in attrs.items())]


def check_social_card(page, language, day, url):
    """Verify the link unfurl without running the calendar's JavaScript."""
    og = {a['property']: a['content'] for a in page.select('meta') if a.get('property', '').startswith('og:')}
    twitter = {a['name']: a['content'] for a in page.select('meta') if a.get('name', '').startswith('twitter:')}
    name = f'{day:02d}.jpg' if day else 'calendar.jpg'
    path = f'cards/{language}/{name}'
    assert og['og:url'] == url and og['og:image'] == f'{ORIGIN}/{path}', url
    assert og['og:image:width'] == '1200' and og['og:image:height'] == '630', url
    assert og['og:image:type'] == 'image/jpeg' and og['og:locale'].startswith(language + '_'), url
    assert twitter['twitter:card'] == 'summary_large_image', url
    for prop in ('image', 'image:alt', 'title', 'description'):
        assert twitter['twitter:' + prop] == og['og:' + prop] and og['og:' + prop].strip(), (url, prop)
    image_path = SITE / path
    assert 0 < image_path.stat().st_size < 5_000_000
    with Image.open(image_path) as image:
        assert image.format == 'JPEG' and image.size == (1200, 630), image_path


def main():
    ns = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}
    sitemap = ElementTree.parse(SITE / 'sitemap.xml')
    urls = [node.text for node in sitemap.findall('s:url/s:loc', ns)]
    assert sorted(urls) == sorted(ROUTES.values()), urls
    assert f'Sitemap: {ORIGIN}/sitemap.xml' in (SITE / 'robots.txt').read_text()
    titles, descriptions = set(), set()
    for lang, url in ROUTES.items():
        directory = SITE / urlsplit(url).path.lstrip('/')
        page = Document(directory / 'index.html')
        check_social_card(page, 'de' if lang == 'x-default' else lang, 0, url)
        assert [t.get('href') for t in page.select('link', rel='canonical')] == [url], url
        alternates = {t['hreflang']: t['href'] for t in page.select('link', rel='alternate') if 'hreflang' in t}
        assert alternates == ROUTES, (url, alternates)
        assert page.select('h1') and page.select('a'), url
        assert not any('noindex' in t.get('content', '') for t in page.select('meta', name='robots')), url
        if lang != 'x-default':
            assert page.select('html')[0]['lang'].split('-')[0] == lang
        description, = page.select('meta', name='description')
        assert page.title.strip() and description['content'].strip(), url
        titles.add(page.title)
        descriptions.add(description['content'])
    assert len(titles) == len(descriptions) == len(ROUTES)
    for lang in LANGUAGES:
        for day in range(25):
            share = SITE / 's' / lang
            if day:
                share = share / str(day)
            card = Document(share / 'index.html')
            assert 'noindex' in card.select('meta', name='robots')[0]['content'], share
            fragment = f'tuer-{day}' if day else 'kalender'
            target = f'/{lang}/#{fragment}'
            assert card.select('a', href=target), share
            assert card.select('meta', **{'http-equiv': 'refresh'})[0]['content'] == '0; url=' + target
            url = ORIGIN + '/' + share.relative_to(SITE).as_posix() + '/'
            check_social_card(card, lang, day, url)
    assert 'noindex' in Document(SITE / '404.html').select('meta', name='robots')[0]['content']
    print('Six canonical entry points, language alternates, sitemap, and 125 share redirects verified.')


if __name__ == '__main__':
    main()
