import {decisionSnapshot} from './snapshot.ts';
import {buildExpertise} from '../expertise/model.ts';
import {analysisV3Presentation} from '../client-report/analysis-v3.ts';
import {publicFinancialAnalysis,publicReconciliation} from '../client-report/source-detail.ts';
import {humanizeWarningCode,publicText} from '../client-report/copy.ts';
import type {CanonicalCreditAnalysisV1} from './orchestrator.ts';
import type {ClientReportModelV1,PresentationFactorV1} from '../contracts/client-report.ts';
// Presentation-only redaction. Numeric results and claim IDs are unchanged.
// Internal policy constants embedded in legacy binding names are not client copy.
export function publicCanonicalModel(model: ClientReportModelV1, result?: CanonicalCreditAnalysisV1): ClientReportModelV1 {
  const copy = structuredClone(model);
  function visit(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    const item = value as Record<string, unknown>;
    if (item.bindingCode === 'PRUDENTIAL_20_PERCENT_CEILING') {
      item.bindingCode = 'PRUDENTIAL_MONTHLY_CEILING'; item.label = 'Осторожная граница обслуживания';
    } else if (item.bindingCode === 'MAXIMUM_25_PERCENT_CEILING') {
      item.bindingCode = 'MAXIMUM_MONTHLY_CEILING'; item.label = 'Верхняя граница обслуживания';
    }
    for (const child of Object.values(item)) visit(child);
  }
  visit(copy);
  if (result) { const projection = analysisV3Presentation(result, copy); if (projection) copy.analysisV3 = projection; }
  if(result&&copy.meta.entitlement==='FULL') {
    const risk=result.riskAssessment;
    copy.bankRuleCoverage=risk.evaluations.filter(e=>e.ruleCode.startsWith('RISK-CF-')&&e.status==='INSUFFICIENT_DATA').map(e=>({
      code:e.ruleCode,
      reasons:[...new Set([...e.reasonCodes,...e.requiredFactCodes.flatMap(code=>{
        const f=risk.facts.find(v=>v.semanticCode===code);
        if(!f)return [code+':MISSING'];
        const reasons=[...f.warnings];
        if(f.status!=='KNOWN')reasons.push(f.status);
        if(!['HIGH','MEDIUM'].includes(f.confidence))reasons.push('CONFIDENCE_'+f.confidence);
        if(code==='BANK_COVERAGE_ADEQUATE'&&f.value===false)reasons.push('INCOMPLETE_PERIOD');
        return reasons.map(reason=>code+':'+reason);
      })])]
    }));
  }
  delete copy.expertise;
  delete copy.financialAnalysis;
  delete copy.reconciliation;
  delete copy.financingGuide;
  delete copy.financingGuideTeaser;
  delete copy.businessValuation;
  delete copy.allActiveRisks;
  delete copy.debtCapacitySummary;
  delete copy.sourceNotesRu;
  if(result && copy.meta.entitlement === 'FULL') {copy.financialAnalysis=publicFinancialAnalysis(result);copy.reconciliation=publicReconciliation(result);}
  if (result && copy.meta.entitlement === 'FULL') copy.expertise = buildExpertise(result, copy);
  if (result && copy.meta.entitlement === 'FULL' && result.financingGuide) copy.financingGuide = structuredClone(result.financingGuide);
  if (result && copy.meta.entitlement === 'FULL' && result.businessValuation) copy.businessValuation = structuredClone(result.businessValuation);
  if (result && copy.meta.entitlement === 'FULL') {
    // Full parity list of all active GLOBAL_STOP and CREDIT_RISK factors without top-5 truncation.
    const existingByClaimId = new Map<string, PresentationFactorV1>();
    for (const f of [...copy.primaryFactors, ...copy.detailedSections.flatMap(s => s.factors), ...copy.dataQuality, ...copy.limitations]) {
      existingByClaimId.set(f.claimId, f);
    }
    const activeClaims = (result.explainability?.claims ?? []).filter(
      c => c.riskFindingIds.length > 0 && (c.status === 'GLOBAL_STOP' || c.status === 'CREDIT_RISK') && !c.claimCode.includes('SOURCE-MISSING'),
    );
    const seenRiskSig = new Set<string>();
    const allActiveRisks: PresentationFactorV1[] = [];
    for (const claim of activeClaims) {
      const matched = existingByClaimId.get(claim.claimId);
      const item: PresentationFactorV1 = matched
        ? { ...matched, title: publicText(matched.title), text: publicText(matched.text), why: publicText(matched.why) }
        : {
            id: 'risk-' + claim.claimId,
            claimId: claim.claimId,
            title: publicText(claim.titleRu),
            text: publicText(claim.textRu),
            status: claim.status === 'GLOBAL_STOP' ? { label: 'Стоп-фактор', tone: 'critical' } : { label: 'Кредитный риск', tone: 'attention' },
            confidence: claim.confidence,
            area: 'Профиль компании',
            why: publicText(claim.textRu),
            impact: null,
            sourceIds: [],
            actionIds: [],
            metrics: [],
          };
      const sig = `${item.title}|${item.text}`.toLocaleLowerCase('ru-RU');
      if (seenRiskSig.has(sig)) continue;
      seenRiskSig.add(sig);
      allActiveRisks.push(item);
    }
    copy.allActiveRisks = allActiveRisks;

    // Structured Debt Capacity V3 summary for PDF & DeepSeek AI.
    const dc = result.debtCapacity;
    if (dc) {
      const gc = dc.groupContextAdjustment;
      const gcNote = gc
        ? `Данные группы компаний учтены со слов компании (${gc.entityCount ? `компаний: ${gc.entityCount}, ` : ''}${gc.totalGroupRevenue ? `выручка ГК: ${new Intl.NumberFormat('ru-RU').format(Math.round(gc.totalGroupRevenue))} ₽, ` : ''}${gc.indicativeGroupDebtToEbitda !== null ? `долг/EBITDA ГК: ${gc.indicativeGroupDebtToEbitda}×` : 'ориентир без подтверждения'}). Не заменяет расчёт по основному ИНН.`
        : null;
      copy.debtCapacitySummary = {
        bindingCeiling: dc.dualCeiling?.bindingCeiling ?? 'TURNOVER',
        turnoverPrudentialMonthly: dc.dualCeiling?.turnoverCeiling.prudential ?? dc.headlineCapacity.monthlyIncrementalDebtServiceCapacity.prudential,
        profitabilityPrudentialMonthly: dc.dualCeiling?.profitabilityCeiling.prudential ?? null,
        monthlyProxyEbitda: dc.dualCeiling?.profitabilityCeiling.monthlyProxyEbitda ?? null,
        operatingMargin: dc.dualCeiling?.profitabilityCeiling.operatingMargin ?? null,
        proFormaDscrPrudential: dc.coverageRatios?.proFormaDscr.prudential ?? null,
        proFormaIcr: dc.coverageRatios?.proFormaIcr.value ?? null,
        unsecuredMaxPrincipalPrudential: dc.unsecuredCapacity?.maxPrincipalPrudential ?? null,
        securedAvailable: Boolean(dc.securedCapacity?.available),
        securedMaxPrincipalPrudential: dc.securedCapacity?.available ? dc.securedCapacity.maxPrincipalPrudential : null,
        securedAssetType: dc.securedCapacity?.assetType ?? null,
        rateStressScenarios: (dc.rateStressTest?.scenarios ?? []).map(s => ({
          label: s.label === 'BASE' ? 'Базовая ставка' : s.label === 'PLUS_200_BPS' ? 'Стресс +200 б.п.' : 'Стресс +400 б.п.',
          annualRatePercent: s.annualRatePercent,
          termMonths: s.termMonths,
          maxPrincipalPrudential: s.maxPrincipalPrudential,
          proFormaDscrPrudential: s.proFormaDscrPrudential,
        })),
        groupContextNoteRu: gcNote,
      };
    }

    // Human-readable source / fallback notes (zero raw codes).
    const rawWarnings = [
      ...(dc?.warnings ?? []),
      ...(dc?.dualCeiling?.warnings ?? []),
      ...(dc?.securedCapacity?.warnings ?? []),
      ...(dc?.groupContextAdjustment?.warnings ?? []),
      ...(result.financialAnalysis?.quality.warnings ?? []),
      ...(result.riskAssessment?.facts ?? []).flatMap(f => f.warnings ?? []),
    ];
    const notes: string[] = [];
    for (const w of rawWarnings) {
      const label = humanizeWarningCode(w);
      if (label && !notes.includes(label)) notes.push(label);
    }
    copy.sourceNotesRu = notes;
  }
  if (copy.meta.entitlement === 'FREE') {
    delete copy.analysisV3;
    copy.financingGuideTeaser = {
      locked: true,
      summaryRu: 'Полный расчёт внутренних резервов (CCC, невыбранные лимиты, экономия на рефинансировании, утечки ликвидности) и сравнение стоимости инструментов в рублях доступны на тарифе FULL.',
      ctaLabelRu: 'Открыть полный расчёт Atlas',
    };
  }
  delete copy.meta.snapshot;
  if (result && copy.meta.entitlement === 'FULL' && copy.meta.mode === 'SAVED_ANALYSIS') {
    copy.meta.snapshot = decisionSnapshot(result);
  }
  return copy;
}
