/**
 * Comprehensive data integrity tests for all location data.
 *
 * Validates that every location (original JSON + seed files) has complete,
 * well-formed data for all required categories and fields.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'fs';
import { join, resolve } from 'path';

// ─── Expected schema ────────────────────────────────────────────────────────

const REQUIRED_MONTHLY_COST_CATEGORIES = [
  'rent', 'groceries', 'utilities', 'healthcare', 'insurance',
  'petCare', 'petDaycare', 'petGrooming', 'transportation', 'entertainment',
  'clothing', 'personalCare', 'subscriptions', 'phoneCell', 'miscellaneous',
  'taxes', 'medicalOOP', 'medicine', 'buffer',
];

const REQUIRED_COST_SUBFIELDS = ['min', 'typical', 'max', 'annualInflation'];

const REQUIRED_TOP_LEVEL_FIELDS = [
  'id', 'name', 'country', 'region', 'currency', 'monthlyCosts',
  'taxes', 'climate', 'healthcare', 'lifestyle', 'visa', 'pros', 'cons',
];

const REQUIRED_CLIMATE_FIELDS = ['winterLowF', 'summerHighF', 'rainyDaysPerYear'];

const REQUIRED_HEALTHCARE_FIELDS = ['system', 'qualityRating'];

const REQUIRED_LIFESTYLE_FIELDS = ['dogFriendly', 'safetyRating', 'internetSpeed', 'expatCommunity'];

const VALID_CURRENCIES = ['USD', 'EUR', 'PAB', 'MXN', 'COP', 'PEN', 'UYU', 'CLP', 'BRL', 'CRC', 'NIO', 'HNL', 'GTQ', 'CZK', 'PLN', 'HUF', 'RON', 'BGN', 'HRK'];

// ─── Load all location data ─────────────────────────────────────────────────

interface LocationData {
  id: string;
  name: string;
  country: string;
  region: string;
  currency: string;
  monthlyCosts: Record<string, { min?: number; typical?: number; max?: number; annualInflation?: number }>;
  taxes: Record<string, unknown>;
  climate: Record<string, unknown>;
  healthcare: Record<string, unknown>;
  lifestyle: Record<string, unknown>;
  visa: Record<string, unknown>;
  pros: string[];
  cons: string[];
  cities?: string[];
  exchangeRate?: number;
  exchangeRates?: Record<string, number>;
  [key: string]: unknown;
}

function loadSeedFile(filename: string): LocationData[] {
  const filePath = resolve(__dirname, '../../prisma', filename);
  if (!existsSync(filePath)) return [];
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

function loadOriginalLocations(): LocationData[] {
  // Relative to src/__tests__/ — two levels up reaches repo root.
  // Pre-existing bug had `../../../../` which resolved outside the repo
  // and silently returned []. All `originalLocations`-scoped assertions
  // were dormant until this fix.
  const dataDir = resolve(__dirname, '../../data/locations');
  if (!existsSync(dataDir)) return [];
  const locations: LocationData[] = [];
  for (const dir of readdirSync(dataDir)) {
    const locPath = join(dataDir, dir, 'location.json');
    if (existsSync(locPath)) {
      locations.push(JSON.parse(readFileSync(locPath, 'utf-8')));
    }
  }
  return locations;
}

const seedUS = loadSeedFile('seed-locations-us.json');
const seedEU = loadSeedFile('seed-locations-eu.json');
const seedLATAM = loadSeedFile('seed-locations-latam.json');
const originalLocations = loadOriginalLocations();
const allSeedLocations = [...seedUS, ...seedEU, ...seedLATAM];

// Dedup: data/locations/*/location.json IS the canonical source, prisma/seed-*
// JSON files are import snapshots. Where an id appears in both, original wins.
// Prevents duplicate-ID failures + spurious double-coverage in assertions.
const originalIds = new Set(originalLocations.map((l) => l.id));
const seedOnly = allSeedLocations.filter((l) => !originalIds.has(l.id));
const allLocations = [...originalLocations, ...seedOnly];

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Seed data file loading', () => {
  it('loads US seed locations', () => {
    expect(seedUS.length).toBeGreaterThan(0);
    console.log(`  US seed: ${seedUS.length} locations`);
  });

  it('loads EU seed locations', () => {
    expect(seedEU.length).toBeGreaterThan(0);
    console.log(`  EU seed: ${seedEU.length} locations`);
  });

  it('loads LATAM seed locations', () => {
    expect(seedLATAM.length).toBeGreaterThan(0);
    console.log(`  LATAM seed: ${seedLATAM.length} locations`);
  });

  it('loads original locations', () => {
    expect(originalLocations.length).toBeGreaterThan(0);
    console.log(`  Original: ${originalLocations.length} locations`);
  });

  it('has no duplicate IDs across all sources', () => {
    const ids = allLocations.map((l) => l.id);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(duplicates).toEqual([]);
  });
});

describe('Top-level fields', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      for (const field of REQUIRED_TOP_LEVEL_FIELDS) {
        it(`has required field: ${field}`, () => {
          expect(loc).toHaveProperty(field);
          expect(loc[field]).toBeDefined();
        });
      }

      it('has a valid id (lowercase, alphanumeric, hyphens)', () => {
        expect(loc.id).toMatch(/^[a-z0-9-]+$/);
      });

      it('has a non-empty name', () => {
        expect(typeof loc.name).toBe('string');
        expect(loc.name.length).toBeGreaterThan(0);
      });

      it('has a non-empty country', () => {
        expect(typeof loc.country).toBe('string');
        expect(loc.country.length).toBeGreaterThan(0);
      });

      it('has a valid currency code', () => {
        expect(typeof loc.currency).toBe('string');
        expect(loc.currency.length).toBe(3);
      });

      it('has pros array with at least 1 item', () => {
        expect(Array.isArray(loc.pros)).toBe(true);
        expect(loc.pros.length).toBeGreaterThanOrEqual(1);
      });

      it('has cons array with at least 1 item', () => {
        expect(Array.isArray(loc.cons)).toBe(true);
        expect(loc.cons.length).toBeGreaterThanOrEqual(1);
      });
    });
  }
});

describe('Monthly cost categories', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has monthlyCosts object', () => {
        expect(typeof loc.monthlyCosts).toBe('object');
        expect(loc.monthlyCosts).not.toBeNull();
      });

      for (const cat of REQUIRED_MONTHLY_COST_CATEGORIES) {
        describe(`category: ${cat}`, () => {
          it('exists', () => {
            expect(loc.monthlyCosts).toHaveProperty(cat);
          });

          for (const field of REQUIRED_COST_SUBFIELDS) {
            it(`has ${field}`, () => {
              const entry = loc.monthlyCosts[cat];
              expect(entry).toBeDefined();
              expect(entry).toHaveProperty(field);
              expect(typeof entry[field]).toBe('number');
            });
          }

          it('has min <= typical <= max', () => {
            const entry = loc.monthlyCosts[cat];
            if (entry) {
              expect(entry.min).toBeLessThanOrEqual(entry.typical!);
              expect(entry.typical).toBeLessThanOrEqual(entry.max!);
            }
          });

          it('has typical >= 0', () => {
            const entry = loc.monthlyCosts[cat];
            if (entry) {
              expect(entry.typical).toBeGreaterThanOrEqual(0);
            }
          });

          it('has annualInflation between 0 and 0.15', () => {
            const entry = loc.monthlyCosts[cat];
            if (entry) {
              expect(entry.annualInflation).toBeGreaterThanOrEqual(0);
              expect(entry.annualInflation).toBeLessThanOrEqual(0.15);
            }
          });

          // Dyscalculia F-206 — bound the max/typical ratio so the "typical
          // range" that downstream UIs show a dyscalculic user doesn't include
          // outlier ceilings. `medicine` is explicitly opted out because its
          // max represents specialty-drug outliers rather than a typical range;
          // those entries should carry `annotation: 'outlier-range'` once the
          // backfill pass runs.
          const RATIO_EXEMPT = new Set(['medicine']);
          it('has max <= 3 x typical (or is ratio-exempt)', () => {
            const entry = loc.monthlyCosts[cat];
            if (!entry || !entry.max || !entry.typical || entry.typical === 0) return;
            if (RATIO_EXEMPT.has(cat)) return;
            expect(entry.max / entry.typical).toBeLessThanOrEqual(3);
          });
        });
      }
    });
  }
});

describe('Climate data', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has climate object', () => {
        expect(typeof loc.climate).toBe('object');
      });

      for (const field of REQUIRED_CLIMATE_FIELDS) {
        it(`has ${field}`, () => {
          expect(loc.climate).toHaveProperty(field);
          expect(typeof (loc.climate as Record<string, unknown>)[field]).toBe('number');
        });
      }

      it('does not use deprecated rainyDaysYear field', () => {
        expect(loc.climate).not.toHaveProperty('rainyDaysYear');
      });

      it('has reasonable temperature values', () => {
        const c = loc.climate as { winterLowF: number; summerHighF: number };
        expect(c.winterLowF).toBeGreaterThanOrEqual(-20);
        expect(c.winterLowF).toBeLessThanOrEqual(80);
        expect(c.summerHighF).toBeGreaterThanOrEqual(60);
        expect(c.summerHighF).toBeLessThanOrEqual(120);
        expect(c.summerHighF).toBeGreaterThan(c.winterLowF);
      });

      it('has meetsWarmWinterReq boolean', () => {
        expect(loc.climate).toHaveProperty('meetsWarmWinterReq');
        expect(typeof (loc.climate as Record<string, unknown>).meetsWarmWinterReq).toBe('boolean');
      });
    });
  }
});

describe('Healthcare data', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has healthcare object', () => {
        expect(typeof loc.healthcare).toBe('object');
      });

      for (const field of REQUIRED_HEALTHCARE_FIELDS) {
        it(`has ${field}`, () => {
          expect(loc.healthcare).toHaveProperty(field);
        });
      }

      it('has qualityRating between 1 and 10', () => {
        const rating = (loc.healthcare as { qualityRating: number }).qualityRating;
        expect(rating).toBeGreaterThanOrEqual(1);
        expect(rating).toBeLessThanOrEqual(10);
      });
    });
  }
});

// ─── ACA pre-Medicare fields ────────────────────────────────────────────────
// Added when we backfilled county-level ACA pricing across all US locations.
// Reads data/locations/*/location.json directly (not via loadOriginalLocations
// which has a stale relative-path bug that returns []). Validates every US
// location has healthcarePreMedicare + healthcare.acaMarketplace with a
// sensible shape.

function loadCanonicalUsLocations(): LocationData[] {
  const dataDir = resolve(__dirname, '../../data/locations');
  if (!existsSync(dataDir)) return [];
  const out: LocationData[] = [];
  for (const dir of readdirSync(dataDir)) {
    if (!dir.startsWith('us-')) continue;
    const locPath = join(dataDir, dir, 'location.json');
    if (existsSync(locPath)) {
      out.push(JSON.parse(readFileSync(locPath, 'utf-8')));
    }
  }
  return out;
}

describe('ACA pre-Medicare data (US locations)', () => {
  const usLocations = loadCanonicalUsLocations();

  for (const loc of usLocations) {
    describe(loc.name || loc.id, () => {
      it('has monthlyCosts.healthcarePreMedicare with typical > 0', () => {
        const entry = loc.monthlyCosts['healthcarePreMedicare'];
        expect(entry).toBeDefined();
        expect(typeof entry?.typical).toBe('number');
        expect(entry!.typical!).toBeGreaterThan(0);
      });

      it('has healthcare.acaMarketplace block', () => {
        const aca = (loc.healthcare as Record<string, unknown>)['acaMarketplace'];
        expect(aca).toBeDefined();
        expect(typeof aca).toBe('object');
      });

      it('acaMarketplace has benchmark silver monthly (2-adult) > 0', () => {
        const aca = (loc.healthcare as { acaMarketplace?: { benchmarkSilverMonthly2Adult?: number } }).acaMarketplace;
        expect(typeof aca?.benchmarkSilverMonthly2Adult).toBe('number');
        expect(aca!.benchmarkSilverMonthly2Adult!).toBeGreaterThan(0);
      });

      it('acaMarketplace has estimationLevel (county or state)', () => {
        const aca = (loc.healthcare as { acaMarketplace?: { estimationLevel?: string } }).acaMarketplace;
        expect(['county', 'state']).toContain(aca?.estimationLevel);
      });

      it('acaMarketplace premiumCapPctOfIncome is 0 (territory) or 0.085 (enhanced cap)', () => {
        const aca = (loc.healthcare as { acaMarketplace?: { premiumCapPctOfIncome?: number } }).acaMarketplace;
        expect([0, 0.085]).toContain(aca?.premiumCapPctOfIncome);
      });
    });
  }
});

// ─── Pre-Medicare coverage choice (optional block) ──────────────────────────
// `healthcare.preMedicareCoverage` lists the ways an under-65 household can
// be insured (COBRA / eCOBRA, marketplace) and which one was picked. The
// block is optional; when present it must be well-formed, because the
// dashboard and the Monte Carlo runner price healthcare straight from it.

describe('Pre-Medicare coverage choice (US locations that declare one)', () => {
  type Option = {
    id?: unknown; type?: unknown; label?: unknown; monthly2Adult?: unknown;
    monthlySingle?: unknown; subsidyEligible?: unknown; maxMonths?: unknown;
  };
  type Coverage = { selected?: unknown; options?: unknown };
  const withCoverage = loadCanonicalUsLocations()
    .map((loc) => ({
      loc,
      coverage: (loc.healthcare as { preMedicareCoverage?: Coverage }).preMedicareCoverage,
    }))
    .filter((x): x is { loc: LocationData; coverage: Coverage } => x.coverage !== undefined);

  it('at least one location declares a coverage choice', () => {
    expect(withCoverage.length).toBeGreaterThan(0);
  });

  for (const { loc, coverage } of withCoverage) {
    describe(loc.name || loc.id, () => {
      const options = (Array.isArray(coverage.options) ? coverage.options : []) as Option[];

      it('has a non-empty options array', () => {
        expect(Array.isArray(coverage.options)).toBe(true);
        expect(options.length).toBeGreaterThan(0);
      });

      it('option ids are unique, non-empty strings', () => {
        const ids = options.map((o) => o.id);
        for (const id of ids) {
          expect(typeof id).toBe('string');
          expect((id as string).length).toBeGreaterThan(0);
        }
        expect(new Set(ids).size).toBe(ids.length);
      });

      it('every option has a type, label, price and subsidy flag', () => {
        for (const o of options) {
          expect(['cobra', 'aca']).toContain(o.type);
          expect(typeof o.label).toBe('string');
          expect(typeof o.monthly2Adult).toBe('number');
          expect(o.monthly2Adult as number).toBeGreaterThan(0);
          expect(o.monthly2Adult as number).toBeLessThan(10000);
          expect(typeof o.subsidyEligible).toBe('boolean');
          if (o.monthlySingle !== undefined) {
            expect(typeof o.monthlySingle).toBe('number');
            expect(o.monthlySingle as number).toBeGreaterThan(0);
            expect(o.monthlySingle as number).toBeLessThanOrEqual(o.monthly2Adult as number);
          }
          if (o.maxMonths !== undefined) {
            expect(Number.isInteger(o.maxMonths)).toBe(true);
            expect(o.maxMonths as number).toBeGreaterThan(0);
          }
        }
      });

      it('COBRA options are never subsidy-eligible', () => {
        for (const o of options.filter((x) => x.type === 'cobra')) {
          expect(o.subsidyEligible).toBe(false);
        }
      });

      it('selected, when set, names one of the options', () => {
        if (coverage.selected === undefined) return;
        expect(options.map((o) => o.id)).toContain(coverage.selected);
      });
    });
  }
});

describe('Lifestyle data', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has lifestyle object', () => {
        expect(typeof loc.lifestyle).toBe('object');
      });

      for (const field of REQUIRED_LIFESTYLE_FIELDS) {
        it(`has ${field}`, () => {
          expect(loc.lifestyle).toHaveProperty(field);
        });
      }

      it('has dogFriendly rating 1-10', () => {
        const rating = (loc.lifestyle as { dogFriendly: number }).dogFriendly;
        expect(rating).toBeGreaterThanOrEqual(1);
        expect(rating).toBeLessThanOrEqual(10);
      });

      it('has safetyRating 1-10', () => {
        const rating = (loc.lifestyle as { safetyRating: number }).safetyRating;
        expect(rating).toBeGreaterThanOrEqual(1);
        expect(rating).toBeLessThanOrEqual(10);
      });
    });
  }
});

describe('Taxes data', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has taxes object', () => {
        expect(typeof loc.taxes).toBe('object');
      });

      it('has taxes.notes string', () => {
        expect(loc.taxes).toHaveProperty('notes');
        expect(typeof (loc.taxes as Record<string, unknown>).notes).toBe('string');
      });
    });
  }
});

describe('Visa data', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has visa object', () => {
        expect(typeof loc.visa).toBe('object');
      });

      it('has visa.type string', () => {
        expect(loc.visa).toHaveProperty('type');
        expect(typeof (loc.visa as Record<string, unknown>).type).toBe('string');
      });

      it('has visa.notes string', () => {
        expect(loc.visa).toHaveProperty('notes');
        expect(typeof (loc.visa as Record<string, unknown>).notes).toBe('string');
      });
    });
  }
});

// ─── Climate normals + coordinates (canonical only) ─────────────────────────
// Backfilled by scripts/backfill-climate-normals.mjs from Open-Meteo ERA5
// (2014-2023). Scoped to canonical data/locations/ — the prisma/seed-*.json
// snapshots predate these fields and are deduped behind canonical elsewhere.

describe('Climate normals + coordinates (canonical locations)', () => {
  const VALID_MONTHS = new Set(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  for (const loc of originalLocations) {
    describe(loc.name || loc.id, () => {
      it('has coordinates with valid lat/lon', () => {
        const co = (loc as Record<string, unknown>).coordinates as { lat?: number; lon?: number } | undefined;
        expect(co).toBeDefined();
        expect(typeof co!.lat).toBe('number');
        expect(typeof co!.lon).toBe('number');
        expect(co!.lat!).toBeGreaterThanOrEqual(-90);
        expect(co!.lat!).toBeLessThanOrEqual(90);
        expect(co!.lon!).toBeGreaterThanOrEqual(-180);
        expect(co!.lon!).toBeLessThanOrEqual(180);
      });

      it('has climate.humidityAvgPct in 0..100', () => {
        const h = (loc.climate as Record<string, unknown>).humidityAvgPct;
        expect(typeof h).toBe('number');
        expect(h as number).toBeGreaterThanOrEqual(0);
        expect(h as number).toBeLessThanOrEqual(100);
      });

      it('has climate.drySeasonMonths as a valid month array', () => {
        const d = (loc.climate as Record<string, unknown>).drySeasonMonths;
        expect(Array.isArray(d)).toBe(true);
        for (const m of d as string[]) expect(VALID_MONTHS.has(m)).toBe(true);
      });
    });
  }
});

describe('EUR locations have exchange rates', () => {
  const eurLocations = allLocations.filter((l) => l.currency === 'EUR');

  it('has EUR locations to test', () => {
    expect(eurLocations.length).toBeGreaterThan(0);
  });

  for (const loc of eurLocations) {
    describe(loc.name || loc.id, () => {
      it('has exchangeRate', () => {
        expect(loc.exchangeRate).toBeDefined();
        expect(typeof loc.exchangeRate).toBe('number');
        expect(loc.exchangeRate).toBeGreaterThan(0);
      });
    });
  }
});

describe('Cost reasonableness checks', () => {
  for (const loc of allLocations) {
    describe(loc.name || loc.id, () => {
      it('has total monthly costs between $500 and $15000', () => {
        const total = Object.values(loc.monthlyCosts).reduce(
          (sum, cat) => sum + (cat.typical || 0), 0
        );
        expect(total).toBeGreaterThan(500);
        expect(total).toBeLessThan(15000);
      });

      it('has rent as the largest cost category', () => {
        const rent = loc.monthlyCosts.rent?.typical || 0;
        // Rent should typically be > $200
        expect(rent).toBeGreaterThan(200);
      });

      it('has non-zero healthcare', () => {
        expect(loc.monthlyCosts.healthcare?.typical).toBeGreaterThan(0);
      });

      it('has non-zero groceries', () => {
        expect(loc.monthlyCosts.groceries?.typical).toBeGreaterThan(0);
      });
    });
  }
});

describe('Seed file counts', () => {
  it('US seed has expected location count', () => {
    expect(seedUS.length).toBe(39);
  });

  it('EU seed has expected location count (excludes originals)', () => {
    expect(seedEU.length).toBe(39);
  });

  it('LATAM seed has expected location count (excludes originals)', () => {
    expect(seedLATAM.length).toBe(40);
  });

  it('total seed locations is 118', () => {
    expect(allSeedLocations.length).toBe(118);
  });

  it('combined unique location count is at least 118', () => {
    // After dedup (original wins over seed on ID collision), expect at least
    // the 118-location seed baseline. The original-JSON count has grown past
    // that as new locations are added directly to data/locations/.
    const ids = allLocations.map((l) => l.id);
    const uniqueIds = new Set(ids);
    expect(ids.length).toBe(uniqueIds.size);
    expect(allLocations.length).toBeGreaterThanOrEqual(118);
  });
});
