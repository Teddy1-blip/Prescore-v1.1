import type { SourceEnvelope } from "./credit-engine/contracts/sources";
import type { FinancialShadowFields } from "./credit-engine/financial-analysis/integration";

export type CompanyProfileData = FinancialShadowFields & {
  externalFacts?: import("./external/records.ts").ExternalFacts;
  inn: string;
  source: string;
  fetchedAt: string;
  cached: boolean;
  failedMethods: string[];
  company: {
    name: string; fullName: string; ogrn: string; kpp: string; status: string;
    registrationDate: string; region: string; address: string; addressUnreliable: boolean;
    okvedCode: string; okved: string; capital: number;
    managers: Array<{ name: string; position: string; inn: string }>;
    foundersCount: number;
  };
  finances: {
    latestYear: string; years: string[]; revenue: number; revenueGrowth: number | null;
    profit: number; assets: number; currentAssets: number; equity: number;
    currentLiabilities: number; receivables: number; cash: number; payables: number;
    currentLiquidity: number | null; autonomy: number | null; returnOnSales: number | null;
    nonCurrentAssets?: number | null; inventories?: number | null; inputVat?: number | null;
    longTermLiabilities?: number | null; longTermBorrowings?: number | null; shortTermBorrowings?: number | null;
    costOfSales?: number | null; grossProfit?: number | null; operatingProfit?: number | null;
    interestExpense?: number | null; profitBeforeTax?: number | null;
    workingCapital?: number | null; debtToEquity?: number | null; interestCoverage?: number | null;
    fieldsPresent?: string[];
  };
  legal: { legalCases: number; enforcements: number; enforcementDebt: number; inspections: number; bankruptcyMessages: number };
  sourceManifest?: { bfo?: SourceEnvelope; external?: SourceEnvelope[] };
  sourceStatus?: Array<{ endpoint: string; status: "available" | "partial" | "unavailable"; retrievedAt: string }>;
  externalBanks?: Array<{ name: string; bik: string; account: string; status: "BANK_FOUND_IN_EXTERNAL_DATA"; evidence: string }>;
  timeline?: Array<{ eventType: string; eventDate: string; entityType: string; description: string; source: string; severityCandidate: "information" | "review" }>;
  enforcementItems?: Array<{ number: string; date: string; amount: number | null; state: string; subject: string; active: boolean; source: string }>;
  legalCaseItems?: Array<{ number: string; date: string; amount: number | null; role: "PLAINTIFF" | "DEFENDANT" | "OTHER"; status: string; court: string; source: string }>;
  inspectionItems?: Array<{ date: string; authority: string; type: string; result: string; violations: string; status: string; source: string }>;
  registryMessages?: Array<{ messageType: string; date: string; title: string; sourceId: string; classification: "INFORMATIONAL" | "REVIEW" | "HIGH_RISK_CANDIDATE" | "CRITICAL_CANDIDATE"; source: string }>;
  contracts?: {
    totalCount: number; activeCount: number; completedCount: number;
    totalAmount: number; activeAmount: number; topCustomerShare: number | null;
    items: Array<{ number: string; customer: string; law: string; amount: number; signedAt: string; executionAt?: string; status: string }>;
  };
  signals: Array<{ severity: "critical" | "warning" | "info"; title: string; detail: string }>;
};
