"use client";

import { useMemo, useState } from "react";
import type { WorkspaceModelV1 } from "../../../lib/workspace/model";
import type {
  FinancingGuideAvailability,
  FinancingGuideV1,
  FinancingWhatIfStatus,
} from "../../../lib/credit-engine/contracts/financing-guide";
import { simulateFinancingWhatIf } from "../../../lib/credit-engine/production/what-if";

function fmtRub(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${new Intl.NumberFormat("ru-RU").format(Math.round(v))} ₽`;
}

function fmtSignedRub(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const rounded = Math.round(v);
  if (rounded < 0) return `−${new Intl.NumberFormat("ru-RU").format(Math.abs(rounded))} ₽ (экономия)`;
  return `${new Intl.NumberFormat("ru-RU").format(rounded)} ₽`;
}

function fmtNum(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: digits }).format(v);
}

const AVAIL_LABEL: Record<FinancingGuideAvailability, { text: string; tone: string }> = {
  AVAILABLE: { text: "Доступен", tone: "positive" },
  CONDITIONAL: { text: "С условиями", tone: "warning" },
  UNAVAILABLE: { text: "Ограничен", tone: "critical" },
  INSUFFICIENT_DATA: { text: "Мало данных", tone: "neutral" },
};

const WHATIF_STATUS_LABEL: Record<FinancingWhatIfStatus, { text: string; tone: string }> = {
  COMFORTABLE: { text: "Комфортная нагрузка", tone: "positive" },
  WATCH: { text: "Пограничная зона", tone: "warning" },
  OVERLOAD: { text: "Риск перегрузки", tone: "critical" },
  INSUFFICIENT_DATA: { text: "Недостаточно данных", tone: "neutral" },
};

function WhatIfSimulator({ guide }: { guide: FinancingGuideV1 }) {
  const base = guide.whatIfBaseline;
  const maxAmount = Math.max(50_000_000, Math.ceil((base.defaultTargetAmountRub * 3) / 1_000_000) * 1_000_000);
  const stepAmount = maxAmount >= 500_000_000 ? 5_000_000 : maxAmount >= 100_000_000 ? 1_000_000 : 250_000;
  const maxDsoSlider =
    base.currentDsoDays !== null && base.currentDsoDays > 0
      ? Math.min(30, Math.floor(base.currentDsoDays))
      : 30;

  const [requestedAmountRub, setRequestedAmountRub] = useState<number>(base.defaultTargetAmountRub);
  const [annualRatePct, setAnnualRatePct] = useState<number>(base.defaultAnnualRatePct);
  const [termMonths, setTermMonths] = useState<number>(base.defaultTermMonths);
  const [dsoReductionDays, setDsoReductionDays] = useState<number>(0);
  const [revenueStressPct, setRevenueStressPct] = useState<number>(0);

  const sim = useMemo(
    () =>
      simulateFinancingWhatIf(base, {
        requestedAmountRub,
        annualRatePct,
        termMonths,
        dsoReductionDays,
        revenueStressPct,
      }),
    [base, requestedAmountRub, annualRatePct, termMonths, dsoReductionDays, revenueStressPct],
  );

  const statusMeta = WHATIF_STATUS_LABEL[sim.status];

  return (
    <section className="cv2-panel cv2-guide-whatif" aria-label="Симулятор What-If">
      <header className="cv2-panel-head">
        <div>
          <span className="cv2-eyebrow">СЦЕНАРНЫЙ СИМУЛЯТОР WHAT-IF</span>
          <h2>Проверьте нагрузку до обращения в банк</h2>
          <p className="cv2-muted">
            Пересчёт выполняется мгновенно по подтверждённому профилю без сохранения и без запросов в банк.
          </p>
        </div>
        <span className={`cv2-tag cv2-tag-${statusMeta.tone}`}>{statusMeta.text}</span>
      </header>

      <div className="cv2-whatif-grid">
        <div className="cv2-whatif-controls">
          <label className="cv2-slider-field">
            <div className="cv2-slider-head">
              <span>Сумма нового финансирования</span>
              <strong className="cv2-num">{fmtRub(requestedAmountRub)}</strong>
            </div>
            <input
              type="range"
              min={0}
              max={maxAmount}
              step={stepAmount}
              value={Math.min(requestedAmountRub, maxAmount)}
              onChange={(e) => setRequestedAmountRub(Number(e.target.value))}
            />
            <input
              type="number"
              min={0}
              step={100_000}
              value={requestedAmountRub}
              onChange={(e) => setRequestedAmountRub(Math.max(0, Number(e.target.value) || 0))}
              aria-label="Сумма нового финансирования в рублях"
              className="cv2-whatif-num-input"
            />
          </label>

          <label className="cv2-slider-field">
            <div className="cv2-slider-head">
              <span>Годовая ставка</span>
              <strong className="cv2-num">{fmtNum(annualRatePct, 1)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={40}
              step={0.5}
              value={Math.min(40, annualRatePct)}
              onChange={(e) => setAnnualRatePct(Number(e.target.value))}
            />
          </label>

          <label className="cv2-slider-field">
            <div className="cv2-slider-head">
              <span>Срок финансирования</span>
              <strong className="cv2-num">{termMonths} мес.</strong>
            </div>
            <input
              type="range"
              min={3}
              max={84}
              step={1}
              value={Math.min(84, termMonths)}
              onChange={(e) => setTermMonths(Number(e.target.value))}
            />
          </label>

          <label className="cv2-slider-field">
            <div className="cv2-slider-head">
              <span>Сокращение отсрочки покупателям (DSO)</span>
              <strong className="cv2-num">
                {dsoReductionDays} дн.
                {base.dsoDayRub ? ` (${fmtRub(sim.releasedFromDsoRub)})` : ""}
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={maxDsoSlider}
              step={1}
              disabled={!base.dsoDayRub}
              value={Math.min(dsoReductionDays, maxDsoSlider)}
              onChange={(e) => setDsoReductionDays(Number(e.target.value))}
            />
            {!base.dsoDayRub && (
              <small className="cv2-muted">Загрузите БФО (Ф1/Ф2), чтобы моделировать высвобождение из дебиторки.</small>
            )}
          </label>

          <label className="cv2-slider-field">
            <div className="cv2-slider-head">
              <span>Стресс выручки / поступлений</span>
              <strong className="cv2-num">{revenueStressPct}%</strong>
            </div>
            <input
              type="range"
              min={-30}
              max={0}
              step={5}
              value={revenueStressPct}
              onChange={(e) => setRevenueStressPct(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="cv2-whatif-results">
          <div className="cv2-whatif-kpis">
            <article className="cv2-whatif-tile">
              <span>Высвободится из дебиторки</span>
              <strong className="cv2-num">{fmtRub(sim.releasedFromDsoRub)}</strong>
            </article>
            <article className="cv2-whatif-tile">
              <span>Реальная потребность во внешнем долге</span>
              <strong className="cv2-num">{fmtRub(sim.netExternalNeedRub)}</strong>
            </article>
            <article className="cv2-whatif-tile">
              <span>Ежемесячный платёж</span>
              <strong className="cv2-num">{fmtRub(sim.monthlyPaymentRub)}</strong>
            </article>
            <article className="cv2-whatif-tile">
              <span>Переплата за весь срок</span>
              <strong className="cv2-num">{fmtRub(sim.totalInterestRub)}</strong>
              {sim.interestSavedByDsoRub > 0 && (
                <small className="cv2-positive-note">Экономия за счёт DSO: {fmtRub(sim.interestSavedByDsoRub)}</small>
              )}
            </article>
            <article className="cv2-whatif-tile">
              <span>Покрытие долга (про-форма DSCR)</span>
              <strong className="cv2-num">{sim.proFormaDscr !== null ? `${fmtNum(sim.proFormaDscr, 2)}×` : "—"}</strong>
            </article>
            <article className="cv2-whatif-tile">
              <span>Свободный поток после долга</span>
              <strong className="cv2-num">{fmtRub(sim.freeCashAfterDebtRub)}</strong>
              {sim.proFormaIcr !== null && (
                <small className="cv2-muted">Покрытие процентов (ICR): {fmtNum(sim.proFormaIcr, 2)}×</small>
              )}
            </article>
          </div>
          <p className="cv2-whatif-explanation">{sim.explanationRu}</p>
        </div>
      </div>
    </section>
  );
}

export function FinancingGuidePanel({
  model,
  choose,
}: {
  model: WorkspaceModelV1;
  choose?: (view: string, section?: string) => void;
}) {
  const report = model.full?.report;
  const guide = report?.financingGuide;
  const teaser = report?.financingGuideTeaser;

  if (!guide) {
    return (
      <section className="cv2-panel cv2-guide-locked" aria-label="Внутреннее и внешнее финансирование">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ПУТЕВОДИТЕЛЬ ПО ФИНАНСИРОВАНИЮ</span>
            <h2>Внутренние резервы vs Внешнее финансирование</h2>
          </div>
          <span className="cv2-tag cv2-tag-warning">{model.entitlement === "FREE" ? "Тариф FULL" : "Нет данных"}</span>
        </header>
        <p className="cv2-muted">
          {teaser?.summaryRu ??
            "Полный расчёт внутренних резервов (CCC, невыбранные лимиты, экономия на рефинансировании, утечки ликвидности) и сравнение инструментов в рублях доступны после активации тарифа FULL и расчёта профиля Atlas."}
        </p>
        {choose && (
          <div className="cv2-guide-actions">
            <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => choose("billing")}>
              {teaser?.ctaLabelRu ?? "Открыть полный расчёт Atlas"}
            </button>
          </div>
        )}
      </section>
    );
  }

  const wc = guide.workingCapital;

  return (
    <div className="cv2-guide-stack" data-financing-guide="v1">
      <section className="cv2-panel" aria-label="Внутренние резервы финансирования">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">ЭТАЖ 2 · ВНУТРЕННЕЕ ФИНАНСИРОВАНИЕ</span>
            <h2>4 источника денег внутри бизнеса до нового кредита</h2>
            <p className="cv2-muted">{guide.targetAmountNoteRu}</p>
          </div>
          <div className="cv2-guide-summary-pills">
            <div className="cv2-guide-pill">
              <span>Внутренний резерв</span>
              <strong className="cv2-num">{fmtRub(guide.totalInternalReserveRub)}</strong>
            </div>
            <div className="cv2-guide-pill">
              <span>Внешняя ёмкость (без залога)</span>
              <strong className="cv2-num">{fmtRub(guide.externalUnsecuredLimitRub)}</strong>
            </div>
            {guide.externalSecuredLimitRub !== null && (
              <div className="cv2-guide-pill">
                <span>С учётом залога</span>
                <strong className="cv2-num">{fmtRub(guide.externalSecuredLimitRub)}</strong>
              </div>
            )}
          </div>
        </header>

        {wc.status !== "UNKNOWN" && (
          <div className="cv2-ccc-strip" aria-label="Финансовый цикл оборотного капитала">
            <div>
              <span>Дебиторка (DSO)</span>
              <strong className="cv2-num">{wc.dsoDays !== null ? `${fmtNum(wc.dsoDays)} дн.` : "—"}</strong>
              {wc.dsoDayRub !== null && <small className="cv2-num">1 день = {fmtRub(wc.dsoDayRub)}</small>}
            </div>
            <div>
              <span>Запасы (DIO)</span>
              <strong className="cv2-num">{wc.dioDays !== null ? `${fmtNum(wc.dioDays)} дн.` : "—"}</strong>
              {wc.dioDayRub !== null && <small className="cv2-num">1 день = {fmtRub(wc.dioDayRub)}</small>}
            </div>
            <div>
              <span>Кредиторка (DPO)</span>
              <strong className="cv2-num">{wc.dpoDays !== null ? `${fmtNum(wc.dpoDays)} дн.` : "—"}</strong>
              {wc.dpoDayRub !== null && <small className="cv2-num">1 день = {fmtRub(wc.dpoDayRub)}</small>}
            </div>
            <div>
              <span>Финансовый цикл (CCC)</span>
              <strong className="cv2-num">{wc.cccDays !== null ? `${fmtNum(wc.cccDays)} дн.` : "—"}</strong>
              {wc.netWorkingCapitalLockedRub !== null && (
                <small className="cv2-num">Заморожено: {fmtRub(wc.netWorkingCapitalLockedRub)}</small>
              )}
            </div>
          </div>
        )}

        <div className="cv2-reserves-grid">
          {guide.internalReserves.map((item) => (
            <article key={item.kind} className="cv2-reserve-card">
              <div className="cv2-reserve-head">
                <h3>{item.titleRu}</h3>
                <span
                  className={`cv2-tag cv2-tag-${
                    item.status === "KNOWN" ? "positive" : item.status === "PARTIAL" ? "warning" : "neutral"
                  }`}
                >
                  {item.status === "KNOWN" ? "Подтверждено" : item.status === "PARTIAL" ? "Частично" : "Нет данных"}
                </span>
              </div>
              <strong className="cv2-reserve-amount cv2-num">
                {item.kind === "EXPENSIVE_DEBT_REFINANCING"
                  ? item.annualSavingsRub !== null
                    ? `${fmtRub(item.annualSavingsRub)} / год`
                    : "—"
                  : fmtRub(item.amountRub)}
              </strong>
              <p>{item.summaryRu}</p>
              <details className="cv2-evidence-details">
                <summary>Расчёт и источники (этаж 3)</summary>
                <p>{item.formulaRu}</p>
                {item.assumptionsRu.length > 0 && (
                  <ul>
                    {item.assumptionsRu.map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                )}
                <small className="cv2-muted">Источники: {item.sourceLabelsRu.join(", ")}</small>
              </details>
            </article>
          ))}
        </div>
      </section>

      <section className="cv2-panel" aria-label="Сравнение инструментов финансирования">
        <header className="cv2-panel-head">
          <div>
            <span className="cv2-eyebrow">СРАВНЕНИЕ ПО ЦЕНЕ ДЕНЕГ</span>
            <h2>Внутреннее vs Внешнее финансирование</h2>
            <p className="cv2-muted">
              Отсортировано от самых дешёвых ресурсов к более дорогим. Цифры носят аналитический характер и не являются офертой банка.
            </p>
          </div>
        </header>
        <div className="pc-table-scroll">
          <table className="cv2-guide-table">
            <thead>
              <tr>
                <th>Инструмент</th>
                <th>Доступность</th>
                <th>Ориентир лимита</th>
                <th>Ставка / срок</th>
                <th>Платёж в мес.</th>
                <th>Стоимость в год</th>
                <th>DSCR</th>
                <th>Ключевое условие</th>
              </tr>
            </thead>
            <tbody>
              {guide.comparison.map((row) => {
                const av = AVAIL_LABEL[row.availability];
                return (
                  <tr key={row.id} className={row.category === "INTERNAL" ? "cv2-row-internal" : undefined}>
                    <td>
                      <div className="cv2-tool-cell">
                        <span className={`cv2-tag cv2-tag-${row.category === "INTERNAL" ? "positive" : "neutral"}`}>
                          {row.category === "INTERNAL" ? "Внутренний" : "Внешний"}
                        </span>
                        <strong>{row.titleRu}</strong>
                      </div>
                    </td>
                    <td>
                      <span className={`cv2-tag cv2-tag-${av.tone}`}>{av.text}</span>
                    </td>
                    <td className="cv2-num">
                      {fmtRub(row.estimatedLimitRub)}
                      {row.securedLimitRub !== null && (
                        <small className="cv2-table-sub">С залогом: {fmtRub(row.securedLimitRub)}</small>
                      )}
                    </td>
                    <td className="cv2-num">
                      {row.annualRatePct !== null ? `${fmtNum(row.annualRatePct, 1)}%` : "—"}
                      {row.termMonths ? ` / ${row.termMonths} мес.` : ""}
                    </td>
                    <td className="cv2-num">{fmtSignedRub(row.monthlyPaymentRub)}</td>
                    <td className="cv2-num">{fmtSignedRub(row.annualCostRub)}</td>
                    <td className="cv2-num">{row.proFormaDscr !== null ? `${fmtNum(row.proFormaDscr, 2)}×` : "—"}</td>
                    <td className="cv2-cond-cell">{row.keyConditionRu}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <WhatIfSimulator guide={guide} />
    </div>
  );
}
