/**
 * Pre-Medicare coverage choice.
 *
 * A US location can list several ways an under-65 household may be insured
 * (employer-plan continuation such as COBRA / Virginia eCOBRA, or a
 * marketplace plan) and name the one the household picked. Consumers call
 * `resolvePreMedicareCoverage` to get ONE answer: the monthly price and
 * whether the ACA premium tax credit may be applied to it.
 *
 * Why this exists: the cost model used to assume every pre-Medicare dollar
 * was an ACA benchmark-silver premium and capped it at a share of MAGI.
 * That is wrong for COBRA (never subsidy-eligible) and for a household that
 * plans at the full marketplace sticker price.
 *
 * Stored at `location.healthcare.preMedicareCoverage`. A location without
 * the block behaves exactly as before: ACA benchmark silver, subsidy rules
 * applied.
 */
export const DEFAULT_PRE_MEDICARE_COVERAGE_ID = 'aca-benchmark-silver';
function isPositiveNumber(v) {
    return typeof v === 'number' && isFinite(v) && v > 0;
}
/** Options that are safe to price with (well-formed id + positive premium). */
export function listPreMedicareCoverageOptions(loc) {
    const raw = loc?.healthcare?.preMedicareCoverage?.options;
    if (!Array.isArray(raw))
        return [];
    return raw.filter(o => !!o && typeof o.id === 'string' && o.id.length > 0
        && (o.type === 'cobra' || o.type === 'aca')
        && isPositiveNumber(o.monthly2Adult));
}
/**
 * Legacy pricing: the location's ACA benchmark silver sticker, subsidy
 * rules applied. Mirrors the pre-existing lookup order in the dashboard and
 * the Monte Carlo runner.
 */
function defaultCoverage(loc) {
    const aca = loc?.healthcare?.acaMarketplace;
    const couple = loc?.monthlyCosts?.['healthcarePreMedicare']?.typical
        ?? aca?.benchmarkSilverMonthly2Adult
        ?? 0;
    const single = aca?.benchmarkSilverMonthlySingle ?? couple / 2;
    return {
        id: DEFAULT_PRE_MEDICARE_COVERAGE_ID,
        type: 'aca',
        label: 'ACA benchmark silver',
        monthly2Adult: couple,
        monthlySingle: single,
        subsidyEligible: true,
        origin: 'default',
    };
}
/**
 * Resolve the coverage a pre-Medicare household is priced on.
 *
 * @param loc         location data
 * @param overrideId  optional option id chosen by the user at run time; wins
 *                    over the stored `selected`. An id that matches no option
 *                    is ignored (falls through to the stored choice).
 */
export function resolvePreMedicareCoverage(loc, overrideId) {
    const options = listPreMedicareCoverageOptions(loc);
    if (!options.length)
        return defaultCoverage(loc);
    const storedId = loc?.healthcare?.preMedicareCoverage?.selected;
    const pick = (overrideId ? options.find(o => o.id === overrideId) : undefined)
        ?? (storedId ? options.find(o => o.id === storedId) : undefined);
    if (!pick)
        return defaultCoverage(loc);
    return {
        id: pick.id,
        type: pick.type,
        label: pick.label || pick.id,
        monthly2Adult: pick.monthly2Adult,
        monthlySingle: isPositiveNumber(pick.monthlySingle) ? pick.monthlySingle : pick.monthly2Adult / 2,
        // COBRA can never take the premium tax credit, whatever the data says.
        subsidyEligible: pick.type === 'cobra' ? false : pick.subsidyEligible !== false,
        maxMonths: isPositiveNumber(pick.maxMonths) ? pick.maxMonths : undefined,
        origin: 'selected',
    };
}
/**
 * Whole simulation years a time-limited coverage lasts (12 months -> 1,
 * 18 months -> 2). Undefined when the coverage has no limit.
 */
export function coverageYears(maxMonths) {
    return isPositiveNumber(maxMonths) ? Math.ceil(maxMonths / 12) : undefined;
}
