import type { AnalysisResult } from "./bank-intake.ts";
import type { CompanyProfileData } from "../../company-profile.ts";
import type { RiskFact } from "./risk-core.ts";

export * from "./risk-core.ts";

export type RiskShadowInput = { analysis: AnalysisResult; companyProfile?: CompanyProfileData; asOfDate: string; extraFacts?: RiskFact[] };

export type ProfileRiskInput = Omit<RiskShadowInput, "analysis"> & {
  analysis: Pick<AnalysisResult, "companyInn" | "legalRegistryV1" | "sourceManifest" | "creditHistory" | "creditPortfolioV1" | "financialAnalysisV2">;
};
