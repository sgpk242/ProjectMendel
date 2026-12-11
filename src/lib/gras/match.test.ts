import { describe, expect, it } from 'vitest';

import { decideNotice, developerDetail } from './match';

const cls = (confidence: number, { proposed = false, classIds = ['hmos'] } = {}) => ({
  classIds,
  confidence,
  shortName: '3-FL',
  moleculeClass: null,
  proposedClass: proposed ? { name: 'Fucosylated sugars', parentId: 'infant_medical_nutrition', reason: null } : null,
  isFamily: false,
});

describe('decideNotice', () => {
  const notice = { substance: '3-fucosyllactose produced by E. coli K-12', notifierName: 'Cataya Bio (Shanghai) Co., Ltd.' };

  it('records a known notifier whatever the class map says, even without an answer', () => {
    expect(decideNotice(notice, 'c1', cls(0.1))).toEqual({ action: 'company', productName: '3-FL' });
    expect(decideNotice(notice, 'c1', null)).toEqual({ action: 'company', productName: notice.substance });
  });

  it('adds a new company at 0.70 or above in an existing class', () => {
    expect(decideNotice(notice, null, cls(0.7))).toEqual({ action: 'add', productName: '3-FL' });
    expect(decideNotice(notice, null, cls(0.99)).action).toBe('add');
  });

  it('sends 0.40–0.70, a proposed new class, or a missing notifier to review', () => {
    expect(decideNotice(notice, null, cls(0.69))).toEqual({ action: 'review', productName: null });
    expect(decideNotice(notice, null, cls(0.4)).action).toBe('review');
    expect(decideNotice(notice, null, cls(0.95, { proposed: true })).action).toBe('review');
    expect(decideNotice(notice, null, cls(0.6, { proposed: true, classIds: [] })).action).toBe('review');
    expect(decideNotice({ ...notice, notifierName: null }, null, cls(0.9)).action).toBe('review');
  });

  it('ignores below 0.40 or off the map, and retries when the model gave no answer', () => {
    expect(decideNotice(notice, null, cls(0.39))).toEqual({ action: 'ignore', productName: null });
    expect(decideNotice(notice, null, cls(0.9, { classIds: [] })).action).toBe('ignore');
    expect(decideNotice(notice, null, null)).toEqual({ action: 'retry', productName: null });
  });
});

describe('decideNotice: families', () => {
  const notice = { substance: 'Probiotic cultures', notifierName: 'Some Co' };
  it('sends a family to review instead of adding it, by the model or by its name', () => {
    expect(decideNotice(notice, null, { ...cls(0.9), shortName: 'Lacticaseibacillus rhamnosus HN001', isFamily: true }).action).toBe('review');
    expect(decideNotice(notice, null, { ...cls(0.9), shortName: 'probiotics' }).action).toBe('review');
    expect(decideNotice(notice, null, { ...cls(0.3), isFamily: true }).action).toBe('ignore');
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
