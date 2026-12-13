import type { RiskShadowFields } from "./risk-core.ts";
import type { FinancialShadowFields } from "./financial-statements.ts";
import type { ReconciliationShadowFields } from "./reconciliation.ts";
import type { CreditPortfolioShadowFields } from "./credit-portfolio.ts";
import type {
  AnalysisIntegritySummary,
  AnalysisSourceManifest,
  DeduplicationDiagnostic,
  InfrastructureVersions,
  StatementScreeningResult,
} from "./sources.ts";
import type {
  CanonicalTransactionQuality,
  DirectionEvidence,
  DuplicateStatus,
  NormalizationSummary,
  RelatedPartyStatus,
  TransferPairConfidence,
} from "./transactions.ts";
import type { ClassificationSummary, TransactionClassification } from "./classification.ts";
import type { BankStatementMetricsV2, MetricsComparisonSummary } from "./metrics.ts";
import type { CASE_URGENCIES, FINANCING_PURPOSES, REQUESTED_PRODUCTS } from "./context-core.ts";
import type { CreditHistoryInsight, CreditHistoryReport, CreditPortfolioComparison } from "../../credit-history.ts";
import type { QuarterlyFinancialReport } from "../../quarterly-report.ts";

export type BalanceCheck =
  | { state: "UNAVAILABLE" | "MISMATCH" }
  | { state: "VERIFIED"; from: string; to: string; opening: number; closing: number; inflow: number; outflow: number; accountCount: number };

export type TransactionDirection = "in" | "out" | "unknown";

export type TransactionCategory =
  | "revenue"
  | "loan_inflow"
  | "owner_funding"
  | "refund_in"
  | "tax"
  | "payroll"
  | "personal"
  | "cash"
  | "debt"
  | "leasing"
  | "supplier"
  | "refund_out"
  | "internal"
  | "other";

export type NormalizedTransaction = {
  id: string;
  canonicalTransactionId?: string;
  bankDocumentId?: string;
  date: string;
  amount: number;
  currency?: string;
  direction: TransactionDirection;
  directionEvidence?: DirectionEvidence;
  counterparty: string;
  counterpartyInn: string;
  purpose: string;
  category: TransactionCategory;
  categoryConfidence?: "high" | "medium" | "low";
  classificationEvidence?: string;
  account: string;
  sourceId?: string;
  sourceFileId?: string;
  sourceFileName?: string;
  bank?: string;
  sourceRow?: number;
  fileHash?: boolean;
  rawReference?: string;
  parserVersion?: string;
  classifierVersion?: string;
  normalizationVersion?: string;
  quality?: CanonicalTransactionQuality;
  duplicateStatus?: DuplicateStatus;
  duplicateOfTransactionId?: string;
  transferPairId?: string;
  transferPairConfidence?: TransferPairConfidence;
  possibleReversalOfTransactionId?: string;
  relatedPartyStatus?: RelatedPartyStatus;
  isOwnAccountTransfer?: boolean;
  classification?: TransactionClassification;
};

export type StopFactor = {
  code?: string;
  severity: "critical" | "warning" | "info";
  decisionClass?: "stop" | "manual-review" | "risk" | "information";
  source?: "Выписки" | "БФО" | "Квартальная отчётность" | "Правовой контур" | "БКИ" | "Сверка источников";
  period?: string;
  evidence?: string;
  needsReview?: boolean;
  title: string;
  detail: string;
  impact?: string;
  action?: string;
};

export type Recommendation = {
  product: string;
  title: string;
  rationale: string;
  action: string;
  expectedEffect?: string;
  horizon?: string;
  priority: "high" | "medium" | "low";
  trigger?: string;
  evidence?: string;
  relatedMetric?: string;
  source?: string;
  period?: string;
};

export type AnalysisEvidence = {
  id: string;
  conclusion: string;
  metric: string;
  value: string;
  source: string;
  period: string;
};

export type RiskSummary = {
  title: string;
  detail: string;
  source: string;
  evidence: string;
};

export type ProductFit = {
  product: string;
  status: "recommended" | "conditional" | "not-now";
  statusLabel: string;
  amountMin: number;
  amountMax: number;
  why: string[];
  conditions: string[];
};

export type StatementInput = {
  fileHash?: boolean;
  parserVersion?: string;
  text: string;
  fileName: string;
  sourceId?: string;
  contentHash?: string;
};

export type StatementInspection = {
  ownerEvidenceCount: number;
  fileName: string;
  companyInn: string;
  companyName: string;
  bankName: string;
  accounts: string[];
  periodFrom: string;
  periodTo: string;
  coveragePeriodFrom?: string;
  coveragePeriodTo?: string;
  openingBalanceKnown?: boolean;
  endingBalanceKnown?: boolean;
};

export type FinancingRequestRecord = {
  purpose: typeof FINANCING_PURPOSES[number];
  product: typeof REQUESTED_PRODUCTS[number];
  amount: number | null;
  termMonths: number | null;
  annualRatePercent: number | null;
  contractReference?: string;
  urgency?: typeof CASE_URGENCIES[number];
  collateralProfile?: import("./context-core.ts").CollateralProfileV1;
  groupContext?: import("./context-core.ts").GroupContextV1;
  receivedAt: string;
};

export type Account51ReconciliationItemRecord = {
  card: number | null;
  bank: number | null;
  diff: number | null;
};

export type Account51ReconciliationRecord = {
  version: "PRESCORE-ACCOUNT51-RECONCILIATION-1.0";
  comparable: boolean;
  status: "AGREES" | "DIFFERS" | "PERIOD_MISMATCH" | "BANK_MISSING";
  period: {
    bankFrom: string | null;
    bankTo: string | null;
    cardFrom: string;
    cardTo: string;
  };
  inflow: Account51ReconciliationItemRecord;
  outflow: Account51ReconciliationItemRecord;
  closingBalance: Account51ReconciliationItemRecord;
  warnings: string[];
};

export type AnalysisResult = FinancialShadowFields & ReconciliationShadowFields & CreditPortfolioShadowFields & RiskShadowFields & {
  checkoAttempt?: import("../../external/checko-cache.ts").CheckoState;
  legalRegistryV1?: import("../../legal-registry.ts").LegalRegistryV1;
  financingRequestV1?: FinancingRequestRecord;
  account51Reconciliation?: Account51ReconciliationRecord[];
  id: string;
  companyName: string;
  companyInn: string;
  fileName: string;
  sourceFiles: string[];
  bankNames: string[];
  periodFrom: string;
  periodTo: string;
  score: number;
  grade: string;
  readiness: string;
  createdAt: string;
  metrics: {
    months: number;
    statements: number;
    accounts: number;
    transactions: number;
    grossInflow: number;
    operatingInflow: number;
    nonOperatingInflow: number;
    unknownInflow: number;
    inflow: number;
    outflow: number;
    avgMonthlyInflow: number;
    monthlyTrend: number;
    volatility: number;
    topOneConcentration: number;
    topThreeConcentration: number;
    topFiveConcentration: number;
    largeIncomingShare: number;
    taxRegularity: number;
    riskyOutflowShare: number;
    debtServiceShare: number;
    endingBalance: number | null;
    liquidityDays: number | null;
    averageDailyBalance: number | null;
    minimumDailyBalance: number | null;
    cashGapDays: number | null;
    negativeBalanceDays: number | null;
    seasonality: number;
    supplierPaymentRegularity: number;
    dataQuality: number;
    estimatedLimitMin: number;
    estimatedLimitMax: number;
    stressLimitMax: number;
    currentMonthlyDebtPayment: number;
    baseMonthlyPaymentCapacity: number;
    stressMonthlyPaymentCapacity: number;
    stressMonthlyInflow: number;
    referenceTermMonths: number;
    referenceAnnualRate: number;
    limitConfidence: number;
  };
  monthly: Array<{ month: string; inflow: number; outflow: number }>;
  topCounterparties: Array<{ name: string; amount: number; share: number }>;
  factors: StopFactor[];
  topRisks: RiskSummary[];
  strengths: RiskSummary[];
  evidence: AnalysisEvidence[];
  recommendations: Recommendation[];
  productFits: ProductFit[];
  transactions: NormalizedTransaction[];
  warnings: string[];
  methodologyVersion?: string;
  creditHistory?: CreditHistoryReport;
  creditPortfolioComparison?: CreditPortfolioComparison;
  creditHistoryInsights?: CreditHistoryInsight[];
  quarterlyReport?: QuarterlyFinancialReport;
  sourceManifest?: AnalysisSourceManifest;
  integrity?: AnalysisIntegritySummary;
  screeningResults?: StatementScreeningResult[];
  deduplication?: DeduplicationDiagnostic;
  infrastructureVersions?: InfrastructureVersions;
  normalization?: NormalizationSummary;
  classification?: ClassificationSummary;
  metricsV2?: BankStatementMetricsV2;
  metricsComparison?: MetricsComparisonSummary;
  statementBalanceCheck?: BalanceCheck;
  transactionsTruncated?: boolean;
  storedTransactionCount?: number;
  originalTransactionCount?: number;
};
