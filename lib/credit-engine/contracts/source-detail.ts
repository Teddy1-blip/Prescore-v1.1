import type { FinancialMetricResult } from "./financial-statements.ts";
import type { ReconciliationFact, ReconciliationFinding } from "./reconciliation.ts";

export type BankBfoEvidence = {
  label: string;
  sourceIds: string[];
  period: ReconciliationFact["period"];
  value: number | null;
};

export type BankBfoComparison = {
  findingId: string;
  title: string;
  bank: BankBfoEvidence | null;
  accounting: BankBfoEvidence;
  context: BankBfoEvidence[];
  direction: ReconciliationFinding["direction"];
  difference: number | null;
  limitation: string;
  action: string | null;
};

export type PublicFinancialMetric = Pick<
  FinancialMetricResult,
  "value" | "unit" | "status" | "confidence" | "origin" | "periodFrom" | "periodTo" | "asOf" | "warnings"
> & { key: string; label: string };

export type PublicFinancialAnalysis = {
  history: {
    id: string;
    source: string;
    period: {
      from: string | null;
      to: string | null;
      asOf: string | null;
      kind: string;
      flowPeriodType: string;
      monthsCovered: number | null;
    };
    groups: { key: string; title: string; metrics: PublicFinancialMetric[] }[];
    quality: {
      coreBalanceFieldCoverage: number;
      coreIncomeFieldCoverage: number;
      confidence: string;
      balanceReconciled: boolean | null;
      incomeReconciled: boolean | null;
      warnings: string[];
    };
  }[];
  trends: {
    label: string;
    currentId: string;
    previousId: string | null;
    comparability: string;
    absolute: PublicFinancialMetric;
    relative: PublicFinancialMetric;
  }[];
  warnings: string[];
};

export type PublicReconciliationFact = Pick<
  ReconciliationFact,
  "value" | "unit" | "status" | "confidence" | "period" | "sourceType" | "warnings"
> & { label: string };

export type PublicReconciliation = {
  bankBfo?: BankBfoComparison[];
  confidence: string;
  findings: {
    id: string;
    title: string;
    outcome: string;
    comparability: string;
    confidence: string;
    requiresReview: boolean;
    warnings: string[];
    reasons: string[];
    left: PublicReconciliationFact[];
    right: PublicReconciliationFact[];
    absoluteDifference: number | null;
    relativeDifference: number | null;
    ratio: number | null;
    temporalGapDays: number | null;
  }[];
  warnings: string[];
};
