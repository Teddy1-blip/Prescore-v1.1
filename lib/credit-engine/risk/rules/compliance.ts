import { numeric, rule } from "./factory.ts";
import { threshold as t, get, missing, result, adequate } from "../common.ts";

const spec = (code: string, facts: string[]) => ({
  code,
  domain: "COMPLIANCE" as const,
  scope: "CREDIT_RISK" as const,
  calibrationClass: "PRE_CREDIT_LAB" as const,
  requiredFactCodes: facts,
});

export const complianceRules = [
  numeric(
    {
      ...spec("RISK-COMP-LOW-TAX-BURDEN", ["BANK_TAX_TO_OPERATING_RATIO", "BANK_COVERAGE_ADEQUATE"]),
      thresholds: [
        t("LT", 0.009, "BANK_TAX_TO_OPERATING_BELOW_0_9_PCT"),
        t("LT", 0.015, "BANK_TAX_TO_OPERATING_BELOW_1_5_PCT"),
      ],
    },
    (n) => {
      if (n < 0.009) {
        return {
          severity: "HIGH",
          reason: "LOW_TAX_BURDEN_CRITICAL_BAND",
          threshold: t("LT", 0.009, "BANK_TAX_TO_OPERATING_BELOW_0_9_PCT"),
        };
      }
      if (n < 0.015) {
        return {
          severity: "MEDIUM",
          reason: "LOW_TAX_BURDEN_WATCH_BAND",
          threshold: t("LT", 0.015, "BANK_TAX_TO_OPERATING_BELOW_1_5_PCT"),
        };
      }
      return null;
    },
  ),
  rule(
    {
      ...spec("RISK-COMP-TRANSIT-OPERATIONS", ["BANK_TRANSIT_INDEX", "BANK_TAX_TO_OPERATING_RATIO", "BANK_COVERAGE_ADEQUATE"]),
      thresholds: [
        t("GTE", 0.92, "HIGH_TRANSIT_INDEX_WITH_LOW_TAX"),
        t("GTE", 0.85, "ELEVATED_TRANSIT_INDEX_WITH_LOW_TAX"),
      ],
    },
    (d) => {
      const transit = get(d, "BANK_TRANSIT_INDEX");
      const tax = get(d, "BANK_TAX_TO_OPERATING_RATIO");
      const cov = get(d, "BANK_COVERAGE_ADEQUATE");
      const fs = [transit, tax, cov];
      if (
        !cov || cov.status !== "KNOWN" || cov.value !== true || !adequate(cov.confidence) ||
        !transit || transit.status !== "KNOWN" || typeof transit.value !== "number" || !adequate(transit.confidence) ||
        !tax || tax.status !== "KNOWN" || typeof tax.value !== "number" || !adequate(tax.confidence)
      ) {
        return missing(fs, ["COMPLIANCE_EVIDENCE_INSUFFICIENT"]);
      }
      if (transit.value >= 0.92 && tax.value < 0.009) {
        return {
          ...result("TRIGGERED", fs, ["HIGH_TRANSIT_WITH_MINIMAL_TAX"]),
          severity: "HIGH",
          actualValue: transit.value,
          unit: "RATIO",
          threshold: t("GTE", 0.92, "HIGH_TRANSIT_INDEX_WITH_LOW_TAX"),
        };
      }
      if (transit.value >= 0.85 && tax.value < 0.015) {
        return {
          ...result("TRIGGERED", fs, ["ELEVATED_TRANSIT_OPERATIONS"]),
          severity: "MEDIUM",
          actualValue: transit.value,
          unit: "RATIO",
          threshold: t("GTE", 0.85, "ELEVATED_TRANSIT_INDEX_WITH_LOW_TAX"),
        };
      }
      return result("NOT_TRIGGERED", fs);
    },
  ),
];
