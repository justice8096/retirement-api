/**
 * Tests for POST /api/simulate — the server-side Monte Carlo endpoint that
 * backs the retirement MCP. Covers the route (validation, shape, caps) and
 * the engine's determinism + directional sanity.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import simulateRoutes from '../routes/simulate.js';
import { runMonteCarlo, mulberry32 } from '#shared/engine/monte-carlo.js';

describe('POST /api/simulate', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify({ logger: false });
    await app.register(simulateRoutes, { prefix: '/api/simulate' });
  });

  afterEach(async () => {
    await app.close();
  });

  const post = (body: unknown) =>
    app.inject({ method: 'POST', url: '/api/simulate', payload: body });

  it('runs a scenario and returns success rate + ordered percentiles', async () => {
    const res = await post({ portfolio: 1_000_000, annualSpending: 50_000, years: 30, seed: 42 });
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.successPct).toBeGreaterThanOrEqual(0);
    expect(b.successPct).toBeLessThanOrEqual(100);
    expect(b.p5).toBeLessThanOrEqual(b.p25);
    expect(b.p25).toBeLessThanOrEqual(b.median);
    expect(b.median).toBeLessThanOrEqual(b.p75);
    expect(b.p75).toBeLessThanOrEqual(b.p95);
    expect(b.sampleCount).toBe(2_000);
  });

  it('is deterministic for a fixed seed', async () => {
    const body = { portfolio: 1_000_000, annualSpending: 50_000, years: 30, seed: 7 };
    const a = (await post(body)).json();
    const b = (await post(body)).json();
    expect(a.successPct).toBe(b.successPct);
    expect(a.median).toBe(b.median);
    expect(a.p5).toBe(b.p5);
  });

  it('is deterministic for a fixed seed in bootstrap mode (Codex P2)', async () => {
    const body = { portfolio: 1_000_000, annualSpending: 50_000, years: 30, returnMode: 'bootstrap', seed: 7 };
    const a = (await post(body)).json();
    const b = (await post(body)).json();
    expect(a.successPct).toBe(b.successPct);
    expect(a.median).toBe(b.median);
    expect(a.p5).toBe(b.p5);
  });

  it('rejects a missing required field with 400', async () => {
    const res = await post({ annualSpending: 50_000, years: 30 }); // no portfolio
    expect(res.statusCode).toBe(400);
  });

  it('rejects runs above the cap with 400', async () => {
    const res = await post({ portfolio: 1_000_000, annualSpending: 50_000, years: 30, runs: 999_999 });
    expect(res.statusCode).toBe(400);
  });

  it('directional sanity: rich+frugal beats poor+spendy', async () => {
    const comfy = (await post({ portfolio: 2_000_000, annualSpending: 40_000, years: 30, seed: 1 })).json();
    const strained = (await post({ portfolio: 300_000, annualSpending: 60_000, years: 30, seed: 1 })).json();
    expect(comfy.successPct).toBeGreaterThan(strained.successPct);
    expect(comfy.successPct).toBeGreaterThan(90);
    expect(strained.successPct).toBeLessThan(50);
  });
});

describe('engine determinism (mulberry32)', () => {
  it('same seed → byte-identical ending balances', () => {
    const mk = (seed: number) => ({
      portfolio: 800_000, monthlyIncome: 0, baseCost: 45_000 / 12,
      isForeign: false, fxDrift: 0, runs: 500, years: 30,
      meanReturn: 0.06, volReturn: 0.12, meanInflation: 0.025, volInflation: 0.01,
      currVol: 0, incGrowth: 0, returnMode: 'normal' as const, seededRandom: mulberry32(seed),
    });
    const a = runMonteCarlo(mk(123));
    const b = runMonteCarlo(mk(123));
    expect(a.results).toEqual(b.results);
    expect(a.successRate).toBe(b.successRate);
  });
});

describe('POST /api/simulate — pet/dependent cost curves', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify({ logger: false });
    await app.register(simulateRoutes, { prefix: '/api/simulate' });
  });

  afterEach(async () => {
    await app.close();
  });

  const post = (body: unknown) =>
    app.inject({ method: 'POST', url: '/api/simulate', payload: body });

  // Zero return / vol / inflation / income so balance arithmetic is exact.
  const flatBody = {
    portfolio: 100_000, annualSpending: 0, years: 3, runs: 3,
    meanReturn: 0, volReturn: 0, meanInflation: 0, volInflation: 0, seed: 42,
  };

  it('applies supplied curves to the simulation', async () => {
    const without = (await post(flatBody)).json();
    const res = await post({
      ...flatBody, petCostByYear: [1_200, 0, 600], dependentCostByYear: [0, 2_400, 0],
    });
    expect(res.statusCode).toBe(200);
    const withCurves = res.json();
    expect(without.median).toBe(100_000);
    expect(withCurves.median).toBe(100_000 - 4_200);
    expect(withCurves.inputs.petCurveYears).toBe(3);
    expect(withCurves.inputs.dependentCurveYears).toBe(3);
  });

  it('rejects negative entries and over-long arrays', async () => {
    const bad1 = await post({ portfolio: 1, annualSpending: 1, years: 1, petCostByYear: [-5] });
    expect(bad1.statusCode).toBe(400);
    const bad2 = await post({
      portfolio: 1, annualSpending: 1, years: 1,
      dependentCostByYear: new Array(101).fill(0),
    });
    expect(bad2.statusCode).toBe(400);
  });
});

describe('SS scheduled-cut fields (spec 2026-08-29)', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = Fastify({ logger: false });
    await app.register(simulateRoutes, { prefix: '/api/simulate' });
  });
  afterEach(async () => { await app.close(); });
  const post = (body: unknown) =>
    app.inject({ method: 'POST', url: '/api/simulate', payload: body });

  const deterministic = {
    portfolio: 500_000, annualSpending: 36_000, annualIncome: 24_000,
    years: 1, runs: 1, meanReturn: 0, volReturn: 0, meanInflation: 0,
    volInflation: 0, seed: 1,
  };

  it('models the cut from the calendar year, echoing the inputs', async () => {
    const thisYear = new Date().getFullYear();
    // Cut already active (calendar year = current): SS slice 12000/yr →
    // income 1000 non-SS + 1000*0.77 SS = 1770/mo → 500000 + 21240 - 36000.
    const res = await post({
      ...deterministic, ssAnnualIncome: 12_000, ssCutCalendarYear: thisYear,
    });
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.median).toBe(485_240);
    expect(b.inputs.ssAnnualIncome).toBe(12_000);
    expect(b.inputs.ssCutCalendarYear).toBe(thisYear);
    expect(b.inputs.ssCutPct).toBe(0.23);
  });

  it('does not cut before the calendar year arrives', async () => {
    const nextYear = new Date().getFullYear() + 1;
    const res = await post({
      ...deterministic, ssAnnualIncome: 12_000, ssCutCalendarYear: nextYear,
    });
    // years:1 ends before the cut year → baseline math.
    expect(res.json().median).toBe(488_000);
  });

  it('defaults: no ssAnnualIncome ⇒ no cut, legacy result', async () => {
    const res = await post(deterministic);
    expect(res.json().median).toBe(488_000);
    expect(res.json().inputs.ssAnnualIncome).toBe(0);
  });

  it('rejects SS income above total income with a plain-language envelope', async () => {
    const res = await post({ ...deterministic, ssAnnualIncome: 30_000 });
    expect(res.statusCode).toBe(400);
    const d = res.json().details.find((x: { field: string }) => x.field === 'ssAnnualIncome');
    expect(d.fieldLabel).toBe('Social Security income');
    expect(d.message).toBe('Social Security income cannot exceed total income.');
  });

  describe('one-off events and delayed Social Security', () => {
    const flat = {
      portfolio: 500_000, annualSpending: 36_000, annualIncome: 24_000, years: 2, runs: 1,
      meanReturn: 0, volReturn: 0, meanInflation: 0, volInflation: 0, seed: 1,
    };

    it('applies one-time expenses and incomes in their year', async () => {
      const base = (await post(flat)).json();
      const ev = (await post({
        ...flat,
        oneTimeExpenses: [{ year: 0, amountUSD: 60_000, label: 'bridge year' }],
        oneTimeIncomes: [{ year: 1, amountUSD: 150_000, label: 'house sale', inflate: false }],
      })).json();
      expect(base.median).toBe(500_000 - 24_000);
      expect(ev.median).toBe(500_000 - 24_000 - 60_000 + 150_000);
      expect(ev.inputs.oneTimeExpenses).toBe(1);
      expect(ev.inputs.oneTimeIncomes).toBe(1);
    });

    it('rejects an event past the horizon', async () => {
      const res = await post({ ...flat, oneTimeIncomes: [{ year: 2, amountUSD: 1 }] });
      expect(res.statusCode).toBe(400);
    });

    it('delays the Social Security slice by ssStartMonth', async () => {
      const body = { ...flat, years: 1, ssAnnualIncome: 24_000, ssCutPct: 0 };
      const now = (await post(body)).json();
      const feb = (await post({ ...body, ssStartMonth: 1 })).json();
      expect(now.median - feb.median).toBe(2_000);
      expect(feb.inputs.ssStartMonth).toBe(1);
    });

    it('rejects ssStartMonth without ssAnnualIncome', async () => {
      const res = await post({ ...flat, ssStartMonth: 1 });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('RMD / Roth conversion / IRMAA pass-through', () => {
    const base = {
      portfolio: 500_000, annualSpending: 36_000, annualIncome: 24_000, ssAnnualIncome: 24_000,
      years: 3, runs: 1, meanReturn: 0, volReturn: 0, meanInflation: 0, volInflation: 0, seed: 1,
      simStartYear: 2027,
    };

    it('omits the rmd block when rmdEnabled is false', async () => {
      const b = (await post(base)).json();
      expect(b.rmd).toBeUndefined();
      expect(b.inputs.rmdEnabled).toBe(false);
    });

    it('rejects rmdEnabled without adultBirthYears', async () => {
      const res = await post({ ...base, rmdEnabled: true });
      expect(res.statusCode).toBe(400);
    });

    it('rejects a traditionalBalance array that does not match adultBirthYears', async () => {
      const res = await post({ ...base, rmdEnabled: true, adultBirthYears: [1950, 1955], traditionalBalance: [1] });
      expect(res.statusCode).toBe(400);
    });

    it('rejects taxVoluntaryDraws without rmdEnabled', async () => {
      const res = await post({ ...base, taxVoluntaryDraws: true });
      expect(res.statusCode).toBe(400);
    });

    it('taxes voluntary pre-tax draws when taxVoluntaryDraws is set', async () => {
      const body = { ...base, years: 1, annualSpending: 96_000, rmdEnabled: true, adultBirthYears: [1990], rmdTaxMode: 'bracket' };
      const off = (await post(body)).json();
      const on = (await post({ ...body, taxVoluntaryDraws: true })).json();
      expect(off.rmd.totalVoluntaryDraws).toBe(72_000);
      expect(off.rmd.totalVoluntaryTax).toBe(0);
      expect(on.rmd.totalVoluntaryTax).toBeGreaterThan(0);
      expect(on.rmd.totalTaxAndIrmaa).toBe(on.rmd.totalVoluntaryTax);
      // Both sides are rounded separately, so allow a dollar.
      expect(Math.abs(off.median - on.median - on.rmd.totalVoluntaryTax)).toBeLessThanOrEqual(1);
      expect(on.inputs.taxVoluntaryDraws).toBe(true);
    });

    it('returns the rmd digest with flat-rate arithmetic matching the engine', async () => {
      // Owner born 1950 (age 77 in 2027): RMD 500000/22.9 = 21834.06, voluntary draw 12000,
      // excess 9834.06 taxed at 22% = 2163.49.
      const b = (await post({ ...base, rmdEnabled: true, adultBirthYears: [1950] })).json();
      expect(b.rmd).toBeDefined();
      expect(b.rmd.firstRmdSimYear).toBe(0);
      expect(b.rmd.meanGrossByYear[0]).toBe(21_834);
      expect(b.rmd.meanTaxByYear[0]).toBe(2_163);
      expect(b.rmd.afterTax.median).toBeLessThan(b.median);
      expect(b.rmd.totalIrmaa).toBe(0);
      expect(b.inputs.rmdTaxMode).toBe('flat');
    });

    it('applies conversions, bracket mode and IRMAA', async () => {
      const b = (await post({
        ...base, rmdEnabled: true, adultBirthYears: [1950], rmdTaxMode: 'bracket',
        rothConversionByYear: [50_000], irmaaEnabled: true, irmaaPriorMagi: [200_000, 200_000],
      })).json();
      expect(b.rmd.meanConversionByYear[0]).toBe(50_000);
      expect(b.rmd.totalConversions).toBe(50_000);
      // Tier 3 single (2027 CMS): (335.00 + 64.00) * 12 = 4788 for the two prior-MAGI years
      expect(b.rmd.meanIrmaaByYear.slice(0, 2)).toEqual([4_788, 4_788]);
      expect(b.inputs.rmdTaxMode).toBe('bracket');
      expect(b.inputs.conversionYears).toBe(1);
    });

    it('fill-bracket mode converts the headroom under the ceiling and ignores the schedule', async () => {
      // Single filer born 1990, 12000 voluntary draw, 24000 SS: 36225 fills the 12% bracket (2027 tables), tax 5987.
      const b = (await post({
        ...base, rmdEnabled: true, adultBirthYears: [1990],
        rothConversionMode: 'fill-bracket', rothConversionBracketCeiling: 0.12, rothConversionByYear: [999_999],
      })).json();
      expect(b.rmd.meanConversionByYear[0]).toBeGreaterThanOrEqual(36_224);
      expect(b.rmd.meanConversionByYear[0]).toBeLessThanOrEqual(36_226);
      expect(b.rmd.meanConversionTaxByYear[0]).toBe(5_987);
      expect(b.rmd.totalConversionTax).toBe(3 * 5_987); // three sim years, all under the RMD age
      expect(b.inputs.rothConversionMode).toBe('fill-bracket');
      expect(b.inputs.rothConversionBracketCeiling).toBe(0.12);
    });

    it('rejects a ceiling that is not a bracket rate', async () => {
      const res = await post({ ...base, rmdEnabled: true, adultBirthYears: [1990], rothConversionMode: 'fill-bracket', rothConversionBracketCeiling: 0.15 });
      expect(res.statusCode).toBe(400);
    });

    it('compareWithoutConversions returns both legs on a common seed plus the delta', async () => {
      const b = (await post({
        ...base, rmdEnabled: true, adultBirthYears: [1990], rmdTaxMode: 'bracket',
        rothConversionMode: 'fill-bracket', rothConversionBracketCeiling: 0.12, compareWithoutConversions: true,
      })).json();
      expect(b.withoutConversions).toBeDefined();
      expect(b.withoutConversions.rmd.totalConversions).toBe(0);
      expect(b.rmd.totalConversions).toBeGreaterThan(0);
      expect(b.rothDelta.totalConversionTax).toBe(3 * 5_987);
      expect(b.rothDelta.median).toBe(b.median - b.withoutConversions.median);
      expect(b.inputs.compareWithoutConversions).toBe(true);
      expect(typeof b.inputs.seed).toBe('number');
    });

    it('netLifetimeTax counts the voluntary-draw tax difference when taxVoluntaryDraws is on', async () => {
      const b = (await post({
        ...base, rmdEnabled: true, adultBirthYears: [1990], rmdTaxMode: 'bracket', taxVoluntaryDraws: true,
        rothConversionMode: 'fill-bracket', rothConversionBracketCeiling: 0.12, compareWithoutConversions: true,
      })).json();
      const d = (a: number, c: number) => Math.round(a - c);
      expect(b.rothDelta.voluntaryTaxSaved).toBe(d(b.withoutConversions.rmd.totalVoluntaryTax, b.rmd.totalVoluntaryTax));
      expect(b.rothDelta.netLifetimeTax).toBeCloseTo(
        b.rothDelta.rmdTaxSaved + b.rothDelta.irmaaSaved + b.rothDelta.voluntaryTaxSaved - b.rothDelta.totalConversionTax, 6);
    });

    it('voluntaryTaxSaved is zero when taxVoluntaryDraws is off', async () => {
      const b = (await post({
        ...base, rmdEnabled: true, adultBirthYears: [1990], rmdTaxMode: 'bracket',
        rothConversionMode: 'fill-bracket', rothConversionBracketCeiling: 0.12, compareWithoutConversions: true,
      })).json();
      expect(b.rothDelta.voluntaryTaxSaved).toBe(0);
      expect(b.rothDelta.netLifetimeTax).toBeCloseTo(
        b.rothDelta.rmdTaxSaved + b.rothDelta.irmaaSaved - b.rothDelta.totalConversionTax, 6);
    });

    it('compareWithoutConversions is inert without rmdEnabled', async () => {
      const b = (await post({ ...base, compareWithoutConversions: true })).json();
      expect(b.withoutConversions).toBeUndefined();
      expect(b.inputs.compareWithoutConversions).toBe(false);
    });
  });

});
