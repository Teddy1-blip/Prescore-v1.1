import { getRuntime } from "../../../lib/platform/runtime";
import { resolveAnalysisTier, type EntitlementDatabase } from "../../../lib/entitlements";
import { loadWorkspaceModelV1, readWorkspaceOperations } from "../../../lib/workspace/service.ts";
import { portfolioReceiptReader } from "../../../lib/workspace/portfolio-receipts";
import { cachedProfile } from "../../../lib/external/checko-profile";
import { documentStorage } from "../../../lib/storage/documents";
import { buildDossierPackZip, canAccessDossierPack, type DossierPackDocumentInputV1 } from "../../../lib/workspace/dossier-pack.ts";
import { readableAnalysis, requireApiUser } from "../api-auth";

export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie, Authorization",
};

function mapDocCategory(category: string | null | undefined, fileName: string): DossierPackDocumentInputV1["category"] {
  const c = String(category ?? "").toUpperCase();
  const f = fileName.toLowerCase();
  if (c.includes("1C") || f.endsWith(".txt")) return "1C_TXT";
  if (c.includes("XLSX") || c.includes("BANK") || f.endsWith(".xlsx")) return "BANK_XLSX";
  if (c.includes("BFO") || c.includes("QUARTERLY") || c.includes("FINANCIAL")) return "BFO_PDF";
  if (c.includes("BKI") || c.includes("CREDIT_HISTORY")) return "BKI";
  if (c.includes("OSV") || c.includes("LEDGER") || c.includes("ACCOUNT")) return "OSV";
  if (c.includes("EGRUL") || c.includes("LEGAL")) return "EGRUL";
  return "OTHER";
}

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return Response.json({ error: "Требуется вход в защищённый кабинет" }, { status: 401, headers: noStoreHeaders });

  const params = new URL(request.url).searchParams;
  const analysisId = params.get("analysisId")?.trim() ?? "";
  if (!analysisId || analysisId.length > 180) {
    return Response.json({ error: "Укажите корректную версию анализа (analysisId)" }, { status: 400, headers: noStoreHeaders });
  }

  try {
    const runtime = getRuntime();
    const db = runtime.DB as unknown as EntitlementDatabase & {
      prepare: (query: string) => {
        bind: (...values: unknown[]) => {
          first: <T = unknown>() => Promise<T | null>;
          all: <T = unknown>() => Promise<{ results?: T[] }>;
          run: () => Promise<unknown>;
        };
      };
    };

    const access = await readableAnalysis(db, analysisId, user);
    if (!access) {
      return Response.json({ error: "Досье не найдено или недоступно" }, { status: 404, headers: noStoreHeaders });
    }

    const isAdmin = Boolean(user.isAdmin);
    const isAssignedAgent = access.access === "agent";
    const isOwner = access.access === "owner";

    const tier = await resolveAnalysisTier(db, {
      analysisId,
      userEmail: access.row.ownerEmail ?? "",
      companyInn: access.row.companyInn,
      privileged: isAdmin || isAssignedAgent,
      readOnly: true,
    });

    const gate = canAccessDossierPack({ isAdmin, isAssignedAgent, isOwner, entitlement: tier });
    if (!gate.allowed) {
      return Response.json(
        {
          error: gate.code === "FULL_ENTITLEMENT_REQUIRED"
            ? "Сборка полного пакета досье (ZIP) доступна на тарифе FULL."
            : "Недостаточно прав для скачивания пакета досье.",
          code: gate.code,
        },
        { status: gate.status, headers: noStoreHeaders },
      );
    }

    const model = await loadWorkspaceModelV1(analysisId, {
      readAccess: async () => access,
      readPortfolioReceipts: portfolioReceiptReader(runtime.DB.pool),
      readTier: async () => tier,
      readOperations: (id, acc) => readWorkspaceOperations(db, id, acc.row.companyInn, user),
      readProfile: async (inn) => {
        const row = await db.prepare("SELECT payload FROM checko_profiles WHERE inn = ? LIMIT 1").bind(inn).first<{ payload: string }>();
        return row ? cachedProfile(row.payload, inn) : undefined;
      },
    });

    if (model.state === "NOT_FOUND" || model.state === "UNAVAILABLE" || !("basic" in model)) {
      return Response.json(
        { error: model.state === "NOT_FOUND" ? "Анализ не найден" : "Модель досье временно недоступна" },
        { status: model.state === "NOT_FOUND" ? 404 : 503, headers: noStoreHeaders },
      );
    }

    // Load original uploaded documents for this company/analysis (read-only).
    const docQueryDb = runtime.DB as unknown as {
      prepare: (query: string) => {
        bind: (...values: unknown[]) => {
          all: <T = unknown>() => Promise<{ results?: T[] }>;
        };
      };
    };
    const docRows = await docQueryDb
      .prepare("SELECT id, category, file_name, content_base64, storage_key, created_at FROM client_documents WHERE company_inn = ? AND (analysis_id = ? OR analysis_id = '') ORDER BY created_at DESC LIMIT 50")
      .bind(access.row.companyInn, analysisId)
      .all<{ id: string; category: string; file_name: string; content_base64: string; storage_key: string; created_at: string }>();

    const documents: DossierPackDocumentInputV1[] = [];
    for (const row of docRows.results ?? []) {
      let bytes: Uint8Array | null = null;
      let missingReason: string | undefined;
      try {
        if (row.content_base64) {
          bytes = new Uint8Array(Buffer.from(row.content_base64, "base64"));
        } else if (row.storage_key) {
          bytes = await documentStorage().get(row.storage_key);
        } else {
          missingReason = "Файл не привязан к хранилищу";
        }
      } catch {
        missingReason = "Оригинал файла временно недоступен в хранилище";
      }
      documents.push({
        id: row.id,
        fileName: row.file_name,
        category: mapDocCategory(row.category, row.file_name),
        receivedAt: row.created_at ?? null,
        bytes,
        missingReason,
      });
    }

    const includeValuationRaw = (params.get("includeValuation") ?? "").trim().toLowerCase();
    const includeValuation = (includeValuationRaw === "1" || includeValuationRaw === "true") && (tier === "FULL" || isAdmin);

    const pack = await buildDossierPackZip({
      model,
      documents,
      includeBrokerRouting: isAdmin || isAssignedAgent,
      includeValuation,
    });

    const bodyBytes = new Uint8Array(pack.bytes);
    return new Response(bodyBytes, {
      status: 200,
      headers: {
        ...noStoreHeaders,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${pack.fileName}"`,
        "Content-Length": String(bodyBytes.byteLength),
      },
    });
  } catch {
    return Response.json({ error: "Не удалось собрать пакет досье" }, { status: 500, headers: noStoreHeaders });
  }
}
