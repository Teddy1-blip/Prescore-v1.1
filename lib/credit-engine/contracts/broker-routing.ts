import type { CreditAssessmentV1 } from "./credit-assessment.ts";
import type { DebtCapacityV1 } from "./debt-capacity.ts";
import type { FinancingReadinessV1 } from "./readiness.ts";
import type { ProductSelectionV1 } from "./product-selection.ts";
import type { RiskAssessmentV1 } from "./risk.ts";
import type { FinancialAnalysisV2 } from "./financial-statements.ts";
import type { CreditPortfolioV1 } from "./credit-portfolio.ts";

export const BROKER_ROUTING_VERSION = "PRESCORE-BROKER-ROUTING-1.0.0";

export type BrokerRoutingLane = "AUTO" | "MANUAL" | "REJECT";
export type BrokerRecommendedChannel =
  | "MARKETPLACE_AUTO"
  | "BROKER_DESK"
  | "PREPARE_FIRST"
  | "DECLINED_STOP";
export type PackageChecklistStatus = "PRESENT" | "MISSING" | "OPTIONAL";

export type PackageChecklistItemV1 = {
  key: "BANK_STATEMENTS" | "FINANCIAL_STATEMENTS" | "LEGAL_PROFILE" | "CREDIT_HISTORY" | "COLLATERAL";
  labelRu: string;
  status: PackageChecklistStatus;
  noteRu: string;
};

export type BrokerRoutingDecisionV1 = {
  version: typeof BROKER_ROUTING_VERSION;
  asOfDate: string;
  lane: BrokerRoutingLane;
  recommendedChannel: BrokerRecommendedChannel;
  reasons: string[];
  eligibleProductCodes: string[];
  packageChecklist: PackageChecklistItemV1[];
  summaryRu: string;
};

export type BrokerRoutingInputV1 = {
  asOfDate: string;
  riskAssessment?: Pick<RiskAssessmentV1, "findings">;
  financingReadiness: FinancingReadinessV1;
  creditAssessment: CreditAssessmentV1;
  debtCapacity: DebtCapacityV1;
  productSelection: ProductSelectionV1;
  financialAnalysis?: FinancialAnalysisV2;
  creditPortfolio?: CreditPortfolioV1;
  hasLegalProfile?: boolean;
  requestedAmountRub?: number | null;
};
