import { describe, expect, it } from 'vitest';

import { formatPctRange, formatUsdM, formatUsdRange, summarizeMarket, type EstimateRow } from './market-summary';

const row = (over: Partial<EstimateRow>): EstimateRow => ({
  scope: 'product',
  scope_label: null,
  published_year: 2025,
  base_year: 2024,
  base_value_usd_m: null,
  forecast_year: null,
  forecast_value_usd_m: null,
  cagr_pct: null,
  geographies: [],
  largest_region: null,
  ...over,
});

describe('summarizeMarket', () => {
  it('returns null without estimates', () => {
    expect(summarizeMarket([], 2026)).toBeNull();
  });

  it('shows the range across recent estimates and ranks regions', () => {
    const summary = summarizeMarket(
      [
        row({ base_value_usd_m: 300, forecast_year: 2030, forecast_value_usd_m: 800, cagr_pct: 15, geographies: ['North America', 'Europe'], largest_region: 'North America' }),
        row({ base_year: 2025, base_value_usd_m: 450, forecast_year: 2032, forecast_value_usd_m: 1200, cagr_pct: 9.5, geographies: ['europe', 'Asia Pacific'], largest_region: 'North America' }),
        row({ base_value_usd_m: null, cagr_pct: 12 }),
        // Old estimate: left out while recent ones exist.
        row({ published_year: 2018, base_year: 2017, base_value_usd_m: 50 }),
      ],
      2026,
    );
    expect(summary).toMatchObject({
      categoryLabel: null,
      count: 3,
      current: { min: 300, max: 450 },
      currentYears: { min: 2024, max: 2025 },
      forecast: { min: 800, max: 1200 },
      forecastYears: { min: 2030, max: 2032 },
      cagr: { min: 9.5, max: 15 },
      largestRegion: 'North America',
    });
    expect(summary!.regions).toEqual(['Europe', 'Asia Pacific', 'North America']);
  });

  it('falls back to old estimates when there are no recent ones', () => {
    const summary = summarizeMarket([row({ published_year: 2015, base_year: 2014, base_value_usd_m: 20 })], 2026);
    expect(summary?.current).toEqual({ min: 20, max: 20 });
  });

  it('uses category estimates only when there are no product ones', () => {
    const category = row({ scope: 'category', scope_label: 'high-intensity sweeteners', base_value_usd_m: 3000 });
    expect(summarizeMarket([category], 2026)?.categoryLabel).toBe('high-intensity sweeteners');
    expect(summarizeMarket([category, row({ base_value_usd_m: 10 })], 2026)?.current).toEqual({ min: 10, max: 10 });
  });

  it('leaves the value range empty when no estimate states USD', () => {
    const summary = summarizeMarket([row({ cagr_pct: 7 })], 2026);
    expect(summary?.current).toBeNull();
    expect(summary?.cagr).toEqual({ min: 7, max: 7 });
  });
});

describe('formatting', () => {
  it('formats money and percent ranges', () => {
    expect(formatUsdM(850)).toBe('$850M');
    expect(formatUsdM(1234)).toBe('$1.2B');
    expect(formatUsdM(0.45)).toBe('$0.5M');
    expect(formatUsdRange({ min: 300, max: 1500 })).toBe('$300M–$1.5B');
    expect(formatPctRange({ min: 6, max: 9.25 })).toBe('6–9.3%');
    expect(formatPctRange({ min: 7, max: 7 })).toBe('7%');
  });
});
