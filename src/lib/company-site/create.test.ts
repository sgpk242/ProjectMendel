import { describe, expect, it, vi } from 'vitest';

import { prepareNewCompany } from './create';

const existing = [{ id: 'c1', name: 'ADM', name_normalized: 'adm', website: 'https://www.adm.com/' }];
const probe = (finalUrl: string, title: string | null = null, siteName: string | null = null) =>
  vi.fn(async () => ({ finalUrl, title, siteName }));

describe('prepareNewCompany', () => {
  it('names the company from its homepage and keeps the site root', async () => {
    const result = await prepareNewCompany({ url: 'tateandlyle.com/en/about', name: null }, existing, {
      probe: probe('https://www.tateandlyle.com/en', 'Home | Tate & Lyle'),
    });
    expect(result).toEqual({ name: 'Tate & Lyle', nameNormalized: 'tate & lyle', website: 'https://www.tateandlyle.com/', nameGuessed: true });
  });

  it('keeps a typed name', async () => {
    const result = await prepareNewCompany({ url: 'https://perfectday.com', name: '  Perfect  Day ' }, existing, {
      probe: probe('https://perfectday.com/'),
    });
    expect(result).toMatchObject({ name: 'Perfect Day', nameGuessed: false });
  });

  it('refuses a duplicate before reading the site', async () => {
    const p = probe('https://www.adm.com/');
    const result = await prepareNewCompany({ url: 'https://adm.com/en-us', name: null }, existing, { probe: p });
    expect(result).toMatchObject({ status: 409, existing: { id: 'c1', name: 'ADM' } });
    expect(p).not.toHaveBeenCalled();
  });

  it('refuses a duplicate name found on the site', async () => {
    const result = await prepareNewCompany({ url: 'https://www.admworld.com/', name: null }, existing, {
      probe: probe('https://www.admworld.com/', 'ADM'),
    });
    expect(result).toMatchObject({ status: 409 });
  });

  it('refuses a site that redirects to another site', async () => {
    const result = await prepareNewCompany({ url: 'https://www.oldbrand.com', name: null }, existing, {
      probe: probe('https://www.newowner.com/brands/oldbrand'),
    });
    expect(result).toMatchObject({ status: 422 });
    expect((result as { error: string }).error).toContain('https://www.newowner.com/');
  });

  it('falls back to Jina Reader when the site blocks a plain request, and refuses an unreadable one', async () => {
    const readable = await prepareNewCompany({ url: 'https://www.cargill.com', name: null }, existing, {
      probe: vi.fn(async () => null),
      read: vi.fn(async () => ({ url: 'https://www.cargill.com/', title: 'Cargill | Helping the world thrive' })),
    });
    expect(readable).toMatchObject({ name: 'Cargill' });

    const unreadable = await prepareNewCompany({ url: 'https://nowhere.example', name: null }, existing, {
      probe: vi.fn(async () => null),
      read: vi.fn(async () => {
        throw new Error('422');
      }),
    });
    expect(unreadable).toMatchObject({ status: 422 });
  });

  it('refuses something that is not a web address', async () => {
    expect(await prepareNewCompany({ url: 'Cargill', name: null }, existing)).toMatchObject({ status: 400 });
  });
});
