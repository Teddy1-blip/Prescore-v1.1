"use client";

import { useMemo, useState } from "react";
import type { WorkspaceModelV1 } from "../../../lib/workspace/model";
import { simulateValuationWhatIf } from "../../../lib/credit-engine/production/valuation";
import { publicText } from "../../../lib/credit-engine/client-report/copy";
import { FullAccessNotice } from "./presentation";

function fmtRub(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat("ru-RU").format(Math.round(value))} ₽`;
}

function fmtSignedRub(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  if (rounded === 0) return "0 ₽";
  return `${rounded > 0 ? "+" : "−"}${new Intl.NumberFormat("ru-RU").format(Math.abs(rounded))} ₽`;
}

function fmtMult(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

export function BusinessValuationPanel({
  model,
  choose,
  retry,
}: {
  model: WorkspaceModelV1;
  choose: (view: string, section?: string) => void;
  retry?: () => void;
}) {
  const valuation = model.full?.report.businessValuation;

  const [stakePct, setStakePct] = useState<number>(25);
  const [revenueChangePct, setRevenueChangePct] = useState<number>(0);
  const [ebitdaMarginDeltaPp, setEbitdaMarginDeltaPp] = useState<number>(0);
  const [dsoReductionDays, setDsoReductionDays] = useState<number>(0);
  const [reduceTopClientRisk, setReduceTopClientRisk] = useState<boolean>(false);
  const [fixComplianceRisk, setFixComplianceRisk] = useState<boolean>(false);

  const sim = useMemo(() => {
    if (!valuation) return null;
    return simulateValuationWhatIf(valuation.whatIfBaseline, {
      revenueChangePct,
      ebitdaMarginDeltaPp,
      dsoReductionDays,
      reduceTopClientRisk,
      fixComplianceRisk,
      stakePct,
    });
  }, [
    valuation,
    revenueChangePct,
    ebitdaMarginDeltaPp,
    dsoReductionDays,
    reduceTopClientRisk,
    fixComplianceRisk,
    stakePct,
  ]);

  // FREE tier isolation: never leak valuation figures; show clean FULL access notice
  if (!model.full || !valuation) {
    if (model.entitlement === "FREE") {
      return (
        <section className="cv2-panel" aria-label="Аналитическая оценка бизнеса">
          <header className="cv2-panel-head">
            <div>
              <span className="cv2-eyebrow">ДОСТУПНО В FULL-ПРОФИЛЕ</span>
              <h2>Аналитическая оценка стоимости бизнеса</h2>
            </div>
          </header>
          <p className="cv2-muted">
            В полном тарифе Atlas рассчитывает ориентир стоимости компании по отраслевым мультипликаторам ОКВЭД (EV и
            Equity Value), имущественный пол по строке 3600, мост дисконтов и премий в рублях, калькулятор долей для
            инвестора и интерактивный симулятор капитализации What-If.
          </p>
          <FullAccessNotice model={model} retry={retry} />
        </section>
      );
    }
    return (
      <section className="cv2-panel" aria-label="Аналитическая оценка бизнеса">
        <h2>Оценка бизнеса временно недоступна</h2>
        <p className="cv2-muted">
          Загрузите бухгалтерскую отчётность (БФО) или банковские выписки за 3 и более полных месяцев, чтобы Atlas
          рассчитал ориентир стоимости компании.
        </p>
        <div className="cv2-guide-actions">
          <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => choose("documents")}>
            Загрузить документы
          </button>
        </div>
      </section>
    );
  }

  const headline = valuation.headlineValuationRange;
  const stakeRatio = stakePct / 100;
  const currentStakeMin = headline.minRub !== null ? Math.round(headline.minRub * stakeRatio) : null;
  const currentStakeBase = headline.baseRub !== null ? Math.round(headline.baseRub * stakeRatio) : null;
  const currentStakeMax = headline.maxRub !== null ? Math.round(headline.maxRub * stakeRatio) : null;

  const hasTopClientDiscount = valuation.whatIfBaseline.topClientDiscountPct < 0;
  const hasComplianceDiscount = valuation.whatIfBaseline.complianceDiscountPct < 0;
  const hasDsoDay = (valuation.whatIfBaseline.dsoDayRub ?? 0) > 0;

  return (
    <div className="cv2-valuation-root" style={{ display: "grid", gap: 16 }}>
      {/* Floor 1: 4 Clean KPIs + Sector / Confidence Badges */}
      <section className="cv2-panel" aria-label="Сводка стоимости бизнеса">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">АНАЛИТИЧЕСКИЙ ИНВЕСТИЦИОННЫЙ ОРИЕНТИР</span>
            <h2>{publicText(valuation.statusLabelRu)}</h2>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="cv2-tag cv2-tag-neutral">
              {publicText(valuation.sector.sectorLabelRu)}
              {valuation.sector.okvedCode ? ` · ОКВЭД ${valuation.sector.okvedCode}` : ""}
            </span>
            <span
              className={`cv2-tag ${
                valuation.confidence === "HIGH"
                  ? "cv2-tag-positive"
                  : valuation.confidence === "MEDIUM"
                    ? "cv2-tag-neutral"
                    : "cv2-tag-warning"
              }`}
            >
              {publicText(valuation.confidenceLabelRu)}
            </span>
            {valuation.status !== "INSUFFICIENT_DATA" && (
              <>
                <a
                  className="cv2-btn cv2-btn-primary"
                  href={`/dashboard/investor-teaser?analysisId=${encodeURIComponent(model.analysisId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Инвест-тизер (PDF)
                </a>
                <a
                  className="cv2-btn"
                  href={`/api/dossier-pack?analysisId=${encodeURIComponent(model.analysisId)}&includeValuation=1`}
                  download
                >
                  Инвест-пакет (ZIP)
                </a>
              </>
            )}
          </div>
        </header>

        <div className="cv2-kpi-grid">
          <article className="cv2-kpi-card">
            <span className="cv2-kpi-label">Стоимость бизнеса (Equity, база)</span>
            <strong className="cv2-kpi-value cv2-num">{fmtRub(headline.baseRub)}</strong>
            <span className="cv2-kpi-sub">
              {headline.minRub !== null && headline.maxRub !== null
                ? `Диапазон: ${fmtRub(headline.minRub)} — ${fmtRub(headline.maxRub)}`
                : "Загрузите БФО для расчёта диапазона"}
            </span>
          </article>

          <article className="cv2-kpi-card">
            <span className="cv2-kpi-label">Стоимость до долга (EV)</span>
            <strong className="cv2-kpi-value cv2-num">{fmtRub(valuation.enterpriseValue.baseRub)}</strong>
            <span className="cv2-kpi-sub">
              Мультипликатор: {fmtMult(valuation.adjustedMultiple.base)} (отрасль {fmtMult(valuation.baseMultiple.base)})
            </span>
          </article>

          <article className="cv2-kpi-card">
            <span className="cv2-kpi-label">Чистый долг</span>
            <strong className="cv2-kpi-value cv2-num">{fmtRub(valuation.netDebtRub)}</strong>
            <span className="cv2-kpi-sub">
              {valuation.debtExceedsEv
                ? "Долг превышает расчётную стоимость бизнеса (EV)"
                : publicText(valuation.netDebtSourceRu)}
            </span>
          </article>

          <article className="cv2-kpi-card">
            <span className="cv2-kpi-label">Имущественный ориентир</span>
            <strong className="cv2-kpi-value cv2-num">{fmtRub(valuation.assetFloor.valueRub)}</strong>
            <span className="cv2-kpi-sub">
              {valuation.assetFloorExceedsEquity
                ? "Выше доходной оценки — служит имущественным полом"
                : publicText(valuation.assetFloor.sourceLabelRu)}
            </span>
          </article>
        </div>

        {valuation.assetFloor.collateralNoteRu && (
          <p className="cv2-muted" style={{ marginTop: 10 }}>
            {publicText(valuation.assetFloor.collateralNoteRu)}
          </p>
        )}
      </section>

      {/* Floor 2A: Multiple Adjustments Bridge */}
      <section className="cv2-panel" aria-label="Мост мультипликатора">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ЧТО ВЛИЯЕТ НА ЦЕНУ КОМПАНИИ</span>
            <h2>Мост мультипликатора по риск-профилю Atlas</h2>
          </div>
          <span className="cv2-tag cv2-tag-neutral">
            {fmtMult(valuation.baseMultiple.base)} → {fmtMult(valuation.adjustedMultiple.base)} (
            {valuation.totalAdjustmentPct > 0 ? `+${valuation.totalAdjustmentPct}%` : `${valuation.totalAdjustmentPct}%`})
          </span>
        </header>

        {valuation.adjustments.length > 0 ? (
          <div className="pc-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Фактор Atlas</th>
                  <th>Поправка</th>
                  <th>Влияние на цену, ₽</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>Базовый отраслевой мультипликатор ({publicText(valuation.sector.sectorLabelRu)})</th>
                  <td className="cv2-num">{fmtMult(valuation.baseMultiple.base)}</td>
                  <td className="cv2-num">
                    {valuation.earningsBaseRub !== null
                      ? fmtRub(valuation.earningsBaseRub * valuation.baseMultiple.base)
                      : "—"}
                  </td>
                </tr>
                {valuation.adjustments.map((adj) => (
                  <tr key={adj.key}>
                    <td>{publicText(adj.labelRu)}</td>
                    <td className="cv2-num">
                      <span className={`cv2-tag ${adj.direction === "PREMIUM" ? "cv2-tag-positive" : "cv2-tag-warning"}`}>
                        {adj.deltaPct > 0 ? `+${adj.deltaPct}%` : `${adj.deltaPct}%`}
                      </span>
                    </td>
                    <td className="cv2-num">{fmtSignedRub(adj.impactRub)}</td>
                  </tr>
                ))}
                <tr>
                  <th>Итоговый скорректированный мультипликатор</th>
                  <td className="cv2-num">
                    <strong>{fmtMult(valuation.adjustedMultiple.base)}</strong>
                  </td>
                  <td className="cv2-num">
                    <strong>{fmtRub(valuation.enterpriseValue.baseRub)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="cv2-muted">
            Значимых риск-дисконтов по текущему профилю не выявлено — применён базовый отраслевой мультипликатор{" "}
            {fmtMult(valuation.baseMultiple.base)}.
          </p>
        )}
      </section>

      {/* Floor 2B: Investor Stake Calculator */}
      <section className="cv2-panel" aria-label="Калькулятор доли для инвестора">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ДОЛЕВОЙ ОРИЕНТИР</span>
            <h2>Калькулятор стоимости доли для инвестора</h2>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[10, 25, 50, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                className={`cv2-btn ${stakePct === pct ? "cv2-btn-primary" : ""}`}
                onClick={() => setStakePct(pct)}
              >
                {pct}%
              </button>
            ))}
          </div>
        </header>

        <div style={{ display: "grid", gap: 12 }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span>
              Выбранная доля в капитале: <strong>{stakePct}%</strong>
            </span>
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={stakePct}
              onChange={(e) => setStakePct(Number(e.target.value))}
            />
          </label>

          <div className="cv2-home-guide-metrics">
            <div className="cv2-home-guide-metric">
              <span>Ориентир доли {stakePct}% (база)</span>
              <strong className="cv2-num">{fmtRub(currentStakeBase)}</strong>
              <small>
                Диапазон: {fmtRub(currentStakeMin)} — {fmtRub(currentStakeMax)}
              </small>
            </div>
            <div className="cv2-home-guide-metric">
              <span>Таблица долей (базовый ориентир)</span>
              <small style={{ display: "grid", gap: 2 }}>
                {valuation.stakeTable.map((row) => (
                  <span key={row.stakePct}>
                    {row.stakePct}%: <strong>{fmtRub(row.baseRub)}</strong>
                  </span>
                ))}
              </small>
            </div>
          </div>
        </div>
      </section>

      {/* Floor 2C: Interactive Capitalization What-If Simulator */}
      <section className="cv2-panel" aria-label="Симулятор капитализации What-If">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ИНТЕРАКТИВНЫЙ СЦЕНАРИЙ</span>
            <h2>Симулятор капитализации (What-If)</h2>
          </div>
          <button
            type="button"
            className="cv2-btn"
            onClick={() => {
              setRevenueChangePct(0);
              setEbitdaMarginDeltaPp(0);
              setDsoReductionDays(0);
              setReduceTopClientRisk(false);
              setFixComplianceRisk(false);
            }}
          >
            Сбросить сценарий
          </button>
        </header>

        {sim?.available ? (
          <div style={{ display: "grid", gap: 16 }}>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <label style={{ display: "grid", gap: 4 }}>
                <span>
                  Изменение выручки: <strong>{revenueChangePct > 0 ? `+${revenueChangePct}%` : `${revenueChangePct}%`}</strong>
                </span>
                <input
                  type="range"
                  min={-20}
                  max={40}
                  step={5}
                  value={revenueChangePct}
                  onChange={(e) => setRevenueChangePct(Number(e.target.value))}
                />
              </label>

              <label style={{ display: "grid", gap: 4 }}>
                <span>
                  Маржа EBITDA:{" "}
                  <strong>
                    {ebitdaMarginDeltaPp > 0 ? `+${ebitdaMarginDeltaPp}` : ebitdaMarginDeltaPp} п.п.
                  </strong>
                </span>
                <input
                  type="range"
                  min={-5}
                  max={10}
                  step={1}
                  value={ebitdaMarginDeltaPp}
                  onChange={(e) => setEbitdaMarginDeltaPp(Number(e.target.value))}
                />
              </label>

              <label style={{ display: "grid", gap: 4 }}>
                <span>
                  Сокращение дебиторки (DSO): <strong>−{dsoReductionDays} дн.</strong>
                  {!hasDsoDay ? " (нужна БФО)" : ""}
                </span>
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  disabled={!hasDsoDay}
                  value={dsoReductionDays}
                  onChange={(e) => setDsoReductionDays(Number(e.target.value))}
                />
              </label>
            </div>

            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={reduceTopClientRisk}
                  disabled={!hasTopClientDiscount}
                  onChange={(e) => setReduceTopClientRisk(e.target.checked)}
                />
                <span>
                  Снизить зависимость от топ-1 клиента до &lt; 30%
                  {hasTopClientDiscount ? ` (снимет дисконт ${valuation.whatIfBaseline.topClientDiscountPct}%)` : " (дисконт не активен)"}
                </span>
              </label>

              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={fixComplianceRisk}
                  disabled={!hasComplianceDiscount}
                  onChange={(e) => setFixComplianceRisk(e.target.checked)}
                />
                <span>
                  Устранить налоговые / комплаенс-замечания
                  {hasComplianceDiscount ? ` (снимет дисконт ${valuation.whatIfBaseline.complianceDiscountPct}%)` : " (дисконт не активен)"}
                </span>
              </label>
            </div>

            <div className="cv2-home-guide-metrics">
              <div className="cv2-home-guide-metric">
                <span>Сценарная стоимость бизнеса</span>
                <strong className="cv2-num">{fmtRub(sim.simulatedEquityBaseRub)}</strong>
                <small>
                  Прирост: {fmtSignedRub(sim.deltaEquityRub)}
                  {sim.deltaEquityPct !== null
                    ? ` (${sim.deltaEquityPct > 0 ? `+${sim.deltaEquityPct}%` : `${sim.deltaEquityPct}%`})`
                    : ""}{" "}
                  · Мультипликатор: {fmtMult(sim.simulatedMultiple)}
                </small>
              </div>
              <div className="cv2-home-guide-metric">
                <span>Стоимость доли {sim.stakePct}% по сценарию</span>
                <strong className="cv2-num">{fmtRub(sim.simulatedStakeRub)}</strong>
                <small>
                  Сейчас: {fmtRub(sim.currentStakeRub)} · Изменение: {fmtSignedRub(sim.stakeDeltaRub)}
                </small>
              </div>
            </div>

            {sim.drivers.length > 0 && (
              <div>
                <strong>Главные драйверы изменения стоимости:</strong>
                <ul>
                  {sim.drivers.map((d, idx) => (
                    <li key={idx}>
                      {publicText(d.labelRu)}: <strong className="cv2-num">{fmtSignedRub(d.impactRub)}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="cv2-muted">
            Для интерактивного моделирования капитализации загрузите БФО или банковские выписки за 3 и более полных
            месяцев.
          </p>
        )}
      </section>

      {/* Floor 3: Evidence Base & Legal Disclaimer (collapsed details) */}
      <section className="cv2-panel" aria-label="Доказательная база и юридический дисклеймер">
        <details>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>
            Доказательная база расчёта и юридический дисклеймер (ФЗ № 135-ФЗ)
          </summary>
          <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
            <p className="cv2-muted">
              <strong>Метод расчёта:</strong> {publicText(valuation.basisLabelRu)}
            </p>
            {valuation.annualRevenueRub !== null && (
              <p className="cv2-muted">
                <strong>Годовая выручка (база):</strong> {fmtRub(valuation.annualRevenueRub)}
                {valuation.ebitdaMarginPct !== null ? ` · Рентабельность EBITDA: ${valuation.ebitdaMarginPct}%` : ""}
              </p>
            )}
            <ul>
              {valuation.evidenceNotesRu.map((note, idx) => (
                <li key={idx}>{publicText(note)}</li>
              ))}
            </ul>
            <p className="cv2-muted" style={{ borderTop: "1px solid var(--border-subtle, #E0E0E0)", paddingTop: 10 }}>
              <strong>Дисклеймер:</strong> {valuation.disclaimerRu}
            </p>
          </div>
        </details>
      </section>
    </div>
  );
}
