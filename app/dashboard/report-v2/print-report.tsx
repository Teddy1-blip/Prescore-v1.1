import {StatementPrint} from './statement-print.tsx';
import type {PrintBankingV1} from '../../../lib/workspace/print-banking.ts';
import {checkoStatusText} from '../../../lib/external/checko-summary.ts';
import type {DossierReport} from '../../../lib/workspace/dossier-report';
import {DossierSettlementBalances} from '../../components/workspace/dossier-settlement-balances.tsx';
import {ReportDownload} from './report-download.tsx';
import {BankingAppendix} from './banking-appendix.tsx';
import {publicText} from '../../../lib/credit-engine/client-report/copy.ts';
import {SourceAppendix} from './source-appendix.tsx';
import {ExpertiseMemo} from './expertise.tsx';
import type {ClientReportModelV1,PresentationFactorV1} from '../../../lib/credit-engine/contracts/client-report.ts';
import {ClientReportShell} from './client-report.tsx';
const fmtRub=(v:number|null|undefined)=>v===null||v===undefined||!Number.isFinite(v)?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(Math.round(v))+' ₽';
const fmtNum=(v:number|null|undefined,d=2)=>v===null||v===undefined||!Number.isFinite(v)?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:d}).format(v);
// Print each semantically identical limitation once and aggregate generic data-quality stubs; retain original model unchanged.
export function printPresentation(model:ClientReportModelV1):ClientReportModelV1{
 const copy=(v:unknown):unknown=>typeof v==='string'?publicText(v):Array.isArray(v)?v.map(copy):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,copy(x)])):v;
 model=copy(model) as ClientReportModelV1;
 const seen=new Set<string>();
 const genericStub=/^(ограничение качества данных|ограничение покрытия|контекст требует проверки)$/i;
 let stubAdded=false;
 const once=(items:PresentationFactorV1[])=>items.filter(f=>{
  const normTitle=f.title.trim().toLocaleLowerCase('ru');
  if(genericStub.test(normTitle)){if(stubAdded)return false;stubAdded=true;}
  const key=(normTitle+'|'+f.text.trim().toLocaleLowerCase('ru')+'|'+f.status.tone);
  if(seen.has(key))return false;seen.add(key);return true;
 });
 const primaryFactors=once(model.primaryFactors),contextHighlights=once(model.contextHighlights),capacity={...model.capacity,details:once(model.capacity.details)},dataQuality=once(model.dataQuality),limitations=once(model.limitations),readiness={...model.readiness,constraints:once(model.readiness.constraints)},detailedSections=model.detailedSections.map(s=>({...s,factors:once(s.factors)}));
 return {...model,primaryFactors,contextHighlights,capacity,dataQuality,limitations,readiness,detailedSections};
}
// Same presentation model; no second analytical pipeline.
export function PrintReport({model,realAnalysisId,banking,appendix}:{appendix?:DossierReport;model:ClientReportModelV1;realAnalysisId?:string;banking?:PrintBankingV1|null}){
 const full=model.meta.entitlement==='FULL';
 const presentation=printPresentation(model);
 if(full&&banking)presentation.sources=presentation.sources.map(s=>({...s,period:banking.sourcePeriods[s.id]?.join('; ')??s.period}));
 const extraRisks=(presentation.allActiveRisks??[]).filter(r=>!presentation.primaryFactors.some(p=>p.claimId===r.claimId));
 const capV3=presentation.debtCapacitySummary;
 const guide=presentation.financingGuide;
 return <>{full&&realAnalysisId&&<ReportDownload report={{inn:model.company.inn,decision:presentation,banking,dossier:appendix}}/>}<ClientReportShell model={presentation} realAnalysisId={realAnalysisId} print/>
  {full&&extraRisks.length>0&&<section className="cr-report cr-source-appendix"><h2>Полный перечень активных рисков и стоп-факторов</h2><ul>{extraRisks.map(r=><li key={r.claimId}><strong>{r.title}</strong> ({r.status.label}): {r.text}</li>)}</ul></section>}
  {full&&capV3&&<section className="cr-report cr-source-appendix"><h2>Долговая ёмкость: двойной потолок, DSCR/ICR и стресс-тест ставки</h2>
   <table><thead><tr><th>Показатель</th><th>Значение</th></tr></thead><tbody>
    <tr><th scope="row">Ограничивающий потолок</th><td>{capV3.bindingCeiling==='PROFITABILITY'?'Рентабельность по БФО':capV3.bindingCeiling==='NEGATIVE_PROFITABILITY'?'Отрицательная прибыль по БФО':'Банковский оборот'}</td></tr>
    <tr><th scope="row">Потолок по обороту (осторожный, в мес.)</th><td>{fmtRub(capV3.turnoverPrudentialMonthly)}</td></tr>
    <tr><th scope="row">Потолок по прибыли / proxy-EBITDA (осторожный, в мес.)</th><td>{fmtRub(capV3.profitabilityPrudentialMonthly)}</td></tr>
    <tr><th scope="row">Про-форма DSCR / ICR</th><td>{capV3.proFormaDscrPrudential!==null?`${fmtNum(capV3.proFormaDscrPrudential)}×`:'—'} / {capV3.proFormaIcr!==null?`${fmtNum(capV3.proFormaIcr)}×`:'—'}</td></tr>
    <tr><th scope="row">Беззалоговый ориентир / С учётом залога</th><td>{fmtRub(capV3.unsecuredMaxPrincipalPrudential)} / {capV3.securedAvailable?fmtRub(capV3.securedMaxPrincipalPrudential):'Залог не указан'}</td></tr>
   </tbody></table>
   {capV3.rateStressScenarios.length>0&&<table><thead><tr><th>Сценарий ставки</th><th>Ставка / срок</th><th>Ориентир суммы (осторожный)</th><th>Про-форма DSCR</th></tr></thead><tbody>{capV3.rateStressScenarios.map(s=><tr key={s.label}><td>{s.label}</td><td>{fmtNum(s.annualRatePercent,1)}% / {s.termMonths} мес.</td><td>{fmtRub(s.maxPrincipalPrudential)}</td><td>{s.proFormaDscrPrudential!==null?`${fmtNum(s.proFormaDscrPrudential)}×`:'—'}</td></tr>)}</tbody></table>}
   {capV3.groupContextNoteRu&&<p>{capV3.groupContextNoteRu}</p>}
  </section>}
  {full&&guide&&<section className="cr-report cr-source-appendix"><h2>Внутреннее vs Внешнее финансирование</h2>
   <p>{guide.targetAmountNoteRu}</p>
   {guide.workingCapital.status!=='UNKNOWN'&&<p>Финансовый цикл (CCC): {fmtNum(guide.workingCapital.cccDays,1)} дн. (DSO {fmtNum(guide.workingCapital.dsoDays,1)} дн., DIO {fmtNum(guide.workingCapital.dioDays,1)} дн., DPO {fmtNum(guide.workingCapital.dpoDays,1)} дн.; заморожено: {fmtRub(guide.workingCapital.netWorkingCapitalLockedRub)}).</p>}
   <h3>Внутренние резервы (4 источника)</h3>
   <ul>{guide.internalReserves.map(r=><li key={r.kind}><strong>{r.titleRu}:</strong> {r.kind==='EXPENSIVE_DEBT_REFINANCING'?(r.annualSavingsRub!==null?`${fmtRub(r.annualSavingsRub)}/год`:'—'):fmtRub(r.amountRub)} — {r.summaryRu}</li>)}</ul>
   <h3>Сравнение инструментов по стоимости денег</h3>
   <table><thead><tr><th>Инструмент</th><th>Категория</th><th>Ориентир лимита</th><th>Ставка / срок</th><th>Платёж в мес.</th><th>Стоимость в год</th><th>DSCR</th></tr></thead><tbody>{guide.comparison.map(c=><tr key={c.id}><td>{c.titleRu}</td><td>{c.category==='INTERNAL'?'Внутренний':'Внешний'}</td><td>{fmtRub(c.estimatedLimitRub)}</td><td>{c.annualRatePct!==null?`${fmtNum(c.annualRatePct,1)}%`:'—'}{c.termMonths?` / ${c.termMonths} мес.`:''}</td><td>{fmtRub(c.monthlyPaymentRub)}</td><td>{fmtRub(c.annualCostRub)}</td><td>{c.proFormaDscr!==null?`${fmtNum(c.proFormaDscr)}×`:'—'}</td></tr>)}</tbody></table>
  </section>}
  {full&&!banking&&presentation.sourceNotesRu&&presentation.sourceNotesRu.length>0&&<section className="cr-report cr-source-appendix"><h2>Примечания по источникам</h2><ul>{presentation.sourceNotesRu.map((n,i)=><li key={i}>{n}</li>)}</ul></section>}
  {full&&model.checko&&<section><h2>Открытые сведения · Checko</h2><p>{checkoStatusText(model.checko.status, model.company.inn)}{model.checko.fetchedAt && ' · '+model.checko.fetchedAt.slice(0,10)}</p><dl>{model.checko.rows.map(r=><div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl></section>}
  {full&&banking&&<BankingAppendix banking={banking}/>}<SourceAppendix model={model}/>
  {appendix&&<section className="cr-report cr-source-appendix"><h2>Документы досье на момент выпуска</h2>
  {appendix.matrix&&<StatementPrint matrix={appendix.matrix}/>}
  {appendix.settlements?.length?<DossierSettlementBalances rows={appendix.settlements}/>:null}
  {appendix.sources.map(s=><p key={s.id}>{s.name} · {s.received.slice(0,10)}</p>)}</section>}<div className="ex-print"><ExpertiseMemo model={model} print/></div>{full && model.meta.snapshot && <footer>Версия расчёта <code style={{overflowWrap:"anywhere"}}>{model.meta.snapshot.snapshotId}</code></footer>}</>;
}
