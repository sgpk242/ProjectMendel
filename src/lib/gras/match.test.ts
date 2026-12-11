import { describe, expect, it } from 'vitest';

import { decideNotice, developerDetail, isConfident } from './match';

const cls = (confidence: number, proposed = false) => ({
  classIds: ['hmos'],
  confidence,
  shortName: '3-FL',
  moleculeClass: null,
  proposedClass: proposed ? { name: 'Fucosylated sugars', parentId: 'infant_medical_nutrition', reason: null } : null,
});

describe('decideNotice', () => {
  const notice = { substance: '3-fucosyllactose produced by E. coli K-12', notifierName: 'Cataya Bio (Shanghai) Co., Ltd.' };

  it('records a known notifier, whatever the class', () => {
    expect(decideNotice(notice, 'c1', cls(0.3), null)).toEqual({ match: 'company', productName: '3-FL', createCompany: false, review: 'none' });
    expect(decideNotice(notice, 'c1', null, null)).toEqual({
      match: 'company',
      productName: notice.substance,
      createCompany: false,
      review: 'none',
    });
  });

  it('adds an unknown notifier in a watched class at 0.70 or above', () => {
    expect(decideNotice(notice, null, cls(0.7), 'hmos')).toEqual({ match: 'family', productName: '3-FL', createCompany: true, review: 'none' });
    expect(decideNotice(notice, null, cls(0.95), 'food_beverage_nutrition').match).toBe('family');
  });

  it('sends an uncertain notice, or one needing a new class, to review', () => {
    expect(decideNotice(notice, null, cls(0.69), 'hmos')).toEqual({ match: 'none', productName: null, createCompany: false, review: 'pending' });
    expect(decideNotice(notice, null, cls(0.9, true), 'hmos').review).toBe('pending');
    expect(decideNotice(notice, null, { ...cls(0.9), classIds: [] }, null).review).toBe('pending');
  });

  it('only lists a confident notice outside the watched classes, or one the model could not classify', () => {
    expect(decideNotice(notice, null, cls(0.9), null)).toEqual({ match: 'none', productName: null, createCompany: false, review: 'none' });
    expect(decideNotice(notice, null, null, null)).toEqual({ match: 'none', productName: null, createCompany: false, review: 'none' });
    expect(decideNotice({ ...notice, notifierName: null }, null, cls(0.9), 'hmos').match).toBe('none');
  });

  it('isConfident needs a class, ≥ 0.70 and no proposal', () => {
    expect(isConfident(cls(0.7))).toBe(true);
    expect(isConfident(cls(0.699))).toBe(false);
    expect(isConfident(cls(0.9, true))).toBe(false);
    expect(isConfident(null)).toBe(false);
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
