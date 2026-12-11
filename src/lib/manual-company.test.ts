import { describe, expect, it } from 'vitest';

import { parseManualCompany } from './manual-company';

describe('parseManualCompany', () => {
  const base = { name: ' Tate & Lyle ', role: 'supplier', evidenceUrl: ' https://www.tateandlyle.com/news/allulose ' };

  it('accepts a company with an evidence URL, trimming fields', () => {
    expect(parseManualCompany({ ...base, detail: '  ' })).toEqual({
      value: { name: 'Tate & Lyle', role: 'supplier', detail: null, evidenceUrl: 'https://www.tateandlyle.com/news/allulose' },
    });
  });

  it('requires the URL', () => {
    expect(parseManualCompany({ ...base, evidenceUrl: undefined })).toHaveProperty('error');
    expect(parseManualCompany({ ...base, evidenceUrl: '' })).toHaveProperty('error');
    expect(parseManualCompany({ ...base, evidenceUrl: 'tateandlyle.com' })).toHaveProperty('error');
    expect(parseManualCompany({ ...base, evidenceUrl: 'ftp://x.test/a' })).toHaveProperty('error');
  });

  it('still checks name and role', () => {
    expect(parseManualCompany({ ...base, name: ' ' })).toEqual({ error: 'name must be a non-empty string' });
    expect(parseManualCompany({ ...base, role: 'owner' })).toHaveProperty('error');
  });
});
