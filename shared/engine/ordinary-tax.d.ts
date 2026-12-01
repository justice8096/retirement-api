/**
 * Bracket-stacked federal ordinary-income tax for the Monte Carlo RMD /
 * Roth-conversion pass.
 *
 * The question the kernel needs answered each year is marginal, not total:
 * "how much extra federal tax does THIS forced RMD excess (or THIS
 * conversion) cost, given what the household already has in ordinary
 * income and Social Security?" So the helper computes
 *
 *   tax(base + extra) - tax(base)
 *
 * where both sides re-derive the taxable share of Social Security from
 * provisional income (IRC 86). That captures the "tax torpedo": an extra
 * dollar of IRA income can pull up to 85 cents of SS into taxable income
 * on top of itself.
 *
 * Constants are the 2027 tables in tax-sources.ts (Rev. Proc. 2026-35).
 * Brackets and the standard deduction are indexed by the caller-supplied
 * `indexFactor` (accumulated inflation since 2027); the SS provisional-income thresholds
 * are NOT indexed, matching statute (fixed since 1984 / 1994).
 *
 * Not modeled: state tax, the OBBBA 6,000 senior bonus (expires after
 * 2028 and phases out above 150k MFJ MAGI), NIIT, AMT.
 */
export type OrdinaryFilingStatus = 'mfj' | 'single';
/** 2026 additional standard deduction per qualifying 65+ individual
 *  (Rev. Proc. 2025-32 section 3.17(2)): 1,650 married, 2,050 single. */
export declare const FED_ADDL_STD_DEDUCTION_65_2026: {
    readonly mfj: 1650;
    readonly single: 2050;
};
/** IRC 86 provisional-income thresholds (statutory, not indexed). */
export declare const SS_PROVISIONAL_THRESHOLDS: {
    readonly mfj: {
        readonly base: 32000;
        readonly adjusted: 44000;
    };
    readonly single: {
        readonly base: 25000;
        readonly adjusted: 34000;
    };
};
export interface OrdinaryTaxInputs {
    /** Ordinary income other than Social Security (IRA draws, pension,
     *  part-time wages), nominal USD for the year. */
    otherOrdinary: number;
    /** Gross Social Security benefits for the year, nominal USD. */
    ssAnnual: number;
    filingStatus: OrdinaryFilingStatus;
    /** Number of filers aged 65+ this year (0, 1 or 2). Adds the additional
     *  standard deduction per person. */
    filers65: number;
    /** Multiplier applied to brackets and deductions relative to 2027
     *  (e.g. accumulated inflation). Default 1. */
    indexFactor?: number;
}
/**
 * Taxable portion of Social Security under IRC 86 (0 / 50 / 85 percent
 * tiers) given the other ordinary income for the year.
 */
export declare function taxableSocialSecurity(ssAnnual: number, otherOrdinary: number, filingStatus: OrdinaryFilingStatus): number;
/** Total federal ordinary tax for the year on the supplied inputs. */
export declare function ordinaryFederalTax(inp: OrdinaryTaxInputs): number;
/** Marginal rates a fill-to-bracket Roth conversion can target. */
export declare const ROTH_FILL_BRACKET_CEILINGS: readonly [0.1, 0.12, 0.22, 0.24, 0.32, 0.35];
export type RothFillBracketCeiling = (typeof ROTH_FILL_BRACKET_CEILINGS)[number];
/**
 * Taxable income (after the standard deduction) at the TOP of the bracket
 * whose marginal rate is `ceilingRate`, indexed. Returns Infinity for the
 * open-ended top bracket and 0 for a rate the table does not contain.
 */
export declare function bracketTopTaxable(ceilingRate: number, filingStatus: OrdinaryFilingStatus, indexFactor?: number): number;
/**
 * How much additional ordinary income (a Roth conversion, say) the
 * household can take this year before its taxable income crosses the top
 * of the `ceilingRate` bracket. Zero when already at or above it.
 *
 * Not linear in the answer: every extra dollar can also pull more Social
 * Security into taxable income (IRC 86 "tax torpedo"), so the taxable
 * figure is `x + taxableSS(x)`, a monotone piecewise-linear function of
 * x. Solved by bisection to within one dollar (about 40 iterations, cheap
 * enough to run per trial-year inside the Monte Carlo kernel).
 */
export declare function ordinaryHeadroomToBracketTop(inp: OrdinaryTaxInputs, ceilingRate: number): number;
/**
 * Marginal federal tax of adding `extra` ordinary income on top of the
 * household's existing position: tax(base + extra) - tax(base). Non-positive
 * `extra` returns 0.
 */
export declare function ordinaryTaxDelta(inp: OrdinaryTaxInputs, extra: number): number;
