import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { evaluateBrokerRouting } from "../lib/credit-engine/production/broker-routing.ts";
import { buildDossierPackZip, canAccessDossierPack } from "../lib/workspace/dossier-pack.ts";
import {
  calculateTieredPartnerCommission,
  resolveCommissionProductCategory,
} from "../lib/partner-commissions.ts";

const ROOT = process.cwd();

function parseStoreZipEntries(zipBytes) {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= zipBytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    const data = zipBytes.subarray(dataStart, dataStart + compSize);
    assert.equal(method, 0, `Expected STORE method for pure-Node fallback entry ${name}`);
    entries.set(name, data);
    offset = dataStart + compSize;
  }
  return entries;
}

function makeRoutingInput(overrides = {}) {
  return {
    asOfDate: "2026-04-01",
    hasLegalProfile: true,
    requestedAmountRub: 20_000_000,
    riskAssessment: {
      findings: [],
    },
    financingReadiness: {
      level: "HIGH",
    },
    creditAssessment: {
      status: "RATED",
      confidence: "HIGH",
    },
    debtCapacity: {
      status: "AVAILABLE",
      operatingBasis: { fullMonthCount: 6 },
      unsecuredCapacity: { maxPrincipalPrudential: 45_000_000 },
      securedCapacity: { available: false, maxPrincipalPrudential: null },
      coverageRatios: { proFormaDscr: { prudential: 1.8 } },
    },
    productSelection: {
      candidates: [
        { productFamily: "WORKING_CAPITAL_LOAN", fitLevel: "STRONG_MATCH", rank: 1 },
        { productFamily: "FACTORING", fitLevel: "CONDITIONAL_MATCH", rank: 2 },
        { productFamily: "BANK_GUARANTEE", fitLevel: "NOT_RECOMMENDED", rank: 3 },
      ],
    },
    financialAnalysis: {
      latestAnnual: { period: "2025-12-31" },
    },
    creditPortfolio: {
      creditHistorySnapshots: [{ id: "snap-1" }],
      obligations: [],
    },
    ...overrides,
  };
}

test("Broker routing: REJECT on global stop-factor with clean Russian reasons", () => {
  const decision = evaluateBrokerRouting(
    makeRoutingInput({
      creditAssessment: { status: "NOT_RATABLE_GLOBAL_STOP", confidence: "HIGH" },
      financingReadiness: { level: "NOT_READY" },
      riskAssessment: {
        findings: [
          {
            code: "COMPANY_LIQUIDATION_ACTIVE",
            status: "TRIGGERED",
            severity: "CRITICAL",
            domain: "LEGAL",
          },
        ],
      },
    }),
  );
  assert.equal(decision.lane, "REJECT");
  assert.equal(decision.recommendedChannel, "DECLINED_STOP");
  assert.ok(decision.reasons.length >= 1);
  for (const r of decision.reasons) {
    assert.doesNotMatch(r, /\b[A-Z]{2,}_[A-Z0-9_]+\b/, `Raw code leaked into reason: ${r}`);
  }
});

test("Broker routing: AUTO on clean case within capacity", () => {
  const decision = evaluateBrokerRouting(makeRoutingInput());
  assert.equal(decision.lane, "AUTO");
  assert.equal(decision.recommendedChannel, "MARKETPLACE_AUTO");
  assert.deepEqual(decision.eligibleProductCodes, ["WORKING_CAPITAL_LOAN", "FACTORING"]);
  assert.equal(
    decision.packageChecklist.find((item) => item.key === "BANK_STATEMENTS")?.status,
    "PRESENT",
  );
});

test("Broker routing: MANUAL when requested amount exceeds capacity or compliance flag exists", () => {
  const overLimit = evaluateBrokerRouting(
    makeRoutingInput({ requestedAmountRub: 90_000_000 }),
  );
  assert.equal(overLimit.lane, "MANUAL");
  assert.equal(overLimit.recommendedChannel, "BROKER_DESK");

  const withCompliance = evaluateBrokerRouting(
    makeRoutingInput({
      riskAssessment: {
        findings: [
          {
            code: "COMPLIANCE_LOW_TAX_BURDEN",
            status: "TRIGGERED",
            domain: "COMPLIANCE",
            severity: "HIGH",
          },
        ],
      },
    }),
  );
  assert.equal(withCompliance.lane, "MANUAL");
  assert.equal(withCompliance.recommendedChannel, "BROKER_DESK");
});

test("Dossier pack RBAC: admin, assigned agent, FULL owner allowed; FREE owner and non-owner 403", () => {
  assert.equal(canAccessDossierPack({ isAdmin: true, isAssignedAgent: false, isOwner: false, entitlement: "FREE" }).allowed, true);
  assert.equal(canAccessDossierPack({ isAdmin: false, isAssignedAgent: true, isOwner: false, entitlement: "FREE" }).allowed, true);
  assert.equal(canAccessDossierPack({ isAdmin: false, isAssignedAgent: false, isOwner: true, entitlement: "FULL" }).allowed, true);

  const freeOwner = canAccessDossierPack({ isAdmin: false, isAssignedAgent: false, isOwner: true, entitlement: "FREE" });
  assert.equal(freeOwner.allowed, false);
  assert.equal(freeOwner.status, 403);

  const stranger = canAccessDossierPack({ isAdmin: false, isAssignedAgent: false, isOwner: false, entitlement: "FULL" });
  assert.equal(stranger.allowed, false);
  assert.equal(stranger.status, 403);
});

test("Dossier pack ZIP: deterministic archive with manifest, sanitized summary, and missing doc handling", async () => {
  const sampleModel = {
    analysisId: "an-pack-1",
    entitlement: "FULL",
    basic: {
      analysis: {
        id: "an-pack-1",
        company: {
          name: "ООО «ТестПак»",
          inn: "7701234567",
        },
        createdAt: "2026-04-01T00:00:00Z",
        period: { from: "2025-10-01", to: "2026-03-31" },
      },
      account51Reconciliation: [],
      financingRequest: { amount: 20_000_000, product: "Оборотный кредит" },
    },
    full: {
      report: {
        meta: { asOfDate: "2026-04-01" },
        readiness: { level: "HIGH" },
        allActiveRisks: [
          {
            title: "Проверка секрета",
            status: { label: "Умеренный" },
            text: "Bearer super-secret-jwt-value",
            confidence: "HIGH",
          },
        ],
        sourceNotesRu: [],
      },
      canonical: {
        prescoreIndex: { value: 760 },
        creditAssessment: { status: "RATED", confidence: "HIGH" },
        financingReadiness: { level: "HIGH" },
        debtCapacity: {
          status: "AVAILABLE",
          operatingBasis: { fullMonthCount: 6 },
          headlineCapacity: {
            monthlyIncrementalDebtServiceCapacity: { prudential: 1_500_000 },
          },
          unsecuredCapacity: { maxPrincipalPrudential: 40_000_000 },
        },
        productSelection: {
          candidates: [{ productFamily: "WORKING_CAPITAL_LOAN", fitLevel: "STRONG_MATCH", rank: 1 }],
        },
      },
    },
  };

  const result = await buildDossierPackZip({
    model: sampleModel,
    asOfDate: "2026-04-01",
    includeBrokerRouting: true,
    documents: [
      {
        id: "doc-1",
        fileName: "vyposka_1c.txt",
        category: "1C_TXT",
        receivedAt: "2026-03-31",
        bytes: new TextEncoder().encode("1CClientBankExchange\n"),
      },
      {
        id: "doc-2",
        fileName: "bfo_2025.pdf",
        category: "BFO_PDF",
        receivedAt: "2026-03-30",
        bytes: null,
        missingReason: "Файл отсутствует в хранилище",
      },
    ],
  });

  assert.equal(result.fileName, "prescore-dossier-7701234567-2026-04-01.zip");
  assert.ok(result.bytes instanceof Uint8Array);
  assert.ok(result.bytes.length > 100);
  // PKZIP local file header signature "PK\x03\x04"
  assert.equal(result.bytes[0], 0x50);
  assert.equal(result.bytes[1], 0x4b);
  assert.equal(result.bytes[2], 0x03);
  assert.equal(result.bytes[3], 0x04);

  const entries = parseStoreZipEntries(result.bytes);
  assert.ok(entries.has("00_passport_summary.json"));
  assert.ok(entries.has("01_passport_summary.txt"));
  assert.ok(entries.has("02_manifest.json"));
  assert.ok(entries.has("documents/vyposka_1c.txt"));

  const summaryJson = new TextDecoder().decode(entries.get("00_passport_summary.json"));
  assert.doesNotMatch(summaryJson, /super-secret-jwt-value/);

  const manifest = JSON.parse(new TextDecoder().decode(entries.get("02_manifest.json")));
  assert.equal(manifest.includedDocumentCount, 1);
  assert.equal(manifest.missingDocumentCount, 1);
  assert.equal(manifest.documents[0].included, true);
  assert.ok(manifest.documents[0].sha256 && manifest.documents[0].sha256.length === 64);
  assert.equal(manifest.documents[1].included, false);
});

test("Tiered partner commissions: accurate brackets across small/medium/large deals, no -0", () => {
  assert.equal(resolveCommissionProductCategory("Оборотный кредит"), "CREDIT");
  assert.equal(resolveCommissionProductCategory("Факторинг"), "FACTORING");
  assert.equal(resolveCommissionProductCategory("Лизинг оборудования"), "LEASING");
  assert.equal(resolveCommissionProductCategory("Банковская гарантия 44-ФЗ"), "GUARANTEE");

  // 5M CREDIT: 5M * 2.0% = 100,000
  const small = calculateTieredPartnerCommission(5_000_000, "CREDIT", 60);
  assert.equal(small.totalCommissionRub, 100_000);
  assert.equal(small.partnerPayoutRub, 60_000);
  assert.equal(small.platformMarginRub, 40_000);
  assert.equal(small.effectiveRatePct, 2);

  // 35M CREDIT: 10M * 2.0% (200k) + 25M * 1.5% (375k) = 575,000
  const medium = calculateTieredPartnerCommission(35_000_000, "CREDIT", 50);
  assert.equal(medium.totalCommissionRub, 575_000);
  assert.equal(medium.partnerPayoutRub + medium.platformMarginRub, medium.totalCommissionRub);
  assert.equal(medium.tiersApplied.length, 2);

  // 250M CREDIT: 10M*2% (200k) + 40M*1.5% (600k) + 150M*1.0% (1.5M) + 50M*0.7% (350k) = 2,650,000
  const large = calculateTieredPartnerCommission(250_000_000, "CREDIT", 50);
  assert.equal(large.totalCommissionRub, 2_650_000);
  assert.equal(large.tiersApplied.length, 4);
  assert.equal(large.partnerPayoutRub + large.platformMarginRub, large.totalCommissionRub);

  // Invalid / negative -> 0, no -0
  const zero = calculateTieredPartnerCommission(-100, "FACTORING", 50);
  assert.equal(zero.totalCommissionRub, 0);
  assert.equal(Object.is(zero.effectiveRatePct, -0), false);
});

test("DB schema hygiene: migration 0013 is idempotent and lib/db/schema.ts covers all 52 tables + deals columns", () => {
  const migration0013 = fs.readFileSync(
    path.join(ROOT, "lib", "db", "migrations", "0013_deals_and_runtime_hygiene.sql"),
    "utf8",
  );
  assert.doesNotMatch(migration0013, /\bDROP\s+(?:TABLE|COLUMN)\b/i);
  assert.match(migration0013, /ALTER TABLE deals ADD COLUMN IF NOT EXISTS term_months/i);

  const schemaSrc = fs.readFileSync(path.join(ROOT, "lib", "db", "schema.ts"), "utf8");
  for (const col of [
    "term_months",
    "contact_channel",
    "contact_value",
    "attached_package",
    "company_inn",
    "dossier_id",
  ]) {
    assert.ok(schemaSrc.includes(`"${col}"`), `Missing deals column in lib/db/schema.ts: ${col}`);
  }
  assert.match(schemaSrc, /bigint\("size_bytes"/);

  const migrationsDir = path.join(ROOT, "lib", "db", "migrations");
  const migrationTables = new Set();
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql"))) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    for (const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+"?([A-Za-z0-9_]+)"?/gi)) {
      migrationTables.add(m[1]);
    }
  }
  const schemaTables = new Set();
  for (const m of schemaSrc.matchAll(/pgTable\(\s*"([A-Za-z0-9_]+)"/g)) {
    schemaTables.add(m[1]);
  }
  const missingTables = [...migrationTables].filter((t) => !schemaTables.has(t));
  assert.deepEqual(missingTables, []);
});
