import { describe, it, expect } from 'vitest';
import { runMonteCarlo, mulberry32, type MonteCarloParams } from '../../engine/monte-carlo.js';

/**
 * Partial-year Social Security. With zero return, zero inflation and zero
 * income growth, the ending balance is portfolio + income received - costs,
 * so the unpaid months can be checked by hand.
 */
function params(extra: Partial<MonteCarloParams> = {}): MonteCarloParams {
  return {
    portfolio: 500_000,
    monthlyIncome: 4_000, // 3,000 Social Security + 1,000 pension
    ssMonthlyIncome: 3_000,
    baseCost: 5_000,
    isForeign: false,
    fxDrift: 0,
    runs: 3,
    years: 3,
    meanReturn: 0,
    volReturn: 0,
    meanInflation: 0,
    volInflation: 0,
    currVol: 0,
    incGrowth: 0,
    returnMode: 'normal',
    seededRandom: mulberry32(1),
    ...extra,
  };
}

const FULL = 500_000 + 3 * 12 * 4_000 - 3 * 12 * 5_000;

describe('ssStartMonth', () => {
  it('no start month means a full first year', () => {
    expect(runMonteCarlo(params()).median).toBeCloseTo(FULL, 6);
    expect(runMonteCarlo(params({ ssStartMonth: 0 })).median).toBeCloseTo(FULL, 6);
  });

  it('a March first check leaves two checks out of year 0 only', () => {
    const r = runMonteCarlo(params({ ssStartMonth: 2 }));
    expect(r.median).toBeCloseTo(FULL - 2 * 3_000, 6);
  });

  it('a start later than year 0 skips whole years, then part of one', () => {
    const r = runMonteCarlo(params({ ssStartMonth: 15 })); // April of year 1
    expect(r.median).toBeCloseTo(FULL - 15 * 3_000, 6);
  });

  it('other income is not delayed', () => {
    const r = runMonteCarlo(params({ ssStartMonth: 12 }));
    expect(r.median).toBeCloseTo(FULL - 12 * 3_000, 6); // the pension still pays all year
  });

  it('does nothing without an ssMonthlyIncome slice', () => {
    const r = runMonteCarlo(params({ ssMonthlyIncome: undefined, ssStartMonth: 6 }));
    expect(r.median).toBeCloseTo(FULL, 6);
  });
});
