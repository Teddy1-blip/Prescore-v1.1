import type { AnalysisResult } from "../contracts/bank-intake.ts";
import type { CompanyProfileData } from "../../company-profile.ts";
import { CASE_URGENCIES, type FinancingCaseField, type FinancingCaseInputV1 } from "../contracts/context.ts";
import { canonicalAsOf, type CanonicalSavedInput } from "./orchestrator.ts";

// Adapt persisted declarations to the existing canonical input contracts, not new formulas.
export function savedCanonicalInput(analysis: AnalysisResult, companyProfile?: CompanyProfileData): CanonicalSavedInput {
  const input = { analysis, companyProfile };
  const r = analysis.financingRequestV1;
  if (!r) return input;
  const asOfDate = canonicalAsOf(input);
  const field = <T>(value: T | null): FinancingCaseField<T> => ({
    value,
    source: "CLIENT_DECLARED",
    status: value === null ? "UNKNOWN" : "KNOWN",
    confidence: value === null ? "UNKNOWN" : "MEDIUM",
    evidenceAsOf: r.receivedAt.slice(0, 10),
    warnings: ["CLIENT_DECLARED_NOT_INDEPENDENT_PROOF"],
  });
  const financingCase: FinancingCaseInputV1 = {
    caseId: "client-request-" + analysis.id,
    companyInn: analysis.companyInn,
    asOfDate,
    ...(r.contractReference ? { contractReference: field(r.contractReference) } : {}),
    ...(r.collateralProfile ? { collateralProfile: r.collateralProfile } : {}),
    ...(r.groupContext ? { groupContext: r.groupContext } : {}),
    requestedAmount: field(r.amount),
    requestedTermMonths: field(r.termMonths),
    financingPurpose: field(r.purpose === "UNKNOWN" ? null : r.purpose),
    requestedProduct: field(r.product === "UNKNOWN" ? null : r.product),
    urgency: field<typeof CASE_URGENCIES[number]>(!r.urgency || r.urgency === "UNKNOWN" ? null : r.urgency),
  };
  return {
    ...input,
    financingCase,
    scenarios: r.annualRatePercent !== null && r.termMonths !== null
      ? [{
          scenarioId: "client-scenario-" + analysis.id,
          annualRatePercent: r.annualRatePercent,
          termMonths: r.termMonths,
          paymentFrequency: "MONTHLY",
          amortization: "ANNUITY",
          scenarioSource: "Явно заданные клиентом ставка и срок, не предложение банка",
          evidenceAsOf: r.receivedAt.slice(0, 10),
          confidence: "MEDIUM",
        }]
      : [],
  };
}
