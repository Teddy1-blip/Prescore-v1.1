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

export type PrintBankingV1 = {
  periodFrom: string | null;
  periodTo: string | null;
  fullMonths: number | null;
  facts: Array<{ label: string; fact: PrintBankingFactV1 }>;
  sourcePeriods: Record<string, string[]>;
};
