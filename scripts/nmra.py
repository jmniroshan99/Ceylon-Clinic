"""Rebuild the reviewed NMRA snapshot. Python 3.11+ and xlrd==2.0.2."""
from collections import Counter
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
import sys

import xlrd

SOURCE = 'https://cdn.prod.website-files.com/666d0695ca3ba7fa496a5068/6b249c6612fc2c5e88828510_MEDICINE%20VALID%20REGISTRATIONS%2016.12.2026.xls'
DIGEST = '57c2f57d68dcf0d1acf7d67338f6bc76cfdc851d711584866374ea842367e593'
AS_OF = '2026-12-16'
HEADER = 'GENERIC NAME|BRAND NAME|DOSAGE|PACK SIZE|PACK TYPE|MANUFACTURER|COUNTRY|AGENT|REG.DATE|REG.NO.|SCHEDULE|REG.TYPE|DOSSIER NO.'
PATH = Path('supabase/migrations/20270101001000_nmra.sql')
MARKER = '$nmra$'

def clean(value):
    return ' '.join(str(value).split())


def build(path):
    raw = Path(path).read_bytes()
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError('Unreviewed workbook. Check the release, schema and quality rules first.')
    book = xlrd.open_workbook(file_contents=raw)
    sheet = book.sheet_by_name('VALID REGISTRATIONS')
    if sheet.row_values(0) != HEADER.split('|') or sheet.nrows != 6654:
        raise ValueError('Unexpected register layout')
    groups = {}
    for i in range(1, sheet.nrows):
        values = sheet.row_values(i)
        values[8] = xlrd.xldate_as_datetime(values[8], book.datemode).date().isoformat()
        if date.fromisoformat(values[8]) > date.fromisoformat(AS_OF):
            raise ValueError('Future registration date')
        groups.setdefault(tuple(values), []).append(i + 1)
    numbers = Counter(clean(r[9]) for r in groups)
    records = []
    for values, rows in groups.items():
        generic, brand, form, pack, container, maker, country, agent, registered, reg, schedule, kind, dossier = map(clean, values)
        flags = []
        if numbers[reg] > 1 or not re.fullmatch(r'M\d{6}', reg):
            flags.append('registration')
        if brand.upper() == 'CLOPIGO 75':
            # Appears against unrelated ingredients in this release. Never infer a substitute.
            flags.append('brand')
        if schedule.replace(' ', '') not in ('I', 'IIA', 'IIB'):
            flags.append('schedule')
        if re.fullmatch(r'\*+|N/A', brand, re.I):
            brand = ''
        if re.fullmatch(r'\*+|N/A', agent, re.I):
            agent = ''
        records.append([rows, reg, generic, brand, form, pack, container, maker, country, agent,
                        registered, schedule, kind, dossier, flags])
    data = dict(snapshot=AS_OF, url=SOURCE, sha256=DIGEST, sourceRows=sheet.nrows-1)
    payload = json.dumps(data)[:-1] + ',"records":[\n' + ',\n'.join(
        json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in records
    ) + '\n]}'
    if MARKER in payload or '\x00' in payload:
        raise ValueError('Unsafe SQL delimiter')
    before, _, after = PATH.read_text(encoding='utf8').split(MARKER)
    PATH.write_text(before + MARKER + payload + MARKER + after, encoding='utf8', newline='\n')
    print(len(records), 'entries', sum(bool(r[-1]) for r in records), 'review only', Counter(f for r in records for f in r[-1]))


if __name__ == '__main__':
    build(sys.argv[1])
