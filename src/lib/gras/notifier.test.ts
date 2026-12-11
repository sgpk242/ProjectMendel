import { describe, expect, it } from 'vitest';

import { notifierCompanyKeys, notifierCompanyName } from './notifier';

describe('notifierCompanyName', () => {
  it('keeps the company, drops an agent', () => {
    expect(notifierCompanyName('Berkeley Fermentation Science Inc.')).toBe('Berkeley Fermentation Science Inc.');
    expect(notifierCompanyName('Blue Bird Foods, c/o AIBMR Life Sciences')).toBe('Blue Bird Foods');
    expect(notifierCompanyName('Acme Bio Ltd. on behalf of Acme Holdings')).toBe('Acme Bio Ltd.');
    expect(notifierCompanyName(null)).toBeNull();
    expect(notifierCompanyName(' ')).toBeNull();
  });
});

describe('notifierCompanyKeys', () => {
  it('tries the parent of a regional subsidiary', () => {
    expect(notifierCompanyKeys('Novozymes North America Inc.')).toEqual(['novozymes north america', 'novozymes']);
    expect(notifierCompanyKeys('Kaneka North America LLC')).toContain('kaneka');
    expect(notifierCompanyKeys('CSL Centro Sperimentale Del Latte USA Inc.')).toContain('csl centro sperimentale del latte');
  });

  it('drops a parenthesised city', () => {
    expect(notifierCompanyKeys('Cataya Bio (Shanghai) Co., Ltd.')).toEqual(['cataya bio (shanghai)', 'cataya bio']);
  });

  it('keeps a plain name as one key', () => {
    expect(notifierCompanyKeys('MycoTechnology, Inc.')).toEqual(['mycotechnology']);
  });
});
