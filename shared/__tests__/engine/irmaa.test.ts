import { describe, it, expect } from 'vitest';
import { irmaaTier, irmaaMonthlySurcharge } from '../../engine/irmaa.js';

describe('irmaaTier (2027 CMS thresholds)', () => {
  it('maps MAGI to tiers for joint and single filers', () => {
    expect(irmaaTier(224_000, 'mfj')).toBe(0);
    expect(irmaaTier(224_001, 'mfj')).toBe(1);
    expect(irmaaTier(354_000, 'mfj')).toBe(2);
    expect(irmaaTier(750_001, 'mfj')).toBe(5);
    expect(irmaaTier(749_999, 'mfj')).toBe(4);
    expect(irmaaTier(750_000, 'mfj')).toBe(5);
    expect(irmaaTier(499_999, 'single')).toBe(4);
    expect(irmaaTier(500_000, 'single')).toBe(5);
    expect(irmaaTier(212_000, 'single')).toBe(3);
    expect(irmaaTier(112_000, 'single')).toBe(0);
    expect(irmaaTier(200_000, 'single')).toBe(3);
  });
  it('scales thresholds by the index factor', () => {
    expect(irmaaTier(440_000, 'mfj', 2)).toBe(0);
    expect(irmaaTier(450_000, 'mfj', 2)).toBe(1);
  });
});

describe('irmaaMonthlySurcharge', () => {
  it('adds Part B and Part D surcharges per tier', () => {
    expect(irmaaMonthlySurcharge(0)).toBe(0);
    expect(irmaaMonthlySurcharge(1)).toBeCloseTo(99.10, 6);
    expect(irmaaMonthlySurcharge(1, false)).toBeCloseTo(83.70, 6);
    expect(irmaaMonthlySurcharge(3, true, 2)).toBeCloseTo(798, 6);
    expect(irmaaMonthlySurcharge(99)).toBeCloseTo(598.80, 6);
  });
});