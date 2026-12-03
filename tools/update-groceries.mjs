#!/usr/bin/env node
/**
 * update-groceries.mjs - re-base monthly grocery costs for every location
 * to one household basis, priced for 2027.
 *
 * Method (all values in USD, current exchange rates):
 *   1. Anchor: the household weekly basket in data/shared/grocery-defaults.json
 *      (2 adults + 1 large dog on a home-cooked diet, Fairfax VA,
 *      $1,609/mo when priced in early 2026), indexed to 2027 with the
 *      USDA ERS Food Price Outlook food-at-home forecasts.
 *   2. Every other location = anchor x relative grocery price level:
 *        - US metros/states: BEA Regional Price Parities for goods
 *          (2023-24 average) vs the Washington DC metro.
 *        - Guam / USVI: USDA SNAP maximum allotment ratio (FY2027).
 *        - Everywhere else: Numbeo Groceries Index vs Washington DC,
 *          with the 2027 CPI differential (IMF WEO Oct 2026) vs US food.
 *        - Panama outside Panama City: MEF canasta basica ratio.
 *   3. Itemized lists in detailed-costs.json are rescaled so the items
 *      sum to the headline figure. Locations missing the nine standard
 *      categories get the Fairfax template list.
 *
 * Re-run safe: all inputs live in this file, so a regen reproduces the
 * same numbers. Refresh the tables below when new data is published.
 *
 * Usage:  node tools/update-groceries.mjs [--dry-run]
 * Then:   DATA_DIR=./data npm run db:seed
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DRY = process.argv.includes('--dry-run');
const LOCS = join('data', 'locations');
const DEFAULTS = join('data', 'shared', 'grocery-defaults.json');

// ---------------------------------------------------------------- inputs
const PRICING_YEAR = 2027;
const AS_OF = '2026-11-30';

// Anchor: Fairfax household basket.
const BASKET_MONTHLY_EARLY_2026 = 1609; // grocery-defaults.json as first committed (2026-03)
const TO_2026_AVERAGE = 1.010;          // early-2026 prices to the 2026 annual average (ERS: 2026 food-at-home +2.4%)
const US_FAH_2027 = 0.019;              // ERS Food Price Outlook, 2026-11-24: 2027 food-at-home +1.9% (interval -3.4% to 7.8%)
const round5 = (n) => Math.round(n / 5) * 5;
const ANCHOR_2027 = round5(BASKET_MONTHLY_EARLY_2026 * TO_2026_AVERAGE * (1 + US_FAH_2027));
const MIN_RATIO = 0.87; // discount-store shopping, same spread as the original Fairfax range
const MAX_RATIO = 1.14; // premium / organic shopping

// BEA Regional Price Parities: Goods (US = 100). [2023, 2024], via FRED.
const RPP = {
  DC:          { label: 'Washington-Arlington-Alexandria MSA', v: [106.354, 104.847] },
  MIAMI:       { label: 'Miami-Fort Lauderdale-West Palm Beach MSA', v: [101.824, 103.556] },
  TAMPA:       { label: 'Tampa-St. Petersburg-Clearwater MSA', v: [98.973, 95.470] },
  ATLANTA:     { label: 'Atlanta-Sandy Springs-Roswell MSA', v: [98.526, 100.416] },
  AUSTIN:      { label: 'Austin-Round Rock MSA', v: [92.931, 93.757] },
  KILLEEN:     { label: 'Killeen-Temple MSA', v: [92.931, 93.757] },
  BALTIMORE:   { label: 'Baltimore-Columbia-Towson MSA', v: [101.501, 102.353] },
  BIRMINGHAM:  { label: 'Birmingham-Hoover MSA', v: [94.586, 96.397] },
  CHICAGO:     { label: 'Chicago-Naperville-Elgin MSA', v: [104.306, 107.258] },
  OH_METRO:    { label: 'Ohio metropolitan portion', v: [94.153, 93.671] },
  DALLAS:      { label: 'Dallas-Fort Worth-Arlington MSA', v: [103.642, 102.838] },
  DENVER:      { label: 'Denver-Aurora-Lakewood MSA', v: [101.578, 100.957] },
  PHILADELPHIA:{ label: 'Philadelphia-Camden-Wilmington MSA', v: [98.178, 96.833] },
  PITTSBURGH:  { label: 'Pittsburgh MSA', v: [98.300, 100.684] },
  WILLIAMSPORT:{ label: 'Williamsport MSA', v: [98.300, 100.684] },
  NYC:         { label: 'New York-Newark-Jersey City MSA', v: [108.293, 110.261] },
  RALEIGH:     { label: 'Raleigh MSA', v: [96.793, 96.621] },
  ASHEVILLE:   { label: 'Asheville MSA', v: [96.793, 96.621] },
  RICHMOND:    { label: 'Richmond MSA', v: [97.069, 96.773] },
  LYNCHBURG:   { label: 'Lynchburg MSA', v: [97.069, 96.773] },
  VA_BEACH:    { label: 'Virginia Beach-Norfolk-Newport News MSA', v: [97.061, 96.767] },
  SAVANNAH:    { label: 'Savannah MSA', v: [96.306, 96.269] },
  CHARLESTON:  { label: 'Charleston-North Charleston MSA', v: [95.948, 96.339] },
  ALBUQUERQUE: { label: 'Albuquerque MSA', v: [97.417, 96.144] },
  NASHVILLE:   { label: 'Nashville-Davidson-Murfreesboro-Franklin MSA', v: [94.290, 96.247] },
  MINNEAPOLIS: { label: 'Minneapolis-St. Paul-Bloomington MSA', v: [104.540, 103.065] },
  MILWAUKEE:   { label: 'Milwaukee-Waukesha-West Allis MSA', v: [93.825, 93.787] },
  DETROIT:     { label: 'Detroit-Warren-Dearborn MSA', v: [97.927, 98.817] },
  FORT_WAYNE:  { label: 'Fort Wayne MSA', v: [94.799, 94.318] },
  LITTLE_ROCK: { label: 'Little Rock-North Little Rock-Conway MSA', v: [93.097, 93.577] },
  GRAND_FORKS: { label: 'Grand Forks MSA', v: [96.994, 95.632] },
  JACKSONVILLE:{ label: 'Jacksonville MSA', v: [96.268, 96.240] },
  PALM_BAY:    { label: 'Palm Bay-Melbourne-Titusville MSA', v: [96.268, 96.240] },
  TALLAHASSEE: { label: 'Tallahassee MSA', v: [96.268, 96.240] },
  ME_NONMETRO: { label: 'Maine nonmetropolitan portion', v: [98.331, 97.171] },
  FL_STATE:    { label: 'Florida statewide', v: [98.195, 98.059] },
};
const rpp = (k) => (RPP[k].v[0] + RPP[k].v[1]) / 2;

const US_RPP_MAP = {
  'us-virginia': 'DC', 'us-annandale-va': 'DC', 'us-bowie-md': 'DC', 'us-gainesville-va': 'DC',
  'us-lorton-va': 'DC', 'us-manassas-va': 'DC',
  'us-annapolis-md': 'BALTIMORE', 'us-baltimore-md': 'BALTIMORE', 'us-catonsville-md': 'BALTIMORE',
  'us-elkridge-md': 'BALTIMORE', 'us-glen-burnie-md': 'BALTIMORE',
  'us-camden-nj': 'PHILADELPHIA', 'us-cherry-hill': 'PHILADELPHIA', 'us-chester-pa': 'PHILADELPHIA',
  'us-norristown-pa': 'PHILADELPHIA', 'us-philadelphia': 'PHILADELPHIA', 'us-upper-darby-pa': 'PHILADELPHIA',
  'us-armstrong-county-pa': 'PITTSBURGH', 'us-pittsburgh-pa': 'PITTSBURGH', 'us-williamsport-pa': 'WILLIAMSPORT',
  'us-fort-lauderdale-fl': 'MIAMI', 'us-miami-fl': 'MIAMI',
  'us-tampa-fl': 'TAMPA', 'us-st-petersburg-fl': 'TAMPA',
  'us-st-augustine-fl': 'JACKSONVILLE', 'us-yulee-fl': 'JACKSONVILLE',
  'us-palm-bay-fl': 'PALM_BAY', 'us-quincy-fl': 'TALLAHASSEE', 'us-florida': 'FL_STATE',
  'us-atlanta': 'ATLANTA', 'us-savannah': 'SAVANNAH', 'us-summerville': 'CHARLESTON',
  'us-raleigh': 'RALEIGH', 'us-asheville-nc': 'ASHEVILLE',
  'us-richmond': 'RICHMOND', 'us-lynchburg-va': 'LYNCHBURG',
  'us-chesapeake-va': 'VA_BEACH', 'us-norfolk-va': 'VA_BEACH', 'us-portsmouth-va': 'VA_BEACH',
  'us-virginia-beach-va': 'VA_BEACH',
  'us-austin': 'AUSTIN', 'us-san-marcos-tx': 'AUSTIN', 'us-killeen-tx': 'KILLEEN',
  'us-dallas-tx': 'DALLAS', 'us-fort-worth-tx': 'DALLAS',
  'us-chicago-il': 'CHICAGO', 'us-cleveland-oh': 'OH_METRO', 'us-lorain-oh': 'OH_METRO',
  'us-denver-co': 'DENVER', 'us-albuquerque-nm': 'ALBUQUERQUE', 'us-nashville-tn': 'NASHVILLE',
  'us-birmingham-al': 'BIRMINGHAM', 'us-little-rock-ar': 'LITTLE_ROCK',
  'us-minneapolis-mn': 'MINNEAPOLIS', 'us-saint-paul-mn': 'MINNEAPOLIS', 'us-milwaukee-wi': 'MILWAUKEE',
  'us-oakland-county-mi': 'DETROIT', 'us-lapeer-mi': 'DETROIT', 'us-port-huron-mi': 'DETROIT',
  'us-fort-wayne-in': 'FORT_WAYNE', 'us-grand-forks-nd': 'GRAND_FORKS',
  'us-new-york-city': 'NYC', 'us-skowhegan-me': 'ME_NONMETRO',
};

// USDA SNAP maximum allotment, 2-person household, FY2027 (Oct 2026 - Sep 2027).
const SNAP = { STATES48: 562, GUAM: 829, USVI: 723 };
const US_TERRITORY_MAP = {
  'us-dededo-gu': { key: 'GUAM', label: 'Guam', proxy: false },
  'us-hagatna-gu': { key: 'GUAM', label: 'Guam', proxy: false },
  'us-charlotte-amalie-vi': { key: 'USVI', label: 'US Virgin Islands', proxy: false },
  'us-christiansted-vi': { key: 'USVI', label: 'US Virgin Islands', proxy: false },
  // No federal food-cost series for CNMI or American Samoa: Guam is the proxy.
  'us-saipan-mp': { key: 'GUAM', label: 'Guam', proxy: true },
  'us-tinian-mp': { key: 'GUAM', label: 'Guam', proxy: true },
  'us-pago-pago-as': { key: 'GUAM', label: 'Guam', proxy: true },
  'us-tafuna-as': { key: 'GUAM', label: 'Guam', proxy: true },
};

// Numbeo Groceries Index (New York = 100), current rankings, read 2026-11-30.
const NUMBEO = {
  'Washington DC': 87.5,
  'Panama City': 55.4, 'San Jose': 68.8,
  'Medellin': 44.5, 'Bogota': 38.7, 'Cali': 38.6,
  'Guayaquil': 32.3, 'Quito': 32.2, 'Cuenca': 32.2,
  'San Miguel de Allende': 52.4, 'Puerto Vallarta': 46.9, 'Monterrey': 45.8, 'Merida': 41.1,
  'Mexico City': 48.2, 'Queretaro': 44.6, 'Cancun': 44.5, 'Guadalajara': 41.5,
  'Montevideo': 51.4, 'San Juan': 77.7,
  'Paris': 69.5, 'Nice': 75.5, 'Marseille': 80.1, 'Bordeaux': 68.2, 'Lyon': 69.0,
  'Toulouse': 70.3, 'Montpellier': 68.0, 'Nantes': 72.1,
  'Barcelona': 54.5, 'Valencia': 43.4, 'Alicante': 45.9, 'Malaga': 46.7, 'Las Palmas de Gran Canaria': 49.5,
  'Lisbon': 46.9, 'Porto': 44.3, 'Coimbra': 42.9, 'Aveiro': 43.6, 'Braga': 41.4,
  'Milan': 66.7, 'Florence': 68.1, 'Pisa': 69.7, 'Rome': 58.4, 'Cagliari': 59.9, 'Bari': 51.3,
  'Palermo': 52.5, 'Catania': 46.4,
  'Thessaloniki': 53.9, 'Athens': 50.0, 'Patras': 45.9,
  'Dublin': 66.5, 'Limerick': 78.3, 'Galway': 65.8, 'Cork': 69.1,
  'Split': 46.3, 'Rijeka': 46.6, 'Zagreb': 51.2,
  'Limassol': 54.7, 'Paphos': 46.6, 'Larnaca': 45.8,
  'Sliema': 55.4,
};
const MX_ALL = ['San Miguel de Allende', 'Puerto Vallarta', 'Monterrey', 'Merida', 'Mexico City', 'Queretaro', 'Cancun', 'Guadalajara'];
const GR_ALL = ['Thessaloniki', 'Athens', 'Patras'];
const IE_ALL = ['Dublin', 'Limerick', 'Galway', 'Cork'];
const CO_ALL = ['Bogota', 'Medellin', 'Cali'];
const PT_MAINLAND = ['Lisbon', 'Porto', 'Coimbra', 'Aveiro', 'Braga'];

// MEF canasta basica familiar de alimentos, March 2026.
const PANAMA_INTERIOR = { restoUrbano: 341.81, panamaCity: 365.88 };
const PA_INT = PANAMA_INTERIOR.restoUrbano / PANAMA_INTERIOR.panamaCity;

// cities: Numbeo entries averaged; proxy: true when the location itself is not listed.
const NUMBEO_MAP = {
  'colombia-bogota': { cities: ['Bogota'] }, 'colombia-medellin': { cities: ['Medellin'] },
  'colombia-pereira': { cities: ['Cali'], proxy: true },
  'colombia-cartagena': { cities: CO_ALL, proxy: true }, 'colombia-santa-marta': { cities: CO_ALL, proxy: true },
  'costa-rica-central-valley': { cities: ['San Jose'] },
  'costa-rica-arenal': { cities: ['San Jose'], proxy: true }, 'costa-rica-atenas': { cities: ['San Jose'], proxy: true },
  'costa-rica-grecia': { cities: ['San Jose'], proxy: true }, 'costa-rica-guanacaste': { cities: ['San Jose'], proxy: true },
  'costa-rica-puerto-viejo': { cities: ['San Jose'], proxy: true },
  'croatia-zagreb': { cities: ['Zagreb'] }, 'croatia-split': { cities: ['Split'] },
  'croatia-dubrovnik': { cities: ['Split'], proxy: true }, 'croatia-istria': { cities: ['Rijeka'], proxy: true },
  'cyprus-larnaca': { cities: ['Larnaca'] }, 'cyprus-limassol': { cities: ['Limassol'] }, 'cyprus-paphos': { cities: ['Paphos'] },
  'ecuador-quito': { cities: ['Quito'] }, 'ecuador-cuenca': { cities: ['Cuenca'] },
  'ecuador-cotacachi': { cities: ['Quito'], proxy: true }, 'ecuador-vilcabamba': { cities: ['Cuenca'], proxy: true },
  'ecuador-salinas': { cities: ['Guayaquil'], proxy: true },
  'france-paris': { cities: ['Paris'] }, 'france-nice': { cities: ['Nice'] }, 'france-lyon': { cities: ['Lyon'] },
  'france-toulouse': { cities: ['Toulouse'] }, 'france-montpellier': { cities: ['Montpellier'] },
  'france-brittany': { cities: ['Nantes'], proxy: true }, 'france-toulon': { cities: ['Marseille'], proxy: true },
  'france-dordogne': { cities: ['Bordeaux'], proxy: true }, 'france-gascony': { cities: ['Toulouse'], proxy: true },
  'france-languedoc': { cities: ['Montpellier'], proxy: true },
  'greece-athens': { cities: ['Athens'] }, 'greece-peloponnese': { cities: ['Patras'], proxy: true },
  'greece-corfu': { cities: GR_ALL, proxy: true }, 'greece-crete': { cities: GR_ALL, proxy: true },
  'greece-rhodes': { cities: GR_ALL, proxy: true },
  'ireland-cork': { cities: ['Cork'] }, 'ireland-galway': { cities: ['Galway'] }, 'ireland-limerick': { cities: ['Limerick'] },
  'ireland-waterford': { cities: IE_ALL, proxy: true }, 'ireland-wexford': { cities: IE_ALL, proxy: true },
  'italy-abruzzo': { cities: ['Rome'], proxy: true }, 'italy-lake-region': { cities: ['Milan'], proxy: true },
  'italy-puglia': { cities: ['Bari'], proxy: true }, 'italy-sardinia': { cities: ['Cagliari'], proxy: true },
  'italy-sicily': { cities: ['Palermo', 'Catania'], proxy: true }, 'italy-tuscany': { cities: ['Florence', 'Pisa'], proxy: true },
  'malta-sliema': { cities: ['Sliema'] }, 'malta-valletta': { cities: ['Sliema'], proxy: true },
  'malta-gozo': { cities: ['Sliema'], proxy: true },
  'mexico-san-miguel-de-allende': { cities: ['San Miguel de Allende'] }, 'mexico-puerto-vallarta': { cities: ['Puerto Vallarta'] },
  'mexico-merida': { cities: ['Merida'] }, 'mexico-queretaro': { cities: ['Queretaro'] },
  'mexico-lake-chapala': { cities: ['Guadalajara'], proxy: true }, 'mexico-playa-del-carmen': { cities: ['Cancun'], proxy: true },
  'mexico-mazatlan': { cities: MX_ALL, proxy: true }, 'mexico-oaxaca': { cities: MX_ALL, proxy: true },
  'panama-city': { cities: ['Panama City'] },
  'panama-city-bella-vista': { cities: ['Panama City'] }, 'panama-city-casco-viejo': { cities: ['Panama City'] },
  'panama-city-costa-del-este': { cities: ['Panama City'] }, 'panama-city-el-cangrejo': { cities: ['Panama City'] },
  'panama-city-punta-pacifica': { cities: ['Panama City'] },
  'panama-boquete': { cities: ['Panama City'], interior: true }, 'panama-dolega': { cities: ['Panama City'], interior: true },
  'panama-david': { cities: ['Panama City'], interior: true }, 'panama-volcan': { cities: ['Panama City'], interior: true },
  'panama-chitre': { cities: ['Panama City'], interior: true }, 'panama-coronado': { cities: ['Panama City'], interior: true },
  'panama-el-valle': { cities: ['Panama City'], interior: true }, 'panama-pedasi': { cities: ['Panama City'], interior: true },
  'panama-puerto-armuelles': { cities: ['Panama City'], interior: true },
  'panama-bocas-del-toro': { cities: ['Panama City'], interior: true },
  'portugal-lisbon': { cities: ['Lisbon'] }, 'portugal-porto': { cities: ['Porto'] },
  'portugal-cascais': { cities: ['Lisbon'], proxy: true }, 'portugal-silver-coast': { cities: ['Lisbon', 'Coimbra'], proxy: true },
  'portugal-algarve': { cities: PT_MAINLAND, proxy: true },
  'spain-alicante': { cities: ['Alicante'] }, 'spain-barcelona': { cities: ['Barcelona'] }, 'spain-valencia': { cities: ['Valencia'] },
  'spain-canary-islands': { cities: ['Las Palmas de Gran Canaria'], proxy: true },
  'spain-costa-del-sol': { cities: ['Malaga'], proxy: true },
  'uruguay-montevideo': { cities: ['Montevideo'] },
  'uruguay-colonia': { cities: ['Montevideo'], proxy: true }, 'uruguay-punta-del-este': { cities: ['Montevideo'], proxy: true },
  'us-san-juan-pr': { cities: ['San Juan'], usInflation: true },
  'us-ponce-pr': { cities: ['San Juan'], proxy: true, usInflation: true },
};

// IMF World Economic Outlook, October 2026: 2027 average consumer price inflation (%).
const CPI_2027 = {
  'Colombia': 5.7, 'Costa Rica': 2.2, 'Croatia': 3.3, 'Cyprus': 1.9, 'Ecuador': 2.1, 'France': 2.2,
  'Greece': 3.6, 'Ireland': 2.8, 'Italy': 2.8, 'Malta': 2.2, 'Mexico': 3.6, 'Panama': 2.2,
  'Portugal': 3.0, 'Spain': 2.7, 'Uruguay': 4.5,
};

// Every entry needs a url: the dashboard renders sources as links.
const SRC = {
  ers: { name: 'USDA ERS Food Price Outlook, summary findings (updated 2026-11-24)', url: 'https://www.ers.usda.gov/data-products/food-price-outlook/summary-findings' },
  bea: { name: 'BEA Regional Price Parities: Goods, 2023-2024 (via FRED)', url: 'https://www.bea.gov/data/prices-inflation/regional-price-parities-state-and-metro-area' },
  numbeo: { name: 'Numbeo Groceries Index by City, current (read 2026-11-30)', url: 'https://www.numbeo.com/cost-of-living/rankings_current.jsp' },
  imf: { name: 'IMF World Economic Outlook, October 2026: inflation, average consumer prices', url: 'https://www.imf.org/external/datamapper/PCPIPCH@WEO' },
  mef: { name: 'MEF Panama: Canasta Basica Familiar de Alimentos, marzo 2026', url: 'https://www.mef.gob.pa/wp-content/uploads/2026/06/MEF-DAES-Canasta-Basica-Familiar-de-Alimentos-MARZO-2026.pdf' },
  snap: { name: 'USDA FNS SNAP FY2027 maximum allotments', url: 'https://www.fns.usda.gov/snap/allotment/cola' },
};

// --------------------------------------------------------------- helpers
const REQUIRED = ['produce', 'proteins', 'grains', 'dairy', 'pantry', 'beverages', 'snacks', 'frozen', 'supplements'];
const NOTE_PREFIX = `${PRICING_YEAR} estimate`;
const HOUSEHOLD = '2 adults + large dog (home-cooked diet)';
const usd = (n) => '$' + n.toLocaleString('en-US');
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const f3 = (n) => n.toFixed(3);
const f1 = (n) => n.toFixed(1);

function readJson(fp) {
  const raw = readFileSync(fp, 'utf8');
  return { raw, json: JSON.parse(raw.replace(/^﻿/, '')), eol: raw.includes('\r\n') ? '\r\n' : '\n', tail: /\n$/.test(raw) };
}
function writeJson(fp, src, json) {
  let out = JSON.stringify(json, null, 2);
  if (src.tail) out += '\n';
  if (src.eol === '\r\n') out = out.replace(/\n/g, '\r\n');
  if (out === src.raw) return false;
  if (!DRY) writeFileSync(fp, out, 'utf8');
  return true;
}

/** Relative price level vs Fairfax, the 2027 figure, a note and sources. */
function price(id, country) {
  const base = `${NOTE_PREFIX} for ${HOUSEHOLD}.`;
  if (id === 'us-virginia') {
    return {
      rel: 1, typical: ANCHOR_2027, method: 'anchor', sources: [SRC.ers],
      note: `${base} Household weekly basket (${usd(BASKET_MONTHLY_EARLY_2026)}/mo at early-2026 prices) indexed to 2027 with USDA ERS food-at-home forecasts (+2.4% for 2026, +1.9% for 2027; Nov 2026 outlook). Min/max cover discount vs premium shopping.`,
    };
  }
  if (US_RPP_MAP[id]) {
    const k = US_RPP_MAP[id];
    const rel = rpp(k) / rpp('DC');
    return {
      rel, typical: round5(ANCHOR_2027 * rel), method: 'bea-rpp:' + k, sources: [SRC.ers, SRC.bea],
      note: `${base} Fairfax household basket (${usd(ANCHOR_2027)}/mo) x ${f3(rel)} goods price level (BEA Regional Price Parities, goods, 2023-24 average: ${RPP[k].label} ${f1(rpp(k))} vs Washington DC metro ${f1(rpp('DC'))}).`,
    };
  }
  if (US_TERRITORY_MAP[id]) {
    const t = US_TERRITORY_MAP[id];
    const rel = (SNAP[t.key] / SNAP.STATES48) * (100 / rpp('DC'));
    return {
      rel, typical: round5(ANCHOR_2027 * rel), method: 'snap:' + t.key + (t.proxy ? ' (proxy)' : ''), sources: [SRC.ers, SRC.snap, SRC.bea],
      note: `${base} Fairfax household basket (${usd(ANCHOR_2027)}/mo) x ${f3(rel)} food price level (USDA SNAP FY2027 maximum allotment, 2 people: ${t.label} ${usd(SNAP[t.key])} vs ${usd(SNAP.STATES48)} in the 48 states, adjusted for the DC metro at ${f1(rpp('DC'))}).` +
        (t.proxy ? ` No federal food-cost series for this territory; ${t.label} is used as the proxy.` : ''),
    };
  }
  const m = NUMBEO_MAP[id];
  if (!m) throw new Error('No pricing rule for ' + id);
  for (const c of m.cities) if (typeof NUMBEO[c] !== 'number') throw new Error('No Numbeo value for ' + c);
  const idx = mean(m.cities.map((c) => NUMBEO[c]));
  const label = m.cities.length === 1 ? m.cities[0] : (m.cities.length > 3 ? `average of ${m.cities.length} listed ${country} cities` : `average of ${m.cities.join(', ')}`);
  let rel = idx / NUMBEO['Washington DC'];
  let extra = '';
  const sources = [SRC.ers, SRC.numbeo];
  if (m.interior) {
    rel *= PA_INT;
    extra = ` x ${f3(PA_INT)} interior factor (MEF canasta basica, Mar 2026: rest-of-urban B/.${PANAMA_INTERIOR.restoUrbano} vs Panama City B/.${PANAMA_INTERIOR.panamaCity})`;
    sources.push(SRC.mef);
  }
  let infl = '';
  if (!m.usInflation) {
    const cpi = CPI_2027[country];
    if (typeof cpi !== 'number') throw new Error('No 2027 CPI for ' + country + ' (' + id + ')');
    rel *= (1 + cpi / 100) / (1 + US_FAH_2027);
    infl = `, with 2027 inflation of ${f1(cpi)}% (IMF WEO Oct 2026) vs ${f1(US_FAH_2027 * 100)}% US food-at-home`;
    sources.push(SRC.imf);
  }
  const proxyNote = m.interior ? ' No city-level index outside Panama City; the national interior ratio is applied.'
    : (m.proxy ? ` No city-level index for this location; ${label} is used as the proxy.` : '');
  return {
    rel, typical: round5(ANCHOR_2027 * rel), method: 'numbeo:' + m.cities.join('+') + (m.interior ? ' x interior' : '') + (m.proxy ? ' (proxy)' : ''), sources,
    note: `${base} Fairfax household basket (${usd(ANCHOR_2027)}/mo) x ${f3(idx / NUMBEO['Washington DC'])} grocery price level (Numbeo Groceries Index, Nov 2026: ${label} ${f1(idx)} vs Washington DC ${f1(NUMBEO['Washington DC'])})${extra}${infl}. USD at current exchange rates.${proxyNote}`,
  };
}

function localContext(prev) {
  if (!prev) return '';
  if (!prev.startsWith(NOTE_PREFIX)) return prev.trim();
  const m = prev.match(/ Local context: ([\s\S]*)$/);
  return m ? m[1].trim() : '';
}

/** Scale item costs proportionally so they sum to `target` whole dollars. */
function scaleItems(categories, target) {
  const items = categories.flatMap((c) => c.items);
  const sum = items.reduce((s, i) => s + (i.monthlyCost || 0), 0);
  if (!sum) throw new Error('Item list sums to zero');
  if (sum === target && items.every((i) => Number.isInteger(i.monthlyCost))) return;
  const f = target / sum;
  let total = 0;
  let biggest = items[0];
  for (const i of items) {
    i.monthlyCost = Math.round((i.monthlyCost || 0) * f);
    total += i.monthlyCost;
    if (i.monthlyCost > biggest.monthlyCost) biggest = i;
  }
  biggest.monthlyCost += target - total;
}

// ------------------------------------------------------------------ run
const ids = readdirSync(LOCS).filter((d) => statSync(join(LOCS, d)).isDirectory()).sort();
const templateSrc = JSON.parse(readFileSync(join(LOCS, 'us-virginia', 'detailed-costs.json'), 'utf8')).groceries.categories;
const rows = [];
let locWritten = 0, dcWritten = 0, templated = 0;
const noDetail = [];

for (const id of ids) {
  const locPath = join(LOCS, id, 'location.json');
  const loc = readJson(locPath);
  const g = loc.json.monthlyCosts && loc.json.monthlyCosts.groceries;
  if (!g) throw new Error('No monthlyCosts.groceries in ' + id);
  const p = price(id, loc.json.country);
  const old = g.typical;
  const ctx = localContext(g.notes);
  g.min = round5(p.typical * MIN_RATIO);
  g.typical = p.typical;
  g.max = round5(p.typical * MAX_RATIO);
  g.notes = p.note + (ctx ? ' Local context: ' + ctx : '');
  if (writeJson(locPath, loc, loc.json)) locWritten++;

  const dcPath = join(LOCS, id, 'detailed-costs.json');
  let list = 'none';
  if (existsSync(dcPath)) {
    const dc = readJson(dcPath);
    const cur = dc.json.groceries;
    const has9 = cur && Array.isArray(cur.categories) && REQUIRED.every((r) => cur.categories.some((c) => c.id === r && Array.isArray(c.items) && c.items.length));
    const categories = has9 ? cur.categories : JSON.parse(JSON.stringify(templateSrc));
    if (!has9) templated++;
    list = has9 ? 'rescaled' : 'template';
    scaleItems(categories, p.typical);
    dc.json.groceries = {
      ...(cur || {}),
      categories,
      monthlyTotal: p.typical,
      pricingYear: PRICING_YEAR,
      asOf: AS_OF,
      basis: HOUSEHOLD,
      sources: p.sources,
    };
    if (writeJson(dcPath, dc, dc.json)) dcWritten++;
  } else {
    noDetail.push(id);
  }
  rows.push({ id, old, typical: p.typical, rel: p.rel, method: p.method, list });
}

// Shared default weekly basket: same list, 2027 prices.
const defs = readJson(DEFAULTS);
const meta = defs.json.meta;
if (!meta.basePricing) {
  meta.basePricing = { estimatedWeeklyUSD: meta.estimatedWeeklyUSD, estimatedMonthlyUSD: meta.estimatedMonthlyUSD, pricedAt: 'early 2026' };
  for (const c of defs.json.categories) for (const i of c.items) i.basePriceUSD = i.weeklyPriceUSD;
}
const k = ANCHOR_2027 / meta.basePricing.estimatedMonthlyUSD;
let weekly = 0;
for (const c of defs.json.categories) for (const i of c.items) {
  i.weeklyPriceUSD = Math.round(i.basePriceUSD * k * 100) / 100;
  weekly += i.weeklyPriceUSD;
}
meta.estimatedWeeklyUSD = Math.round(weekly * 100) / 100;
meta.estimatedMonthlyUSD = ANCHOR_2027;
meta.pricingYear = PRICING_YEAR;
meta.asOf = AS_OF;
meta.pricingNote = 'Early-2026 Fairfax prices (basePriceUSD) indexed to 2027 with USDA ERS food-at-home forecasts.';
const defsChanged = writeJson(DEFAULTS, defs, defs.json);

for (const r of rows) console.log([r.id.padEnd(34), String(r.old).padStart(5), '->', String(r.typical).padStart(5), f3(r.rel), r.list.padEnd(8), r.method].join(' '));
console.log('');
console.log(`${DRY ? '[dry run] ' : ''}anchor ${ANCHOR_2027}; ${rows.length} locations; location.json changed: ${locWritten}; detailed-costs.json changed: ${dcWritten} (template list applied to ${templated}); grocery-defaults changed: ${defsChanged}`);
if (noDetail.length) console.log('No detailed-costs.json (headline only): ' + noDetail.join(', '));
