import type { BankStatementMetricsV2 } from "./metrics.ts";
import type { FinancialAnalysisV2 } from "./financial-statements.ts";
import type { CreditPortfolioV1 } from "./credit-portfolio.ts";
import type { DebtCapacityV1 } from "./debt-capacity.ts";
import type { ProductSelectionV1 } from "./product-selection.ts";
import type { FinancingCaseInputV1 } from "./context.ts";

export const FINANCING_GUIDE_VERSION = "PRESCORE-FINANCING-GUIDE-1.0.0";

export type FinancingGuideAvailability = "AVAILABLE" | "CONDITIONAL" | "UNAVAILABLE" | "INSUFFICIENT_DATA";
export type InternalReserveStatus = "KNOWN" | "PARTIAL" | "UNKNOWN";
export type InternalReserveKind =
  | "CCC_WORKING_CAPITAL"
  | "AVAILABLE_CREDIT_LIMITS"
  | "EXPENSIVE_DEBT_REFINANCING"
  | "LIQUIDITY_LEAKS";

export type WorkingCapitalSummaryV1 = {
  dsoDays: number | null;
  dioDays: number | null;
  dpoDays: number | null;
  cccDays: number | null;
  dsoDayRub: number | null;
  dioDayRub: number | null;
  dpoDayRub: number | null;
  netWorkingCapitalLockedRub: number | null;
  status: "KNOWN" | "PARTIAL" | "UNKNOWN" | "NOT_APPLICABLE";
  periodLabelRu: string | null;
};

export type InternalReserveSourceV1 = {
  kind: InternalReserveKind;
  titleRu: string;
  status: InternalReserveStatus;
  amountRub: number | null;
  annualSavingsRub: number | null;
  monthlyEffectRub: number | null;
  estimatedCostAnnualRub: number | null;
  summaryRu: string;
  formulaRu: string;
  assumptionsRu: string[];
  sourceLabelsRu: string[];
};

export type FinancingComparisonOptionV1 = {
  id: string;
  category: "INTERNAL" | "EXTERNAL";
  productFamily: string;
  titleRu: string;
  availability: FinancingGuideAvailability;
  reasonRu: string;
  estimatedLimitRub: number | null;
  securedLimitRub: number | null;
  targetAmountRub: number | null;
  annualRatePct: number | null;
  termMonths: number | null;
  monthlyPaymentRub: number | null;
  annualCostRub: number | null;
  totalOverpaymentRub: number | null;
  proFormaDscr: number | null;
  keyConditionRu: string;
};

export type FinancingWhatIfBaselineV1 = {
  defaultTargetAmountRub: number;
  defaultAnnualRatePct: number;
  defaultTermMonths: number;
  dsoDayRub: number | null;
  currentDsoDays: number | null;
  monthlyCashFlowBasisRub: number | null;
  existingMonthlyDebtServiceRub: number;
  annualOperatingProfitRub: number | null;
  existingAnnualInterestRub: number | null;
  hasBfoMargin: boolean;
};

export type FinancingWhatIfInputV1 = {
  requestedAmountRub: number;
  annualRatePct: number;
  termMonths: number;
  dsoReductionDays: number;
  revenueStressPct: number;
};

export type FinancingWhatIfStatus = "COMFORTABLE" | "WATCH" | "OVERLOAD" | "INSUFFICIENT_DATA";

export type FinancingWhatIfResultV1 = {
  requestedAmountRub: number;
  releasedFromDsoRub: number;
  netExternalNeedRub: number;
  monthlyPaymentRub: number;
  totalInterestRub: number;
  baselineMonthlyPaymentRub: number;
  baselineTotalInterestRub: number;
  interestSavedByDsoRub: number;
  proFormaDscr: number | null;
  proFormaIcr: number | null;
  freeCashAfterDebtRub: number | null;
  status: FinancingWhatIfStatus;
  explanationRu: string;
};

export type FinancingGuideV1 = {
  version: typeof FINANCING_GUIDE_VERSION;
  asOfDate: string;
  targetAmountRub: number | null;
  targetAmountSource: "CLIENT_REQUEST" | "ESTIMATED_ORIENTIR" | "UNAVAILABLE";
  targetAmountNoteRu: string;
  totalInternalReserveRub: number | null;
  totalInternalAnnualSavingsRub: number | null;
  externalUnsecuredLimitRub: number | null;
  externalSecuredLimitRub: number | null;
  workingCapital: WorkingCapitalSummaryV1;
  internalReserves: InternalReserveSourceV1[];
  comparison: FinancingComparisonOptionV1[];
  whatIfBaseline: FinancingWhatIfBaselineV1;
};

export type FinancingGuideTeaserV1 = {
  locked: true;
  summaryRu: string;
  ctaLabelRu: string;
};

export type FinancingGuideInputV1 = {
  asOfDate: string;
  financialAnalysis?: FinancialAnalysisV2;
  bankMetrics?: BankStatementMetricsV2;
  creditPortfolio?: CreditPortfolioV1;
  debtCapacity: DebtCapacityV1;
  productSelection: ProductSelectionV1;
  financingCase?: FinancingCaseInputV1;
  requestedAmountRub?: number | null;
  requestedTermMonths?: number | null;
  requestedAnnualRatePct?: number | null;
};
