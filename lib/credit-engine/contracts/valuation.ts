import type { BankStatementMetricsV2 } from "./metrics.ts";
import type { FinancialAnalysisV2 } from "./financial-statements.ts";
import type { CreditPortfolioV1 } from "./credit-portfolio.ts";
import type { RiskAssessmentV1 } from "./risk.ts";
import type { PrescoreIndexV1 } from "./index.ts";
import type { DebtCapacityV1 } from "./debt-capacity.ts";
import type { FinancingCaseInputV1 } from "./context.ts";

export const VALUATION_VERSION = "PRESCORE-VALUATION-1.0.0";

export const VALUATION_DISCLAIMER_RU =
  "Расчёт представляет собой аналитический инвестиционный ориентир стоимости бизнеса на основе загруженных финансовых данных, отраслевых мультипликаторов и риск-профиля Atlas. Не является официальным отчётом об оценке в смысле Федерального закона № 135-ФЗ «Об оценочной деятельности в Российской Федерации» и не заменяет заключение лицензированного оценщика.";

export type OkvedSectorCode =
  | "WHOLESALE_TRADE"
  | "RETAIL_TRADE"
  | "MANUFACTURING"
  | "CONSTRUCTION"
  | "TRANSPORT_LOGISTICS"
  | "IT_SOFTWARE"
  | "B2B_SERVICES"
  | "AGRICULTURE"
  | "HORECA"
  | "DEFAULT";

export type MultipleBandV1 = {
  low: number;
  base: number;
  high: number;
};

export type OkvedMultipleProfileV1 = {
  sectorCode: OkvedSectorCode;
  sectorLabelRu: string;
  okvedCode: string | null;
  okvedName: string | null;
  matchedByOkved: boolean;
  evToEbitda: MultipleBandV1;
  evToRevenue: MultipleBandV1;
};

export type ValuationStatus =
  | "AVAILABLE"
  | "CASHFLOW_PROXY"
  | "ASSET_FLOOR_ONLY"
  | "INSUFFICIENT_DATA";

export type ValuationConfidence = "HIGH" | "MEDIUM" | "LIMITED" | "UNKNOWN";

export type ValuationBasisMethod = "EV_EBITDA" | "EV_REVENUE" | "CASHFLOW_PROXY" | "NONE";

export type ValuationAdjustmentKey =
  | "TOP_CLIENT_CONCENTRATION"
  | "COMPLIANCE_RISK"
  | "DEBT_AND_DSCR_PRESSURE"
  | "TRANSPARENCY_DISCOUNT"
  | "QUALITY_PREMIUM";

export type ValuationAdjustmentV1 = {
  key: ValuationAdjustmentKey;
  labelRu: string;
  deltaPct: number;
  impactRub: number;
  direction: "DISCOUNT" | "PREMIUM";
};

export type ValuationRangeRubV1 = {
  minRub: number | null;
  baseRub: number | null;
  maxRub: number | null;
};

export type ValuationStakeRowV1 = {
  stakePct: number;
  minRub: number | null;
  baseRub: number | null;
  maxRub: number | null;
};

export type AssetFloorV1 = {
  valueRub: number | null;
  source: "NET_ASSETS_3600" | "EQUITY_1300" | "NONE";
  sourceLabelRu: string;
  collateralMarketValueRub: number | null;
  collateralNoteRu: string | null;
};

export type ValuationWhatIfBaselineV1 = {
  status: ValuationStatus;
  basisMethod: ValuationBasisMethod;
  annualRevenueRub: number | null;
  annualEbitdaRub: number | null;
  ebitdaMarginPct: number | null;
  baseSectorMultiple: MultipleBandV1;
  currentAdjustmentPct: number;
  topClientDiscountPct: number;
  complianceDiscountPct: number;
  netDebtRub: number;
  assetFloorRub: number | null;
  dsoDayRub: number | null;
};

export type BusinessValuationV1 = {
  version: typeof VALUATION_VERSION;
  asOfDate: string;
  status: ValuationStatus;
  confidence: ValuationConfidence;
  statusLabelRu: string;
  confidenceLabelRu: string;
  sector: OkvedMultipleProfileV1;
  basisMethod: ValuationBasisMethod;
  basisLabelRu: string;
  earningsBaseRub: number | null;
  annualRevenueRub: number | null;
  ebitdaMarginPct: number | null;
  baseMultiple: MultipleBandV1;
  totalAdjustmentPct: number;
  adjustedMultiple: MultipleBandV1;
  adjustments: ValuationAdjustmentV1[];
  enterpriseValue: ValuationRangeRubV1;
  netDebtRub: number | null;
  netDebtSourceRu: string;
  rawEquityValue: ValuationRangeRubV1;
  equityValue: ValuationRangeRubV1;
  debtExceedsEv: boolean;
  assetFloor: AssetFloorV1;
  assetFloorExceedsEquity: boolean;
  headlineValuationRange: ValuationRangeRubV1;
  stakeTable: ValuationStakeRowV1[];
  evidenceNotesRu: string[];
  disclaimerRu: string;
  whatIfBaseline: ValuationWhatIfBaselineV1;
};

export type BusinessValuationInputV1 = {
  asOfDate: string;
  okvedCode?: string | null;
  okvedName?: string | null;
  financialAnalysis?: FinancialAnalysisV2;
  bankMetrics?: BankStatementMetricsV2;
  creditPortfolio?: CreditPortfolioV1;
  riskAssessment?: Pick<RiskAssessmentV1, "findings">;
  prescoreIndex?: PrescoreIndexV1;
  debtCapacity?: DebtCapacityV1;
  collateralProfile?: FinancingCaseInputV1["collateralProfile"];
};

export type ValuationWhatIfInputV1 = {
  revenueChangePct?: number;
  ebitdaMarginDeltaPp?: number;
  reduceTopClientRisk?: boolean;
  fixComplianceRisk?: boolean;
  dsoReductionDays?: number;
  stakePct?: number;
};

export type ValuationWhatIfDriverV1 = {
  labelRu: string;
  impactRub: number;
};

export type ValuationWhatIfResultV1 = {
  available: boolean;
  stakePct: number;
  currentEquityBaseRub: number | null;
  simulatedEquityRange: ValuationRangeRubV1;
  simulatedEquityBaseRub: number | null;
  deltaEquityRub: number | null;
  deltaEquityPct: number | null;
  currentMultiple: number;
  simulatedMultiple: number;
  simulatedNetDebtRub: number;
  cashFreedFromDsoRub: number;
  currentStakeRub: number | null;
  simulatedStakeRange: ValuationRangeRubV1;
  simulatedStakeRub: number | null;
  stakeDeltaRub: number | null;
  drivers: ValuationWhatIfDriverV1[];
};
