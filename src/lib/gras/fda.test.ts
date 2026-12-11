import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { grasNoticeUrl, parseFdaDate, parseNoticeDetail, parseNoticeList } from './fda';

// Real FDA GRAS Notice Inventory pages, saved 2026-12-11.
const fixture = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf8');

describe('parseNoticeList', () => {
  const rows = parseNoticeList(fixture('fda-gras-list.html'));

  it('reads the 50 newest notices, newest first', () => {
    expect(rows).toHaveLength(50);
    expect(rows[0]).toEqual({ grn: 1375, substance: '3-fucosyllactose', closureDate: null, fdaLetter: 'Pending', letterUrl: null });
    expect(rows.at(-1)!.grn).toBe(1326);
  });

  it('drops italics from the substance', () => {
    expect(rows[1].substance).toBe('Bifidobacterium longum subsp. infantis strain DSM 34606');
  });

  it('reads closed notices: closure date, letter and its link', () => {
    const closed = rows.filter((r) => r.fdaLetter !== 'Pending');
    expect(closed).toHaveLength(8);
    expect(closed.every((r) => r.fdaLetter === 'FDA has no questions' && r.closureDate && r.letterUrl?.startsWith('https://www.fda.gov/media/'))).toBe(true);
  });

  it('returns nothing for a page without the table', () => {
    expect(parseNoticeList('<html><body>Error</body></html>')).toEqual([]);
  });
});

describe('parseNoticeDetail', () => {
  it('reads a closed notice', () => {
    expect(parseNoticeDetail(fixture('fda-gras-1316.html'))).toEqual({
      substance:
        'Saccharomyces cerevisiae BY-1574 expressing a gene encoding an alcohol-O-acyltransferase enzyme from Cucumis melo var. Cantalupensis',
      intendedUse:
        'Intended for use in brewing to produce non-alcoholic beer (<0.5% alcohol by volume ABV) at a level of 1.50 × 10^6 cells per mL per degree Plato of wort.',
      basis: 'Scientific procedures',
      notifier: 'Berkeley Fermentation Science Inc.',
      notifierAddress: '15555 E 14th Street, Suite 525, San Leandro, CA 94578',
      noticePdfUrl: 'https://downloads.regulations.gov/FDA-2026-N-1832-0042/attachment_1.pdf',
      closureDate: '2026-07-22',
      fdaLetter: 'FDA has no questions',
      letterUrl: 'https://www.fda.gov/media/196152/download',
    });
  });

  it('reads a pending notice', () => {
    expect(parseNoticeDetail(fixture('fda-gras-1375.html'))).toMatchObject({
      substance: '3-fucosyllactose',
      notifier: 'Cataya Bio (Shanghai) Co., Ltd.',
      intendedUse: 'Intended for use as an ingredient in a variety of foods, including infant formula.',
      closureDate: null,
      fdaLetter: 'Pending',
      letterUrl: null,
    });
  });
});

describe('parseFdaDate', () => {
  it('reads FDA date formats', () => {
    expect(parseFdaDate('Jul 22, 2026')).toBe('2026-07-22');
    expect(parseFdaDate('10/19/2026')).toBe('2026-10-19');
    expect(parseFdaDate('')).toBeNull();
    expect(parseFdaDate('Pending')).toBeNull();
  });
});

it('links a notice to its FDA page', () => {
  expect(grasNoticeUrl(1375)).toBe('https://www.hfpappexternal.fda.gov/scripts/fdcc/index.cfm?set=GRASNotices&id=1375');
});
