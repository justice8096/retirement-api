import { describe, it, expect } from 'vitest';
import { runMonteCarlo, mulberry32, type MonteCarloParams } from '../../engine/monte-carlo.js';

/**
 * taxVoluntaryDraws: bracket tax on the spending funded from pre-tax money.
 * Owner born 1990, so no RMD fires; every effect comes from the voluntary draw.
 * Deterministic: runs 1, zero returns and inflation, seeded RNG.
 */
function baseParams(overrides: Partial<MonteCarloParams> = {}): MonteCarloParams {
  return {
    portfolio: 1_000_000,
    monthlyIncome: 2_000,
    ssMonthlyIncome: 2_000,
    baseCost: 8_000,
    isForeign: false,
    fxDrift: 0,
    runs: 1,
    years: 1,
    meanReturn: 0,
    volReturn: 0,
    meanInflation: 0,
    volInflation: 0,
    currVol: 0,
    incGrowth: 0,
    simStartYear: 2028,
    rmdEnabled: true,
    adultBirthYears: [1990],
    rmdTaxMode: 'bracket',
    seededRandom: mulberry32(1),
    ...overrides,
  };
}

describe('taxVoluntaryDraws', () => {
  it('is off by default and leaves results untouched', () => {
    const off = runMonteCarlo(baseParams());
    const explicitOff = runMonteCarlo(baseParams({ taxVoluntaryDraws: false }));
    expect(explicitOff.results).toEqual(off.results);
    expect(off.median).toBe(1_000_000 - 72_000);
    expect(off.rmd?.meanVoluntaryDrawByYear?.[0]).toBe(72_000);
    expect(off.rmd?.meanVoluntaryTaxByYear?.[0]).toBe(0);
  });

  it('deducts the bracket tax on the draw from the balance', () => {
    const off = runMonteCarlo(baseParams());
    const on = runMonteCarlo(baseParams({ taxVoluntaryDraws: true }));
    const tax = on.rmd?.meanVoluntaryTaxByYear?.[0] ?? 0;
    expect(tax).toBeGreaterThan(0);
    // A $72k draw plus $24k SS cannot be taxed above the 22% bracket.
    expect(tax).toBeLessThan(72_000 * 0.22);
    expect(on.median).toBeCloseTo(off.median - tax, 6);
  });

  it('charges nothing when the draw sits under the standard deduction', () => {
    // $12k draw with $24k SS: provisional income below the SS threshold, ordinary
    // income below the standard deduction.
    const on = runMonteCarlo(baseParams({ baseCost: 3_000, taxVoluntaryDraws: true }));
    expect(on.rmd?.meanVoluntaryDrawByYear?.[0]).toBe(12_000);
    expect(on.rmd?.meanVoluntaryTaxByYear?.[0]).toBe(0);
  });

  it('taxes larger draws more, and other-first order avoids the tax while non-pre-tax money lasts', () => {
    const small = runMonteCarlo(baseParams({ baseCost: 6_000, taxVoluntaryDraws: true }));
    const big = runMonteCarlo(baseParams({ baseCost: 10_000, taxVoluntaryDraws: true }));
    expect(big.rmd!.meanVoluntaryTaxByYear![0]).toBeGreaterThan(small.rmd!.meanVoluntaryTaxByYear![0]);
    const otherFirst = runMonteCarlo(baseParams({
      taxVoluntaryDraws: true, traditionalBalance: 500_000, rmdWithdrawalOrder: 'other-first',
    }));
    expect(otherFirst.rmd?.meanVoluntaryDrawByYear?.[0]).toBe(0);
    expect(otherFirst.rmd?.meanVoluntaryTaxByYear?.[0]).toBe(0);
  });

  it('is ignored when rmdEnabled is false', () => {
    const a = runMonteCarlo(baseParams({ rmdEnabled: false }));
    const b = runMonteCarlo(baseParams({ rmdEnabled: false, taxVoluntaryDraws: true }));
    expect(b.results).toEqual(a.results);
    expect(b.rmd).toBeUndefined();
  });
});