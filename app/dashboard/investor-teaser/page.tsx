import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getRuntime } from "../../../lib/platform/runtime";
import { readableAnalysis, requireApiUser } from "../../api/api-auth";
import { resolveAnalysisTier, type EntitlementDatabase } from "../../../lib/entitlements";
import { loadWorkspaceModelV1, readWorkspaceOperations } from "../../../lib/workspace/service.ts";
import { portfolioReceiptReader } from "../../../lib/workspace/portfolio-receipts";
import { cachedProfile } from "../../../lib/external/checko-profile";
import { buildInvestorTeaserModel } from "../../../lib/workspace/investor-teaser.ts";
import { isReportFixtureAllowed } from "../report-v2/fixture-gate.ts";
import { InvestorTeaserReport } from "./teaser-report.tsx";
import "./teaser.css";

export const dynamic = "force-dynamic";

export default async function InvestorTeaserPage({
  searchParams,
}: {
  searchParams: Promise<{ analysisId?: string; lab?: string; sample?: string }>;
}) {
  const query = await searchParams;

  // Strictly block QA/Lab fixture query params in production.
  if (query.lab && !isReportFixtureAllowed("lab")) notFound();
  if (query.sample && !isReportFixtureAllowed("sample")) notFound();

  const analysisId = query.analysisId?.trim() ?? "";
  if (!analysisId || analysisId.length > 180) {
    redirect("/dashboard?view=valuation");
  }

  const user = await requireApiUser();
  if (!user) {
    redirect(
      "/login?returnTo=" +
        encodeURIComponent(`/dashboard/investor-teaser?analysisId=${encodeURIComponent(analysisId)}`),
    );
  }

  const runtime = getRuntime();
  const db = runtime.DB as unknown as EntitlementDatabase & Parameters<typeof readWorkspaceOperations>[0];

  // Strictly read-only: zero DB mutations in GET.
  const model = await loadWorkspaceModelV1(analysisId, {
    readAccess: (id) => readableAnalysis(db, id, user),
    readPortfolioReceipts: portfolioReceiptReader(runtime.DB.pool),
    readTier: (id, access) =>
      resolveAnalysisTier(db, {
        analysisId: id,
        userEmail: access.row.ownerEmail ?? "",
        companyInn: access.row.companyInn,
        privileged: Boolean(user.isAdmin) || access.access === "agent",
        readOnly: true,
      }),
    readOperations: (id, access) => readWorkspaceOperations(db, id, access.row.companyInn, user),
    readProfile: async (inn) => {
      const row = await db.prepare("SELECT payload FROM checko_profiles WHERE inn = ? LIMIT 1").bind(inn).first<{ payload: string }>();
      return row ? cachedProfile(row.payload, inn) : undefined;
    },
  });

  if (model.state === "NOT_FOUND") notFound();

  if ("entitlement" in model && (model.entitlement !== "FULL" || model.fullAvailability === "LOCKED")) {
    return (
      <main className="it-root">
        <section className="it-block">
          <span className="it-eyebrow">ДОСТУПНО В FULL-ПРОФИЛЕ</span>
          <h1 className="it-title">Инвестиционный тизер (PDF)</h1>
          <p className="it-subtitle">
            Печатный инвестиционный тизер и аналитическая оценка стоимости компании доступны на тарифе FULL.
          </p>
          <div className="it-toolbar-actions">
            <Link className="it-btn it-btn-primary" href={`/checkout?analysisId=${encodeURIComponent(analysisId)}`}>
              Открыть FULL
            </Link>
            <Link className="it-btn" href={`/dashboard?analysisId=${encodeURIComponent(analysisId)}&view=valuation`}>
              Вернуться в кабинет
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (!("basic" in model) || !model.full) {
    return (
      <main className="it-root">
        <section className="it-block">
          <h1 className="it-title">Инвестиционный тизер временно недоступен</h1>
          <p className="it-subtitle">
            Загрузите бухгалтерскую отчётность (БФО) или банковские выписки за 3 и более полных месяцев.
          </p>
          <Link className="it-btn" href={`/dashboard?analysisId=${encodeURIComponent(analysisId)}&view=valuation`}>
            Вернуться в кабинет
          </Link>
        </section>
      </main>
    );
  }

  const teaser = buildInvestorTeaserModel(model);
  if (!teaser) {
    return (
      <main className="it-root">
        <section className="it-block">
          <h1 className="it-title">Недостаточно данных для тизера</h1>
          <p className="it-subtitle">Проверьте загрузку БФО и выписок в разделе «Документы».</p>
          <Link className="it-btn" href={`/dashboard?analysisId=${encodeURIComponent(analysisId)}&view=valuation`}>
            Вернуться в кабинет
          </Link>
        </section>
      </main>
    );
  }

  return <InvestorTeaserReport teaser={teaser} />;
}
