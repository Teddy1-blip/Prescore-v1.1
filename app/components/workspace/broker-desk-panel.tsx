"use client";

import { useMemo } from "react";
import type { WorkspaceModelV1 } from "../../../lib/workspace/model";
import { evaluateBrokerRouting } from "../../../lib/credit-engine/production/broker-routing";
import { calculateTieredPartnerCommission } from "../../../lib/partner-commissions";

function fmtRub(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${new Intl.NumberFormat("ru-RU").format(Math.round(v))} ₽`;
}

const LANE_META = {
  AUTO: { label: "AUTO · Прямой конвейер", tone: "positive" },
  MANUAL: { label: "MANUAL · Ручной андеррайтинг", tone: "warning" },
  REJECT: { label: "REJECT · Стоп-факторы", tone: "critical" },
} as const;

/** Internal broker/admin routing & tiered commission desk. Never mounted on regular client screens. */
export function BrokerDeskPanel({
  model,
  dealAmountRub,
  productLabel,
}: {
  model: WorkspaceModelV1;
  dealAmountRub?: number | null;
  productLabel?: string | null;
}) {
  const canonical = model.full?.canonical;
  const routing = useMemo(() => {
    if (!canonical) return null;
    return evaluateBrokerRouting({
      asOfDate: model.full?.report.meta.asOfDate ?? new Date().toISOString().slice(0, 10),
      financingReadiness: canonical.financingReadiness,
      creditAssessment: canonical.creditAssessment,
      debtCapacity: canonical.debtCapacity,
      productSelection: canonical.productSelection,
      hasLegalProfile: Boolean(model.basic.checko || model.basic.legalRegistry),
      requestedAmountRub: dealAmountRub ?? model.basic.financingRequest?.amount ?? null,
    });
  }, [canonical, model, dealAmountRub]);

  const targetAmount =
    dealAmountRub ??
    model.basic.financingRequest?.amount ??
    model.full?.report.financingGuide?.targetAmountRub ??
    0;

  const commission = useMemo(
    () => calculateTieredPartnerCommission(targetAmount, productLabel ?? model.basic.financingRequest?.product ?? "CREDIT"),
    [targetAmount, productLabel, model.basic.financingRequest?.product],
  );

  if (!routing) return null;
  const laneMeta = LANE_META[routing.lane];

  return (
    <section className="cv2-panel" aria-label="Внутренний брокерский контур">
      <header className="cv2-panel-head">
        <div>
          <span className="cv2-eyebrow">ВНУТРЕННИЙ БРОКЕРСКИЙ КОНТУР (ТОЛЬКО ДЛЯ АДМИНА / БРОКЕРА)</span>
          <h2>Маршрутизация сделки и ступенчатая комиссия</h2>
        </div>
        <span className={`cv2-tag cv2-tag-${laneMeta.tone}`}>{laneMeta.label}</span>
      </header>
      <p className="cv2-muted">{routing.summaryRu}</p>
      <ul>
        {routing.reasons.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
      <div className="cv2-home-guide-metrics">
        <div className="cv2-home-guide-metric">
          <span>Сумма расчёта комиссии</span>
          <strong className="cv2-num">{fmtRub(commission.dealAmountRub)}</strong>
          <small>Эффективная ставка: {commission.effectiveRatePct}%</small>
        </div>
        <div className="cv2-home-guide-metric">
          <span>Общая брокерская комиссия</span>
          <strong className="cv2-num">{fmtRub(commission.totalCommissionRub)}</strong>
          <small>
            Партнёру ({commission.partnerSharePct}%): {fmtRub(commission.partnerPayoutRub)} · Платформе:{" "}
            {fmtRub(commission.platformMarginRub)}
          </small>
        </div>
      </div>
      <div className="cv2-guide-actions">
        <a
          className="cv2-btn cv2-btn-primary"
          href={`/api/dossier-pack?analysisId=${encodeURIComponent(model.analysisId)}`}
          download
        >
          Собрать пакет для банка (ZIP)
        </a>
      </div>
    </section>
  );
}
