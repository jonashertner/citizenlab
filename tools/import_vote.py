"""Rebuild the published CSV from the BFS register and the Swissvotes workbook."""
import argparse
import csv
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
CANTONS = 'ZH BE LU UR SZ OW NW GL ZG FR SO BS BL SH AR AI SG GR AG TG TI VD VS NE GE JU'.split()
LANGUAGES = {'1': 'de', '2': 'fr', '3': 'it', '4': 'rm'}


def records(path):
    with path.open(encoding='utf-8-sig', newline='') as src:
        return list(csv.DictReader(src))


def sheet(book, n, strings):
    root = ET.fromstring(book.read(f'xl/worksheets/sheet{n}.xml'))
    for row in root.findall('.//m:row', NS):
        values = {}
        for cell in row.findall('m:c', NS):
            val = cell.findtext('m:v', '', NS)
            if val:
                col = cell.get('r').rstrip('0123456789')
                values[col] = strings[int(val)] if cell.get('t') == 's' else val
        yield values


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, help='Directory with the four files named in data/SOURCES.md')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    old = {r['BfsCode']: r for r in records(args.sources / 'muni-1991.csv') if r['Level'] == '3'}
    current = {r['BfsCode']: r for r in records(args.sources / 'municipalities.csv') if r['Level'] == '3'}
    levels = records(args.sources / 'bfs-levels.csv')
    with ZipFile(args.sources / 'stimmrechtsalter-1991.xlsx') as book:
        strings = [''.join(s.itertext()) for s in ET.fromstring(book.read('xl/sharedStrings.xml'))]
        ct = [r for r in sheet(book, 1, strings) if r.get('H', '').isdigit() and r.get('G', '').isdigit()]
        assert ct[0]['A'] == 'Total' and ct[0]['H'] == '981425' and len(ct) == 27
        cantons = dict(zip(CANTONS, ct[1:]))  # Swiss federal protocol order
        municipal = {r['A']: r for r in sheet(book, 3, strings) if r.get('A', '').isdigit()}
    with args.output.open('w', newline='', encoding='utf-8') as dst:
        writer = csv.writer(dst, lineterminator='\n')
        writer.writerow(['bfs_id', 'canton', 'lang', 'name', 'yes', 'valid', 'canton_yes', 'canton_valid'])
        assert len(levels) == len(current) and len({r['BfsCode'] for r in levels}) == len(current)
        for r in sorted(levels, key=lambda row: int(row['BfsCode'])):
            code = r['BfsCode']
            canton = CANTONS[int(r['CantonId']) - 1]
            vote = municipal.get(code, {})
            same = old.get(code, {}).get('HistoricalCode') == current[code]['HistoricalCode']
            available = same and vote.get('B') == r['Name'] and vote.get('E','').isdigit() and int(vote['E']) > 0 and vote.get('F','').isdigit()
            writer.writerow([code, canton, LANGUAGES[r['SPRGEB2020']], r['Name'], vote['F'] if available else '', vote['E'] if available else '', cantons[canton]['H'], cantons[canton]['G']])


if __name__ == '__main__':
    main()
