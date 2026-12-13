import type {WorkspaceModelV1} from './model.ts';
import {sourceGroup} from '../credit-engine/client-report/adapter.ts';
import type {PrintBankingV1} from '../credit-engine/contracts/print-banking.ts';
export type {PrintBankingV1};
export function printDate(value:string|null|undefined):string|null {
  if(!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)return null;
  return value.split('-').reverse().join('.');
}
export function printPeriod(from:string|null|undefined,to:string|null|undefined):string {
 const a=printDate(from),b=printDate(to);
 return a&&b?`${a} — ${b}`:a?`С ${a}; конец периода не указан`:b?`По ${b}; начало периода не указано`:'Период не указан';
}
/** Copy only permitted, already calculated bank facts. Never derive an opening balance.
 * Source dates require exact manifest sourceId -> canonical reference -> report group identity. */
export function projectPrintBanking(model:WorkspaceModelV1):PrintBankingV1|null {
 if(model.entitlement!=='FULL'||model.state!=='READY_FULL'||model.fullAvailability!=='READY'||!model.full||model.full.report.meta.entitlement!=='FULL')return null;
 const b=model.basic, sources=model.full.bankingSources??[];
 if(!b.sources.availability.some(s=>s.source==='BANK_STATEMENTS'))return null;
 const sourcePeriods:Record<string,string[]>={};
 for(const ref of model.full.canonical.explainability.sourceReferences){
  if(ref.sourceKind!=='BANK_STATEMENT'||!ref.sourceIds.length)continue;
  const dates=ref.sourceIds.map(id=>sources.find(s=>s.sourceId===id)).filter(s=>s!==undefined).map(s=>printPeriod(s.periodFrom,s.periodTo));
  if(dates.length!==ref.sourceIds.length)continue; // Do not fill an incompletely linked group.
  const key=sourceGroup(ref); sourcePeriods[key]=[...new Set([...(sourcePeriods[key]??[]),...dates])];
 }
 const facts:PrintBankingV1['facts']=(['grossInflow','grossOutflow','endingBalance','netCashFlow'] as const).map((key,i)=>({label:['Банковские поступления','Банковские списания','Остаток на конец периода','Чистое движение средств'][i],fact:{...b.bankingFacts[key]}}));
 facts.splice(2,0,{label:'Остаток на начало периода',fact:{value:null,unit:'RUB',status:'UNKNOWN',confidence:'UNKNOWN',periodFrom:null,periodTo:null}});
 const account51Reconciliation=(b.account51Reconciliation??[]).map(item=>({
  periodFrom:item.period.cardFrom??null,
  periodTo:item.period.cardTo??null,
  account51Debit:item.inflow.card,
  account51Credit:item.outflow.card,
  statementDebit:item.inflow.bank,
  statementCredit:item.outflow.bank,
  status:item.status,
  summaryRu:item.status==='AGREES'?'Обороты по карточке 51 счёта совпадают с банковской выпиской.':item.status==='DIFFERS'?'Выявлено расхождение оборотов между карточкой 51 счёта и банковской выпиской — требуется сверка.':item.status==='PERIOD_MISMATCH'?'Периоды карточки 51 счёта и банковской выписки не совпадают — сверка частичная.':'Карточка 51 счёта загружена без банковской выписки за тот же период.',
 }));
 const fallbackNotesRu=model.full.report.sourceNotesRu??[];
 return {periodFrom:b.sources.statements.periodFrom,periodTo:b.sources.statements.periodTo,fullMonths:model.full.canonical.debtCapacity.operatingBasis.fullMonthCount,facts,sourcePeriods,...(account51Reconciliation.length?{account51Reconciliation}:{}),...(fallbackNotesRu.length?{fallbackNotesRu}:{})};
}
