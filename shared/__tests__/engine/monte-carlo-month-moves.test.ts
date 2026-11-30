import { describe, it, expect } from 'vitest';
import { runMonteCarlo, mulberry32, moveStartMonth, type MonteCarloParams, type LocationMove } from '../../engine/monte-carlo.js';

/**
 * Month-level moves. With zero return, zero inflation and zero income the
 * ending balance is simply: portfolio - sum of each year's costs - move costs.
 * That makes the month-weighting checkable by hand.
 */
const COBRA = { monthly: 2_400, subsidyEligible: false, months: 11 };

function us(fromYear: number, nonHealthcareBase: number, extra: Partial<LocationMove> = {}): LocationMove {
  return {
    fromYear,
    baseCost: 0,
    isForeign: false,
    isUS: true,
    nonHealthcareBase,
    monthlyIncomeTax: 0,
    medicareMonthly: 600,
    acaUnsubsidizedMonthly: 1_200,
    acaSubsidyCapPct: 0.085,
    magiAnnual: 0, // zero MAGI: the benchmark is priced at full sticker
    ...extra,
  };
}

function abroad(fromYear: number, fromMonth: number | undefined, extra: Partial<LocationMove> = {}): LocationMove {
  return {
    fromYear,
    fromMonth,
    baseCost: 0,
    isForeign: false, // USD economy: no FX in the arithmetic
    isUS: false,
    nonHealthcareBase: 500,
    monthlyIncomeTax: 0,
    foreignHealthcareMonthly: 100,
    ...extra,
  };
}

function params(moveSchedule: LocationMove[], extra: Partial<MonteCarloParams> = {}): MonteCarloParams {
  return {
    portfolio: 1_000_000,
    monthlyIncome: 0,
    baseCost: 0,
    isForeign: false,
    fxDrift: 0,
    runs: 3,
    years: 2,
    meanReturn: 0,
    volReturn: 0,
    meanInflation: 0,
    volInflation: 0,
    currVol: 0,
    incGrowth: 0,
    returnMode: 'normal',
    adultBirthYears: [1990, 1990], // under 65 throughout
    simStartYear: 2027,
    subsidyRegime: 'cliff',
    magiAnnual: 0,
    moveSchedule,
    seededRandom: mulberry32(1),
    ...extra,
  };
}

describe('moveStartMonth', () => {
  it('counts months from the start of the simulation and clamps the month', () => {
    expect(moveStartMonth({ fromYear: 0 } as LocationMove)).toBe(0);
    expect(moveStartMonth({ fromYear: 0, fromMonth: 5 } as LocationMove)).toBe(5);
    expect(moveStartMonth({ fromYear: 2, fromMonth: 8 } as LocationMove)).toBe(32);
    expect(moveStartMonth({ fromYear: 1, fromMonth: 40 } as LocationMove)).toBe(23);
    expect(moveStartMonth({ fromYear: 1, fromMonth: -3 } as LocationMove)).toBe(12);
  });
});

describe('month-level moves', () => {
  it('prices three locations inside year 0 by months, then the last one for a full year', () => {
    const schedule = [
      us(0, 1_000, { preMedicareCoverage: COBRA }),                                  // Jan-May
      us(0, 2_000, { fromMonth: 5, preMedicareCoverage: COBRA, moveCostUSD: 1_000 }), // Jun-Aug
      abroad(0, 8, { moveCostUSD: 2_000 }),                                           // Sep-Dec
    ];
    const r = runMonteCarlo(params(schedule, { carriedCoverage: { monthly: 2_400, months: 11 } }));
    // Year 0: 5 x (1000 + 2400) + 3 x (2000 + 2400) + 4 x (500 + 100) + 3 carried months x 2400
    const year0 = 5 * 3_400 + 3 * 4_400 + 4 * 600 + 3 * 2_400;
    // Year 1: the foreign location for 12 months, carried coverage over.
    const year1 = 12 * 600;
    expect(year0).toBe(39_800);
    expect(r.median).toBeCloseTo(1_000_000 - year0 - year1 - 1_000 - 2_000, 6);
  });

  it('a move later in the schedule can also start mid-year', () => {
    const r = runMonteCarlo(params([us(0, 1_000), abroad(1, 6)], { years: 3 }));
    const year0 = 12 * (1_000 + 1_200);
    const year1 = 6 * (1_000 + 1_200) + 6 * 600;
    const year2 = 12 * 600;
    expect(r.median).toBeCloseTo(1_000_000 - year0 - year1 - year2, 6);
  });

  it('coverage that ends mid-year falls back to the benchmark for the remaining months', () => {
    const r = runMonteCarlo(params([us(0, 1_000, { preMedicareCoverage: { monthly: 2_400, subsidyEligible: false, months: 7 } })]));
    const year0 = 12 * 1_000 + 7 * 2_400 + 5 * 1_200;
    const year1 = 12 * (1_000 + 1_200);
    expect(r.median).toBeCloseTo(1_000_000 - year0 - year1, 6);
  });

  it('carried coverage is not added when no month of it remains', () => {
    const withIt = runMonteCarlo(params([us(0, 1_000), abroad(1, 0)], { carriedCoverage: { monthly: 2_400, months: 12 } }));
    const without = runMonteCarlo(params([us(0, 1_000), abroad(1, 0)]));
    expect(withIt.median).toBe(without.median);
  });

  it('whole-year schedules are unchanged by fromMonth: 0', () => {
    const plain = runMonteCarlo(params([us(0, 1_000), abroad(1, undefined)], { years: 3 }));
    const zero = runMonteCarlo(params([us(0, 1_000), abroad(1, 0)], { years: 3 }));
    expect(zero.median).toBe(plain.median);
  });

  it('a second year-0 entry with no start month is still ignored (legacy)', () => {
    const one = runMonteCarlo(params([us(0, 1_000)]));
    const two = runMonteCarlo(params([us(0, 1_000), abroad(0, undefined)]));
    expect(two.median).toBe(one.median);
  });
});
