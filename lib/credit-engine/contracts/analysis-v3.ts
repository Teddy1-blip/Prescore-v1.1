export const ANALYSIS_V3_PRESENTATION_VERSION = 'PRESCORE-CLIENT-ANALYSIS-PRESENTATION-3.0.0';

export type AnalysisV3Value = {
  value: number | string | null;
  knowledge: string;
  origin: string;
  verification: string;
  confidence: string;
  asOf: string | null;
};

export type AnalysisV3Presentation = {
  version: string;
  companyPrincipal?: { value: number; asOf: string };
  observations: { type: string; status: string; receivedAt: string; from: string | null; to: string | null }[];
  financing: {
    observed: AnalysisV3Value;
    scheduled: AnalysisV3Value;
    views: {
      kind: 'RECURRING' | 'NEAR_TERM_30D';
      operatingBasis: string;
      operatingAmount: number | null;
      current: AnalysisV3Value;
      cautious: number | null;
      upper: number | null;
      headroom: number | null;
      upperHeadroom: number | null;
      confidence: string;
    }[];
  };
  scenarios: {
    id: string;
    rate: number;
    months: number;
    frequency: string;
    amortization: string;
    cautious: number | null;
    upper: number | null;
    monthlyCautious: number | null;
    monthlyUpper: number | null;
    confidence: string;
    assumptions: { source: string; asOf: string | null; confidence: string }[];
  }[];
  scheduledPayments?: { days: number; value: number | null }[];
  portfolio: {
    id: string;
    type: string;
    exposure: string;
    creditor: AnalysisV3Value;
    status: AnalysisV3Value;
    principal: AnalysisV3Value;
    reportedPrincipal?: AnalysisV3Value;
    limit: AnalysisV3Value;
    availableLimit?: AnalysisV3Value;
    originalAmount?: AnalysisV3Value;
    annualRate?: AnalysisV3Value;
    reportedTotal?: AnalysisV3Value;
    sources?: string[];
    contingent: AnalysisV3Value;
    payment: AnalysisV3Value;
    paymentFrequency: AnalysisV3Value;
    nextPayment: AnalysisV3Value;
    nextDate: AnalysisV3Value;
    maturity?: AnalysisV3Value;
    overdue: AnalysisV3Value;
  }[];
};
