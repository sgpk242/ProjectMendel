import { describe, expect, it } from 'vitest';

import { decideNotice, developerDetail } from './match';

const family = (tracked: string[]) => ({ shortName: '3-FL', moleculeClass: null, family: 'HMOs', trackedProductIds: tracked });

describe('decideNotice', () => {
  const notice = { substance: '3-fucosyllactose produced by E. coli K-12', notifierName: 'Cataya Bio (Shanghai) Co., Ltd.' };

  it('records a known notifier, whatever the family', () => {
    expect(decideNotice(notice, 'c1', family([]))).toEqual({ match: 'company', productName: '3-FL', createCompany: false });
    expect(decideNotice(notice, 'c1', null)).toEqual({ match: 'company', productName: notice.substance, createCompany: false });
  });

  it('adds an unknown notifier whose product is in a tracked family', () => {
    expect(decideNotice(notice, null, family(['p1']))).toEqual({ match: 'family', productName: '3-FL', createCompany: true });
  });

  it('only lists the rest', () => {
    expect(decideNotice(notice, null, family([]))).toEqual({ match: 'none', productName: null, createCompany: false });
    expect(decideNotice(notice, null, null).match).toBe('none');
    expect(decideNotice({ ...notice, notifierName: null }, null, family(['p1'])).match).toBe('none');
  });
});

describe('developerDetail', () => {
  it('names the notice, its status and use', () => {
    expect(developerDetail(1375, 'Pending', 'Intended for use as an ingredient in infant formula.')).toBe(
      'GRAS notice GRN 1375 (pending): intended for use as an ingredient in infant formula.',
    );
    expect(developerDetail(1316, 'FDA has no questions', null)).toBe('GRAS notice GRN 1316 (FDA has no questions)');
  });
});
