"use client";

import Link from "next/link";
import type { InvestorTeaserModelV1 } from "../../../lib/workspace/investor-teaser";
import "./teaser.css";

function fmtRub(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat("ru-RU").format(Math.round(value))} ₽`;
}

function fmtSignedRub(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0 ₽";
  return `${rounded > 0 ? "+" : "−"}${new Intl.NumberFormat("ru-RU").format(Math.abs(rounded))} ₽`;
}

function fmtMult(value: number): string {
  return `${value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;
}

export function InvestorTeaserReport({ teaser }: { teaser: InvestorTeaserModelV1 }) {
  const { profile, valuation, risksAndUpside } = teaser;

  return (
    <main className="it-root">
      <div className="it-toolbar">
        <div>
          <strong>Инвестиционный тизер · {profile.companyName}</strong>
          <div style={{ fontSize: 12, color: "#525252" }}>
            ИНН {profile.inn} · срез на {teaser.asOfDate}
          </div>
        </div>
        <div className="it-toolbar-actions">
          <button type="button" className="it-btn it-btn-primary" onClick={() => window.print()}>
            Печать / Сохранить PDF
          </button>
          <a
            className="it-btn"
            href={`/api/dossier-pack?analysisId=${encodeURIComponent(teaser.analysisId)}&includeValuation=1`}
            download
          >
            Инвест-пакет (ZIP)
          </a>
          <Link className="it-btn" href={`/dashboard?analysisId=${encodeURIComponent(teaser.analysisId)}&view=valuation`}>
            Вернуться в кабинет
          </Link>
        </div>
      </div>

      {/* Block 1: Investment Profile & Headline Valuation */}
      <section className="it-block" aria-label="Инвестиционный профиль">
        <span className="it-eyebrow">PRESCORE · ИНВЕСТИЦИОННЫЙ ТИЗЕР (АНАЛИТИЧЕСКИЙ ОРИЕНТИР)</span>
        <h1 className="it-title">{profile.companyName}</h1>
        <p className="it-subtitle">
          ИНН {profile.inn}
          {profile.region ? ` · ${profile.region}` : ""}
          {profile.statusRu ? ` · ${profile.statusRu}` : ""} · {profile.sectorLabelRu}
          {profile.okvedCode ? ` (ОКВЭД ${profile.okvedCode})` : ""}
        </p>

        <div className="it-kpi-grid">
          <div className="it-kpi">
            <span>Ориентир стоимости (Equity, база)</span>
            <strong>{fmtRub(valuation.headlineRange.baseRub)}</strong>
            <small>
              {valuation.headlineRange.minRub !== null && valuation.headlineRange.maxRub !== null
                ? `${fmtRub(valuation.headlineRange.minRub)} — ${fmtRub(valuation.headlineRange.maxRub)}`
                : profile.statusLabelRu}
            </small>
          </div>
          <div className="it-kpi">
            <span>Стоимость до долга (EV)</span>
            <strong>{fmtRub(valuation.enterpriseValue.baseRub)}</strong>
            <small>Мультипликатор {fmtMult(valuation.adjustedMultipleBase)}</small>
          </div>
          <div className="it-kpi">
            <span>Чистый долг</span>
            <strong>{fmtRub(valuation.netDebtRub)}</strong>
            <small>{valuation.debtExceedsEv ? "Долг выше расчётной EV" : valuation.netDebtSourceRu}</small>
          </div>
          <div className="it-kpi">
            <span>Имущественный ориентир</span>
            <strong>{fmtRub(valuation.assetFloorRub)}</strong>
            <small>{valuation.assetFloorSourceRu}</small>
          </div>
        </div>

        <p style={{ margin: "8px 0", fontSize: 13 }}>
          <strong>Prescore Index:</strong>{" "}
          {profile.prescoreIndex !== null ? `${profile.prescoreIndex} / 1000` : "Не определён"} ·{" "}
          <strong>Уверенность расчёта:</strong> {profile.confidenceLabelRu}
        </p>

        {profile.strengthsRu.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <strong style={{ fontSize: 13 }}>Ключевые сильные стороны бизнеса:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 20, fontSize: 13 }}>
              {profile.strengthsRu.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Block 2: Financial Base, Multiple Bridge & Stake Table */}
      <section className="it-block it-page-break" aria-label="Финансовая база и мост мультипликатора">
        <span className="it-eyebrow">РАЗДЕЛ 2 · ФИНАНСОВАЯ БАЗА, МОСТ МУЛЬТИПЛИКАТОРА И ДОЛИ</span>
        <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>Как сформирована оценка бизнеса</h2>
        <p style={{ margin: "0 0 10px", fontSize: 13, color: "#525252" }}>
          Метод расчёта: {valuation.basisLabelRu}. Годовая выручка: <strong>{fmtRub(valuation.annualRevenueRub)}</strong> ·
          База прибыли / EBITDA: <strong>{fmtRub(valuation.earningsBaseRub)}</strong>
          {valuation.ebitdaMarginPct !== null ? ` (маржа ${valuation.ebitdaMarginPct}%)` : ""}
          {valuation.cccDays !== null ? ` · Финансовый цикл (CCC): ${valuation.cccDays} дн.` : ""}.
        </p>

        <table className="it-table">
          <thead>
            <tr>
              <th>Фактор корректировки Atlas</th>
              <th>Поправка</th>
              <th>Влияние на цену, ₽</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Базовый отраслевой мультипликатор ({profile.sectorLabelRu})</td>
              <td className="it-num">{fmtMult(valuation.baseMultipleBase)}</td>
              <td className="it-num">
                {valuation.earningsBaseRub !== null ? fmtRub(valuation.earningsBaseRub * valuation.baseMultipleBase) : "—"}
              </td>
            </tr>
            {valuation.adjustments.map((adj) => (
              <tr key={adj.key}>
                <td>{adj.labelRu}</td>
                <td className="it-num">{adj.deltaPct > 0 ? `+${adj.deltaPct}%` : `${adj.deltaPct}%`}</td>
                <td className="it-num">{fmtSignedRub(adj.impactRub)}</td>
              </tr>
            ))}
            <tr>
              <td>
                <strong>Итоговый скорректированный мультипликатор</strong>
              </td>
              <td className="it-num">
                <strong>{fmtMult(valuation.adjustedMultipleBase)}</strong>
              </td>
              <td className="it-num">
                <strong>{fmtRub(valuation.enterpriseValue.baseRub)}</strong>
              </td>
            </tr>
          </tbody>
        </table>

        <h3 style={{ margin: "18px 0 8px", fontSize: 15 }}>Ориентировочная стоимость долей в капитале</h3>
        <table className="it-table">
          <thead>
            <tr>
              <th>Доля</th>
              <th>Консервативно (Мин)</th>
              <th>Базовый ориентир</th>
              <th>Оптимистично (Макс)</th>
            </tr>
          </thead>
          <tbody>
            {valuation.stakeTable.map((row) => (
              <tr key={row.stakePct}>
                <td className="it-num">
                  <strong>{row.stakePct}%</strong>
                </td>
                <td className="it-num">{fmtRub(row.minRub)}</td>
                <td className="it-num">
                  <strong>{fmtRub(row.baseRub)}</strong>
                </td>
                <td className="it-num">{fmtRub(row.maxRub)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Block 3: Risks, Capitalization Upside & 135-FZ Disclaimer */}
      <section className="it-block it-page-break" aria-label="Риски, потенциал роста и дисклеймер">
        <span className="it-eyebrow">РАЗДЕЛ 3 · РИСКИ, ПОТЕНЦИАЛ КАПИТАЛИЗАЦИИ И ДИСКЛЕЙМЕР</span>
        <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>Потенциал роста стоимости бизнеса (What-If)</h2>
        {risksAndUpside.upsideScenarios.length > 0 ? (
          <>
            <table className="it-table">
              <thead>
                <tr>
                  <th>Рычаг роста капитализации</th>
                  <th>Потенциальный прирост, ₽</th>
                  <th>Пояснение</th>
                </tr>
              </thead>
              <tbody>
                {risksAndUpside.upsideScenarios.map((u, idx) => (
                  <tr key={idx}>
                    <td>{u.titleRu}</td>
                    <td className="it-num">
                      <strong>{fmtSignedRub(u.impactRub)}</strong>
                    </td>
                    <td>{u.detailRu}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {risksAndUpside.combinedUpsideEquityRub !== null && risksAndUpside.combinedUpsideDeltaRub !== null && (
              <p style={{ fontSize: 13, margin: "8px 0 16px" }}>
                <strong>Совокупный потенциал стоимости при реализации рычагов:</strong>{" "}
                {fmtRub(risksAndUpside.combinedUpsideEquityRub)} ({fmtSignedRub(risksAndUpside.combinedUpsideDeltaRub)} к
                текущему базовому ориентиру).
              </p>
            )}
          </>
        ) : (
          <p style={{ fontSize: 13, color: "#525252" }}>
            Для расчёта сценариев роста капитализации требуется подтверждённая финансовая база (БФО или выписки от 3
            полных месяцев).
          </p>
        )}

        <h3 style={{ margin: "16px 0 8px", fontSize: 15 }}>Ключевые риски и ограничения</h3>
        {risksAndUpside.activeRisks.length > 0 ? (
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
            {risksAndUpside.activeRisks.map((r, idx) => (
              <li key={idx} style={{ marginBottom: 4 }}>
                <strong>[{r.statusRu}] {r.titleRu}:</strong> {r.textRu}
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ fontSize: 13, color: "#525252" }}>Критических стоп-факторов и значимых рисков не выявлено.</p>
        )}

        <div className="it-disclaimer">
          <strong>Юридический дисклеймер (ФЗ № 135-ФЗ):</strong> {risksAndUpside.disclaimerRu}
        </div>
      </section>
    </main>
  );
}
