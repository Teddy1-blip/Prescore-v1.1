import {portfolioReceiptReader} from '../../../lib/workspace/portfolio-receipts';
import {checkoKey,checkoState,loadChecko,validInn} from "../../../lib/external/checko-cache";
import {cachedProfile} from "../../../lib/external/checko-profile";
import { getRuntime } from "../../../lib/platform/runtime";
import { resolveAnalysisTier, type EntitlementDatabase } from "../../../lib/entitlements";
import { loadWorkspaceModelV1, parseSavedAnalysis, readWorkspaceOperations, type WorkspaceServiceDependencies } from "../../../lib/workspace/service.ts";
import { ownedDossier } from "../../../lib/workspace/dossier.ts";
import { dossierSources } from "../../../lib/workspace/dossier-sources.ts";
import { buildDossierAnchorAnalysis, withDossierSources } from "../../../lib/workspace/dossier-bank.ts";
import { readableAnalysis, requireApiUser, resolveWorkspaceOwner } from "../api-auth";

import {cashEvidence} from "../../../lib/workspace/cash-evidence.ts";
import {isCashSeries} from "../../../lib/workspace/cash-series.ts";
import {compareDecisionRevisions,listDecisionRevisions,persistDecisionRevision,readCachedDecisionRevision,readDecisionRevision,type DecisionRevisionDatabase} from "../../../lib/credit-engine/production/decision-history.ts";

export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie, Authorization",
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStoreHeaders });
}

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return json({ error: "Требуется вход в защищённый кабинет" }, 401);

  const params = new URL(request.url).searchParams;
  let analysisId = params.get("analysisId")?.trim() ?? "";
  const dossierId = params.get("dossierId")?.trim() ?? "";
  if ((!analysisId && !dossierId) || analysisId.length > 180 || dossierId.length > 180) {
    return json({ error: "Укажите корректную версию анализа" }, 400);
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

    let inMemoryAccess: { row: { payload: string; companyInn: string; ownerEmail: string }; access: "owner" | "admin" } | null = null;
    if (!analysisId && dossierId) {
      const { ownerEmail } = resolveWorkspaceOwner(request, user);
      const pool = runtime.DB.pool;
      const company = await ownedDossier(pool, ownerEmail, dossierId);
      if (!company) return json({ version: "PRESCORE-WORKSPACE-MODEL-1.0.0", state: "NOT_FOUND", analysisId: "" }, 404);
      const existing = await db.prepare("SELECT id FROM analyses WHERE owner_email = ? AND company_inn = ? AND archive_state = 'ACTIVE' ORDER BY created_at DESC, id DESC LIMIT 1")
        .bind(ownerEmail, company.inn).first<{ id: string }>();
      if (existing?.id) {
        analysisId = existing.id;
      } else {
        const allRows = await dossierSources(pool, ownerEmail, company.id);
        if (!allRows.length) return json({ version: "PRESCORE-WORKSPACE-MODEL-1.0.0", state: "NOT_FOUND", analysisId: "" }, 404);
        const now = new Date().toISOString();
        const today = now.slice(0, 10);
        const companyName = allRows.flatMap(r => r.payload.publicProfile?.company?.name ? [r.payload.publicProfile.company.name] : []).at(-1) || `Компания ИНН ${company.inn}`;
        const iso = (v?: string | null) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.slice(0, 10)) ? v.slice(0, 10) : null;
        const dates = allRows.flatMap(r => [iso(r.payload.envelope.periodTo), iso(r.payload.snapshot?.period.to), iso(r.payload.snapshot?.period.asOf), iso(r.payload.account51?.to), iso(r.payload.bki?.reportDate)]).filter((d): d is string => Boolean(d)).sort();
        const fromDates = allRows.flatMap(r => [iso(r.payload.envelope.periodFrom), iso(r.payload.snapshot?.period.from), iso(r.payload.account51?.from)]).filter((d): d is string => Boolean(d)).sort();
        const toDate = dates.at(-1) ?? today;
        const fromDate = fromDates[0] ?? toDate;
        const anchor = buildDossierAnchorAnalysis({
          companyInn: company.inn,
          companyName,
          fileName: `Досье · ${company.inn}`,
          periodFrom: fromDate,
          periodTo: toDate,
          createdAt: now,
        });
        const next = withDossierSources(anchor, allRows);
        analysisId = next.id;
        inMemoryAccess = {
          row: { payload: JSON.stringify(next), companyInn: next.companyInn, ownerEmail },
          access: user.isAdmin && ownerEmail !== user.email ? "admin" : "owner",
        };
      }
    }

    let ownerRead=false;
    const historyDb = db as unknown as DecisionRevisionDatabase;
    const dependencies: WorkspaceServiceDependencies = {
      readAccess: async (id) => {
        if (inMemoryAccess && id === analysisId) {
          ownerRead = inMemoryAccess.access === "owner";
          return inMemoryAccess;
        }
        const access=await readableAnalysis(db, id, user, user.isAdmin && new URL(request.url).pathname === '/api/admin' && new URL(request.url).searchParams.get('archive') === 'archived');
        ownerRead=access?.access==='owner';
        return access;
      },
      readPortfolioReceipts: portfolioReceiptReader(runtime.DB.pool),
      readTier: (id, access) => resolveAnalysisTier(db, {
        analysisId: id,
        userEmail: (access.row.ownerEmail || user.email).trim().toLowerCase(),
        companyInn: access.row.companyInn,
        privileged: user.isAdmin,
        readOnly: true,
      }),
      readProfile: async (inn) => {
        const env=getRuntime(),key=checkoKey(env);
        if(key&&validInn(inn)){
          const selected=await loadChecko(env.DB,inn,{key,cacheOnly:!ownerRead});
          return {profile:selected.profile,state:checkoState(selected)};
        }
        const row = await db.prepare("SELECT payload FROM checko_profiles WHERE inn = ? LIMIT 1").bind(inn).first<{ payload: string }>();
        if (!row) return undefined;
        try { return cachedProfile(row.payload,inn); } catch { return undefined; }
      },
      readOperations: (id, access) => readWorkspaceOperations(db, id, access.row.companyInn, user),
      readCachedDecision: inMemoryAccess ? undefined : (query) => readCachedDecisionRevision(historyDb, query),
      recordDecision: inMemoryAccess ? undefined : ({canonical,report,access,banking,cache,cacheInputFingerprint}) => persistDecisionRevision(historyDb,{canonical,report,access,banking,cache,cacheInputFingerprint}).then(()=>undefined),
    };
    if (params.get("projection") === "decision-history" || params.get("projection") === "decision-revision" || params.get("projection") === "decision-diff") {
      const access=await dependencies.readAccess(analysisId);
      if(!access)return json({error:"Анализ недоступен."},404);
      if(await dependencies.readTier(analysisId,access)!=="FULL")return json({error:"История решений доступна в полном анализе."},403);
      const historyDb=db as unknown as DecisionRevisionDatabase;
      if(params.get("projection")==="decision-history")return json({analysisId,revisions:await listDecisionRevisions(historyDb,analysisId)});
      if(params.get("projection")==="decision-revision"){
        const snapshotId=params.get("snapshotId")??"";
        if(!/^sha256:[0-9a-f]{64}$/.test(snapshotId))return json({error:"Некорректная версия решения."},400);
        const revision=await readDecisionRevision(historyDb,analysisId,snapshotId);
        return revision?json({analysisId,snapshotId,model:revision.model}):json({error:"Версия решения не найдена."},404);
      }
      const from=params.get("from")??"",to=params.get("to")??"";
      if(!/^sha256:[0-9a-f]{64}$/.test(from)||!/^sha256:[0-9a-f]{64}$/.test(to))return json({error:"Укажите две корректные версии решения."},400);
      const diff=await compareDecisionRevisions(historyDb,analysisId,from,to);
      return diff?json({analysisId,...diff}):json({error:"Одна из версий решения не найдена."},404);
    }
    if (params.get("projection") === "cash-operations") {
      const month = params.get("month") ?? "";
      const series = params.get("series");
      const offset = Number(params.get("offset") ?? 0);
      if ((month!=="all" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) || !isCashSeries(series) || !Number.isSafeInteger(offset) || offset < 0) {
        return json({error: "Некорректный период или показатель."}, 400);
      }
      const access = await dependencies.readAccess(analysisId);
      if (!access) return json({error: "Анализ недоступен."}, 404);
      if (await dependencies.readTier(analysisId, access) !== "FULL") {
        return json({error: "Детализация операций доступна в полном анализе."}, 403);
      }
      const result = cashEvidence(parseSavedAnalysis(access, analysisId), month, series, offset);
      return json(result.body, result.status);
    }
    const workspace = await loadWorkspaceModelV1(analysisId, dependencies);
    if (workspace.state === "NOT_FOUND") return json(workspace, 404);
    if (workspace.state === "UNAVAILABLE") return json(workspace, 503);
    return json(workspace);
  } catch {
    return json({ version: "PRESCORE-WORKSPACE-MODEL-1.0.0", state: "UNAVAILABLE", analysisId }, 503);
  }
}
