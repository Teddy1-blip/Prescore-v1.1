import type { MetricResult } from "./metrics.ts";

export type PrintBankingFactV1 = {
  code?: string;
  value: number | null;
  unit: MetricResult["unit"];
  status: MetricResult["status"];
  confidence: MetricResult["confidence"];
  periodFrom: string | null;
  periodTo: string | null;
};

export type PrintAccount51ItemV1 = {
  periodFrom: string | null;
  periodTo: string | null;
  account51Debit: number | null;
  account51Credit: number | null;
  statementDebit: number | null;
  statementCredit: number | null;
  status: string;
  summaryRu: string;
};

export type PrintBankingV1 = {
  periodFrom: string | null;
  periodTo: string | null;
  fullMonths: number | null;
  facts: Array<{ label: string; fact: PrintBankingFactV1 }>;
  sourcePeriods: Record<string, string[]>;
  account51Reconciliation?: PrintAccount51ItemV1[];
  fallbackNotesRu?: string[];
};
