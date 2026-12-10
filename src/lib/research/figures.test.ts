import { describe, expect, it } from 'vitest';

import { percentOnPage, resolveUnit, toMoneyUnit, unitsOnPage } from './figures';

describe('unitsOnPage', () => {
  it.each([
    ['valued at USD 236.0 million in 2024', 236, ['million']],
    ['a $236M market', 236, ['million']],
    ['USD 1,200 mn', 1200, ['million']],
    ['reach USD 1.1 billion by 2032', 1.1, ['billion']],
    ['US$12.50 bn', 12.5, ['billion']],
    ['236 metric tons', 236, []],
    ['1236 million', 236, []],
    ['2.36 million', 236, []],
  ])('reads %s', (text, value, units) => {
    expect(unitsOnPage(value, text)).toEqual(units);
  });
});

describe('resolveUnit', () => {
  const page = 'USD 236 million in 2024, USD 1.1 billion by 2032';
  it('keeps a correct unit, corrects a wrong one, and rejects absent figures', () => {
    expect(resolveUnit(236, 'million', page)).toBe('million');
    expect(resolveUnit(236, 'billion', page)).toBe('million');
    expect(resolveUnit(236, null, page)).toBe('million');
    expect(resolveUnit(412, 'million', page)).toBeNull();
  });
  it('rejects an ambiguous number unless the model unit is one of the page units', () => {
    const both = 'USD 5 million here, USD 5 billion there';
    expect(resolveUnit(5, 'billion', both)).toBe('billion');
    expect(resolveUnit(5, 'thousand', both)).toBeNull();
  });
});

describe('percentOnPage and toMoneyUnit', () => {
  it('finds growth rates written as percent', () => {
    expect(percentOnPage(21.3, 'a CAGR of 21.3% from 2025')).toBe(true);
    expect(percentOnPage(21.3, 'a CAGR of 21.3 percent')).toBe(true);
    expect(percentOnPage(21, 'a CAGR of 21.3%')).toBe(false);
  });
  it('normalizes unit words', () => {
    expect(toMoneyUnit('Billion')).toBe('billion');
    expect(toMoneyUnit('bn')).toBe('billion');
    expect(toMoneyUnit('dollars')).toBeNull();
  });
});
