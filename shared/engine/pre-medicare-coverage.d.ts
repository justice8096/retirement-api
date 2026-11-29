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
export type PreMedicareCoverageType = 'cobra' | 'aca';
export interface PreMedicareCoverageOption {
    /** Stable id, unique within the location (e.g. 'ecobra'). */
    id: string;
    type: PreMedicareCoverageType;
    /** Plain-language label for the UI. */
    label: string;
    /** Monthly premium for two adults, whole USD. */
    monthly2Adult: number;
    /** Monthly premium for one adult, whole USD. Defaults to half of monthly2Adult. */
    monthlySingle?: number;
    /**
     * May the ACA premium tax credit reduce this premium? Always false for
     * COBRA. False for an ACA option that is deliberately priced at the full
     * sticker (income above the 400%-FPL cliff, or conservative planning).
     */
    subsidyEligible: boolean;
    /** Longest the coverage can run, in months (COBRA continuation limit). */
    maxMonths?: number;
    notes?: string;
    /** Where the price came from. */
    source?: string;
    /** Month the price was confirmed, 'YYYY-MM'. */
    asOf?: string;
}
export interface PreMedicareCoverage {
    /** Id of the option the household chose. Missing = legacy ACA behaviour. */
    selected?: string;
    options: PreMedicareCoverageOption[];
}
export interface ResolvedPreMedicareCoverage {
    id: string;
    type: PreMedicareCoverageType;
    label: string;
    monthly2Adult: number;
    monthlySingle: number;
    subsidyEligible: boolean;
    maxMonths?: number;
    /**
     * 'selected' = an option from `preMedicareCoverage` (stored choice or
     * caller override). 'default' = no usable choice; legacy ACA benchmark.
     */
    origin: 'selected' | 'default';
}
/** Minimal location shape this module reads. */
export interface CoverageLocationLike {
    monthlyCosts?: Record<string, {
        typical?: number;
    } | undefined>;
    healthcare?: {
        acaMarketplace?: {
            benchmarkSilverMonthly2Adult?: number;
            benchmarkSilverMonthlySingle?: number;
        };
        preMedicareCoverage?: PreMedicareCoverage;
    };
}
export declare const DEFAULT_PRE_MEDICARE_COVERAGE_ID = "aca-benchmark-silver";
/** Options that are safe to price with (well-formed id + positive premium). */
export declare function listPreMedicareCoverageOptions(loc: CoverageLocationLike | null | undefined): PreMedicareCoverageOption[];
/**
 * Resolve the coverage a pre-Medicare household is priced on.
 *
 * @param loc         location data
 * @param overrideId  optional option id chosen by the user at run time; wins
 *                    over the stored `selected`. An id that matches no option
 *                    is ignored (falls through to the stored choice).
 */
export declare function resolvePreMedicareCoverage(loc: CoverageLocationLike | null | undefined, overrideId?: string | null): ResolvedPreMedicareCoverage;
/**
 * Whole simulation years a time-limited coverage lasts (12 months -> 1,
 * 18 months -> 2). Undefined when the coverage has no limit.
 */
export declare function coverageYears(maxMonths: number | undefined): number | undefined;
