"""Render multilingual social previews using the public calendar teaser and its painting.

The hosted build uses card_catalog(door_editions(editions(content))). An optional
explicit local preview catalogue replaces cover copy and art for editorial review.
The source books and private catalogue are never fetched from the network.
"""
from dataclasses import dataclass
from functools import lru_cache
import json
from pathlib import Path

from editions import BRANDS, NAMES

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / 'ui/fonts'
SIZE = (1200, 630)
PAPER = '#f7f2e5'
INK = '#173e33'
RUST = '#a43d29'
RULE = '#acb5a4'
CALENDAR = {
    'de': ('Adventskalender', 'Tür', 'Was wäre gerecht?', '1.–24. Dezember 2026',
           '24 Fragen aus dem Alltag in der Schweiz. Welche Regel wäre gerecht? Kinder und Erwachsene entdecken drei Sichtweisen und bilden sich ein eigenes Urteil.'),
    'fr': ('Calendrier de l’avent', 'Porte', 'Qu’est-ce qui serait juste ?', 'Du 1er au 24 décembre 2026',
           '24 questions de la vie quotidienne en Suisse. Enfants et adultes découvrent trois points de vue et discutent de ce qui leur paraît juste.'),
    'it': ('Calendario dell’Avvento', 'Porta', 'Che cosa sarebbe giusto?', 'Dal 1° al 24 dicembre 2026',
           '24 domande sulla vita quotidiana in Svizzera. Bambini e adulti scoprono tre punti di vista e discutono insieme di ciò che ritengono giusto.'),
    'rm': ('Chalender d’advent', 'Porta', 'Tge fiss gist?', 'Dal 1. fin ils 24 da december 2026',
           '24 dumondas davart la vita da mintgadi en Svizra. Uffants e creschids scuvran trais puntgs da vista e discutan ensemen tge ch’è gist.'),
    'en': ('Advent calendar', 'Door', 'What would be fair?', '1–24 December 2026',
           '24 questions about everyday life in Switzerland. Children and adults can look at three perspectives and decide together what they think is fair.'),
}


def day_date(language, day):
    if not day:
        return CALENDAR[language][3]
    return {
        'de': f'{day}. Dezember 2026',
        'fr': f'{"1er" if day == 1 else day} décembre 2026',
        'it': f'{"1°" if day == 1 else day} dicembre 2026',
        'rm': f'{day} da december 2026',
        'en': f'{day} December 2026',
    }[language]


@dataclass(frozen=True)
class SocialCard:
    language: str
    day: int
    subject: str
    headline: str
    hook: str
    title: str
    alt: str
    artwork: Path

    @property
    def path(self):
        return f'/cards/{self.language}/' + (f'{self.day:02}.jpg' if self.day else 'calendar.jpg')

    @property
    def description(self):
        return self.hook


def card_catalog(books, preview_catalog=None):
    published = json.loads((ROOT / 'data/advent-sharing.json').read_text(encoding='utf-8'))
    preview = {}
    if preview_catalog is not None:
        preview_catalog = Path(preview_catalog)
        preview = json.loads(preview_catalog.read_text(encoding='utf-8'))
    cards = {}
    for lang in NAMES:
        book = books[lang]
        calendar, door, general_question, _, general_hook = CALENDAR[lang]
        alternate = preview.get('calendar', {}).get(lang) or published['calendar'][lang]
        subject = alternate['title'] if alternate else calendar
        # The series name is already printed in the footer of the calendar card.
        headline = subject[:subject.index('?') + 1] if alternate and '?' in subject else general_question
        hook = alternate['hook'] if alternate else general_hook
        art_alt = alternate['alt'] if alternate else book['calendar_image_alt']
        ctitle = subject if alternate else f'{general_question} {calendar} 2026'
        cards[lang] = {0: SocialCard(lang, 0, calendar, headline, hook,
                                     f'{ctitle} | {BRANDS[lang]}', f'{headline} {art_alt}', ROOT / 'ui/advent-village.webp')}
        if len(book['dossiers']) != 24:
            raise ValueError(f'{lang}: the published calendar needs 24 numbered doors')
        for day, record in enumerate(book['dossiers'],1):
            replacement = preview.get('days', {}).get(f'{day:02}')
            if replacement:
                copy = replacement['copy'][lang]
                subject, headline, hook, art_alt = copy['title'], copy['title'], copy['hook'], copy['alt']
                artwork = (preview_catalog.parent / replacement['webp']).resolve()
            elif record['slug'] in published['subjects']:
                copy = published['subjects'][record['slug']][lang]
                subject, headline, hook, art_alt = copy['title'], copy['title'], copy['hook'], record['image_alt']
                artwork = ROOT / 'public/illustrations' / (record['slug'] + '.webp')
            else:
                # These two strings are the same subject and question exposed by the closed board.
                subject, headline = record['short'], record['door_question']
                hook, art_alt = headline, record['image_alt']
                artwork = ROOT / 'public/illustrations' / (record['slug'] + '.webp')
            title = f'{door} {day} · {subject} | {BRANDS[lang]}'
            stop = '' if headline.endswith(('?', '!', '.', '…')) else '.'
            alt = f'{day_date(lang,day)}. {headline}{stop} {art_alt}'
            cards[lang][day] = SocialCard(lang, day, subject, headline, hook, title, alt, artwork)
    return cards


@lru_cache(maxsize=160)
def font(family, size, weight=500):
    from PIL import ImageFont

    filename = 'dm-sans.woff2' if family == 'sans' else 'hedvig-letters-serif.woff2'
    face = ImageFont.truetype(str(FONTS / filename), size, layout_engine=ImageFont.Layout.RAQM)
    if family == 'sans':
        face.set_variation_by_axes([min(40, max(9,size)), weight])
    return face


@lru_cache(maxsize=64)
def mounted_artwork(path, width, height):
    from PIL import Image, ImageOps

    with Image.open(path) as source:
        image = source.convert('RGB')
    return ImageOps.contain(image, (width, height), method=Image.Resampling.LANCZOS)


def art_panel(canvas, source, box):
    x,y,width,height = box
    art = mounted_artwork(source, width, height)
    canvas.paste(art,(x + (width - art.width)//2, y + (height - art.height)//2))


def wrapped_title(text, width, height, biggest=71):
    # Break at ordinary word spaces only. Nonbreaking spaces protect dates and French punctuation.
    words = text.split(' ')
    # A whole line of just an article, preposition or conjunction reads poorly in a preview.
    connectors = {'a','al','als','am','an','at','auf','da','dal','de','del','des','di','die','der','das','du',
                  'e','ein','eine','en','et','für','il','in','la','le','les','of','on','or','the','to','und','von','zu'}
    for size in range(biggest, 29, -1):
        face = font('serif',size)
        leading = round(size * 1.05)
        max_lines = max(1, height // leading)
        lengths = {}
        for i in range(len(words)):
            for end in range(i+1,len(words)+1):
                candidate = ' '.join(words[i:end])
                length = face.getlength(candidate)
                if length > width:
                    break
                if end == i+1 and len(words)>1 and words[i].lower() in connectors:
                    continue
                lengths[i,end] = length

        @lru_cache(maxsize=None)
        def balance(start, remaining):
            if start == len(words):
                return (0,[]) if not remaining else None
            if not remaining:
                return None
            best = None
            for end in range(start+1,len(words)+1):
                length = lengths.get((start,end))
                if length is None:
                    continue
                tail = balance(end,remaining-1)
                if tail is None:
                    continue
                # Balance lines while allowing a naturally shorter last line.
                cost = (width-length)**2 * (.60 if end == len(words) else 1) + tail[0]
                if best is None or cost < best[0]:
                    best = (cost,[' '.join(words[start:end]),*tail[1]])
            return best

        for count in range(1,min(max_lines,len(words))+1):
            answer = balance(0,count)
            if answer is None:
                continue
            lines = answer[1]
            top = min(face.getbbox(line,anchor='ls')[1] + n*leading for n,line in enumerate(lines))
            bottom = max(face.getbbox(line,anchor='ls')[3] + n*leading for n,line in enumerate(lines))
            if bottom-top <= height:
                return face, lines, leading, top, bottom-top
    raise ValueError(f'Headline does not fit: {text}')


def title_block(draw, text, box, maximum):
    x,y,w,h = box
    face,lines,leading,top,ink_height = wrapped_title(text,w-3,h,maximum)
    baseline = round(y + (h-ink_height)/2 - top)
    for n,line in enumerate(lines):
        draw.text((x,baseline+n*leading),line,font=face,anchor='ls',fill=INK)
    return face.size,lines


def brand(draw, lang, x, y):
    # The calendar's two red strips form the same page mark as its masthead.
    draw.polygon([(x,y+3),(x+30,y+3),(x+24,y+11),(x,y+11)],fill=RUST)
    draw.polygon([(x,y+16),(x+23,y+16),(x+17,y+24),(x,y+24)],fill=RUST)
    draw.text((x+40,y),BRANDS[lang],font=font('sans',33,760),anchor='lt',fill=INK)


def render_card(card, file):
    from PIL import Image, ImageDraw

    page = Image.new('RGB', SIZE, PAPER)
    draw = ImageDraw.Draw(page)
    calendar, door = CALENDAR[card.language][:2]
    date = day_date(card.language,card.day)
    label_font = font('sans',25,580)
    footer_font = font('sans',23,570)
    with Image.open(card.artwork) as source:
        landscape = source.width/source.height >= 1.25
    if not card.day:
        brand(draw,card.language,43,26)
        draw.text((1156,29),date,font=footer_font,fill=INK,anchor='rt')
        layout = title_block(draw,card.headline,(41,62,1118,108),90)
        art_panel(page,card.artwork,(0,173,1200,400))
        draw.text((43,592),calendar,font=label_font,fill=INK,anchor='lt')
        draw.text((1156,594),'citizenlab.ch',font=footer_font,fill=INK,anchor='rt')
    elif landscape:
        brand(draw,card.language,43,26)
        draw.text((1156,29),date,font=footer_font,fill=INK,anchor='rt')
        draw.line((43,75,1157,75),fill=RULE,width=1)
        art_panel(page,card.artwork,(483,77,717,478))
        draw.text((43,133),f'{door} {card.day}',font=label_font,fill=RUST,anchor='lt')
        layout = title_block(draw,card.headline,(40,174,408,314),70)
        draw.line((43,555,1157,555),fill=RULE,width=1)
        draw.text((43,585),calendar,font=footer_font,fill=INK,anchor='lt')
        draw.text((1156,585),'citizenlab.ch',font=footer_font,fill=INK,anchor='rt')
    else:
        art_panel(page,card.artwork,(570,0,630,630))
        brand(draw,card.language,43,42)
        draw.line((43,101,526,101),fill=RULE,width=1)
        text = card.subject if card.subject != card.headline else f'{door} {card.day}'
        draw.text((44,143),text,font=label_font,fill=RUST,anchor='lt')
        layout = title_block(draw,card.headline,(40,185,490,324),72)
        draw.line((43,551,526,551),fill=RULE,width=1)
        draw.text((43,580),'citizenlab.ch',font=footer_font,fill=INK,anchor='lt')
        draw.text((526,580),date,font=footer_font,fill=INK,anchor='rt')
    file.parent.mkdir(parents=True,exist_ok=True)
    page.save(file,'JPEG',quality=88,subsampling=1,progressive=True,optimize=True)
    return layout


def write_social_cards(site, catalog):
    """Write the 125 actual preview JPEGs and return their paths and headline fits."""
    site = Path(site)
    return {card.path: render_card(card,site / card.path.lstrip('/'))
            for local in catalog.values() for card in local.values()}


if __name__ == '__main__':
    import argparse
    from door_editions import door_editions
    from editions import editions

    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--site',type=Path,default=ROOT/'build/site')
    cli.add_argument('--preview-catalog',type=Path)
    args = cli.parse_args()
    if args.preview_catalog and args.site.resolve() in ((ROOT/'build/site').resolve(),(ROOT/'public').resolve()):
        cli.error('Choose a separate output directory for a private catalogue.')
    data = json.loads((ROOT/'data/labor.json').read_text(encoding='utf-8'))
    records = card_catalog(door_editions(editions(data)),args.preview_catalog)
    fits = write_social_cards(args.site,records)
    print(f'{len(fits)} social cards in {args.site / "cards"}; smallest headline {min(n for n,_ in fits.values())} px')
