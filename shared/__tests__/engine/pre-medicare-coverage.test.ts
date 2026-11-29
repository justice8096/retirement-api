import { describe, it, expect } from 'vitest';
import {
  resolvePreMedicareCoverage,
  listPreMedicareCoverageOptions,
  coverageYears,
  DEFAULT_PRE_MEDICARE_COVERAGE_ID,
  type CoverageLocationLike,
} from '../../engine/pre-medicare-coverage.js';
import { runMonteCarlo, mulberry32, type MonteCarloParams, type LocationMove } from '../../engine/monte-carlo.js';

const legacy: CoverageLocationLike = {
  monthlyCosts: { healthcarePreMedicare: { typical: 2400 } },
  healthcare: { acaMarketplace: { benchmarkSilverMonthly2Adult: 2400, benchmarkSilverMonthlySingle: 1200 } },
};

const withChoice: CoverageLocationLike = {
  ...legacy,
  healthcare: {
    ...legacy.healthcare,
    preMedicareCoverage: {
      selected: 'ecobra',
      options: [
        { id: 'ecobra', type: 'cobra', label: 'eCOBRA', monthly2Adult: 3609, subsidyEligible: false, maxMonths: 12 },
        { id: 'aca-silver-full-price', type: 'aca', label: 'ACA full price', monthly2Adult: 2400, monthlySingle: 1200, subsidyEligible: false },
        { id: 'aca-silver-subsidized', type: 'aca', label: 'ACA with credit', monthly2Adult: 2400, subsidyEligible: true },
      ],
    },
  },
};

describe('resolvePreMedicareCoverage', () => {
  it('falls back to the ACA benchmark, subsidy-eligible, when no block exists', () => {
    const r = resolvePreMedicareCoverage(legacy);
    expect(r.origin).toBe('default');
    expect(r.id).toBe(DEFAULT_PRE_MEDICARE_COVERAGE_ID);
    expect(r.type).toBe('aca');
    expect(r.monthly2Adult).toBe(2400);
    expect(r.monthlySingle).toBe(1200);
    expect(r.subsidyEligible).toBe(true);
  });

  it('handles null / empty locations without throwing', () => {
    expect(resolvePreMedicareCoverage(null).monthly2Adult).toBe(0);
    expect(resolvePreMedicareCoverage({}).origin).toBe('default');
  });

  it('returns the stored selection', () => {
    const r = resolvePreMedicareCoverage(withChoice);
    expect(r.origin).toBe('selected');
    expect(r.id).toBe('ecobra');
    expect(r.type).toBe('cobra');
    expect(r.monthly2Adult).toBe(3609);
    expect(r.monthlySingle).toBe(1804.5); // defaults to half the couple price
    expect(r.subsidyEligible).toBe(false);
    expect(r.maxMonths).toBe(12);
  });

  it('lets a run-time override win over the stored selection', () => {
    const r = resolvePreMedicareCoverage(withChoice, 'aca-silver-subsidized');
    expect(r.id).toBe('aca-silver-subsidized');
    expect(r.subsidyEligible).toBe(true);
  });

  it('ignores an override that matches no option', () => {
    expect(resolvePreMedicareCoverage(withChoice, 'nope').id).toBe('ecobra');
  });

  it('never marks COBRA subsidy-eligible, even if the data says so', () => {
    const loc: CoverageLocationLike = {
      healthcare: {
        preMedicareCoverage: {
          selected: 'c',
          options: [{ id: 'c', type: 'cobra', label: 'COBRA', monthly2Adult: 3000, subsidyEligible: true }],
        },
      },
    };
    expect(resolvePreMedicareCoverage(loc).subsidyEligible).toBe(false);
  });

  it('uses legacy pricing when options exist but none is selected', () => {
    const loc: CoverageLocationLike = {
      ...legacy,
      healthcare: {
        ...legacy.healthcare,
        preMedicareCoverage: { options: withChoice.healthcare!.preMedicareCoverage!.options },
      },
    };
    expect(resolvePreMedicareCoverage(loc).origin).toBe('default');
  });

  it('drops malformed options', () => {
    const loc = {
      healthcare: {
        preMedicareCoverage: {
          selected: 'bad',
          options: [
            { id: 'bad', type: 'cobra', label: 'x', monthly2Adult: 0, subsidyEligible: false },
            { id: '', type: 'aca', label: 'x', monthly2Adult: 100, subsidyEligible: true },
            { id: 'weird', type: 'hmo', label: 'x', monthly2Adult: 100, subsidyEligible: true },
          ],
        },
      },
    } as unknown as CoverageLocationLike;
    expect(listPreMedicareCoverageOptions(loc)).toHaveLength(0);
    expect(resolvePreMedicareCoverage(loc).origin).toBe('default');
  });
});

describe('coverageYears', () => {
  it('rounds months up to whole years', () => {
    expect(coverageYears(12)).toBe(1);
    expect(coverageYears(18)).toBe(2);
    expect(coverageYears(undefined)).toBeUndefined();
  });
});

// Engine: a chosen non-subsidy coverage must not be discounted by the
// premium tax credit, and must stop applying once its `years` run out.
function segment(extra: Partial<LocationMove>): LocationMove {
  return {
    fromYear: 0,
    baseCost: 0,
    isForeign: false,
    isUS: true,
    nonHealthcareBase: 3_000,
    monthlyIncomeTax: 0,
    medicareMonthly: 600,
    acaUnsubsidizedMonthly: 2_400,
    acaSubsidyCapPct: 0.085,
    magiAnnual: 45_000, // well under the cliff: benchmark would be subsidised
    ...extra,
  };
}

function params(seg: LocationMove): MonteCarloParams {
  return {
    portfolio: 1_500_000,
    monthlyIncome: 0,
    baseCost: 3_000,
    isForeign: false,
    fxDrift: 0,
    runs: 300,
    years: 30,
    meanReturn: 0.05,
    volReturn: 0.10,
    meanInflation: 0.025,
    volInflation: 0.01,
    currVol: 0,
    incGrowth: 0,
    returnMode: 'normal',
    adultBirthYears: [1990, 1990], // under 65 for the whole horizon
    simStartYear: 2027,
    subsidyRegime: 'cliff',
    magiAnnual: 45_000,
    moveSchedule: [seg],
    seededRandom: mulberry32(7),
  };
}

describe('engine: preMedicareCoverage on a segment', () => {
  const subsidised = runMonteCarlo(params(segment({})));

  it('full-price coverage at the same sticker costs more than the subsidised benchmark', () => {
    const fullPrice = runMonteCarlo(params(segment({
      preMedicareCoverage: { monthly: 2_400, subsidyEligible: false },
    })));
    expect(fullPrice.median).toBeLessThan(subsidised.median);
  });

  it('subsidy-eligible chosen coverage at the benchmark price matches the legacy path', () => {
    const same = runMonteCarlo(params(segment({
      preMedicareCoverage: { monthly: 2_400, subsidyEligible: true },
    })));
    expect(same.median).toBe(subsidised.median);
  });

  it('time-limited COBRA falls back to the ACA benchmark after its years', () => {
    const forever = runMonteCarlo(params(segment({
      preMedicareCoverage: { monthly: 3_609, subsidyEligible: false },
    })));
    const oneYear = runMonteCarlo(params(segment({
      preMedicareCoverage: { monthly: 3_609, subsidyEligible: false, years: 1 },
    })));
    expect(oneYear.median).toBeGreaterThan(forever.median);
    expect(oneYear.median).toBeLessThan(subsidised.median);
  });
});
