import type {PrivateSource} from './dossier-sources.ts';
import {nullableFinancialNumber,normalizeSnapshot} from '../credit-engine/financial-analysis/normalizer.ts';
import {annualPeriod,parseFinancialPeriod,validDate} from '../credit-engine/financial-analysis/periods.ts';
import {BALANCE_CODES,INCOME_CODES,type FinancialPeriod} from '../credit-engine/contracts/financial-statements.ts';

// Explicitly confirmed RAS rows only. A partial form never implies zeros in missing rows.
export function reviewedFinancial(source:PrivateSource,inn:string){
 const fields=source.verified;
 const reviewFields=source.review?.fields;
 if(!fields||!Array.isArray(reviewFields)||source.review?.status!=='READY_FOR_REVIEW'||source.envelope.companyInn!==inn)return;
 // Server-verified values must retain the page and exact source fragment from
 // this document's review. A field injected into the stored confirmation map
 // or copied from another report must never become a financial source fact.
 const confirmed=(key:string):string|null=>{
   const value=fields[key];
   if(!value||!Number.isSafeInteger(value.page)||value.page<1||
      !value.fragment?.trim())return null;
   const matches=reviewFields.filter(x=>x.key===key);
   if(matches.length!==1||matches[0].page!==value.page||
      matches[0].fragment!==value.fragment)return null;
   return value.value;
 };
 if(confirmed('company_inn')!==inn)return;
 const unit=confirmed('statement_unit');
 const scale=unit==='₽'?1:unit==='тыс. ₽'?1000:unit==='млн ₽'?1000000:null;
 const start=confirmed('period_start'),end=confirmed('period_end');
 const year=Number(start?.slice(0,4));
 if(!scale||!year||!start||!end||confirmed('statement_date')!==end)return;
 const periods=[annualPeriod(year),...[3,6,9].map(m=>parseFinancialPeriod(m+' месяцев '+year))];
 const period=periods.find(p=>p.from===start&&p.to===end);
 if(!period)return;
 const codes=new Set<string>([...Object.values(BALANCE_CODES),...Object.values(INCOME_CODES)]);
 const rawLines=Object.fromEntries(Object.keys(fields).filter(k=>codes.has(k)).flatMap(k=>{
    const value=nullableFinancialNumber(confirmed(k));return value===null?[]:[[k,value]];
 }));
 if(!Object.keys(rawLines).length)return;
 const envelope={...source.envelope,sourceType:period.kind==='ANNUAL'?'BFO' as const:'QUARTERLY' as const,status:'READY' as const,
   periodFrom:period.from!,periodTo:period.to!,parserVersion:source.review.version};
 return normalizeSnapshot({source:envelope,period,scale,rawLines,accountingStandard:'RAS'});
}

function resolveAutoPeriod(start:string|null,end:string|null,hints:string[]):FinancialPeriod|null{
 if(validDate(start)&&validDate(end)){
  const year=Number(end!.slice(0,4));
  const candidates=[
   annualPeriod(year),
   ...[3,6,9].map(m=>parseFinancialPeriod(m+' месяцев '+year)),
   ...[1,2,3,4].map(q=>parseFinancialPeriod(q+' квартал '+year)),
  ];
  const exact=candidates.find(p=>p.from===start&&p.to===end);
  if(exact)return exact;
 }
 if(validDate(end)){
  const year=Number(end!.slice(0,4));
  const mmdd=end!.slice(5);
  if(mmdd==='03-31')return parseFinancialPeriod('3 месяца '+year);
  if(mmdd==='06-30')return parseFinancialPeriod('6 месяцев '+year);
  if(mmdd==='09-30')return parseFinancialPeriod('9 месяцев '+year);
  if(mmdd==='12-31'){
   const joined=hints.join(' ').toLowerCase();
   if(/(?:^|[\s._-])(?:4\s*кв|iv\s*квартал)/.test(joined))return parseFinancialPeriod('4 квартал '+year);
   return annualPeriod(year);
  }
  return {kind:'SNAPSHOT',from:null,to:null,asOf:end!,year,monthsCovered:null,flowPeriodType:'UNKNOWN',confidence:'MEDIUM'};
 }
 for(const hint of hints){
  if(!hint)continue;
  const parsed=parseFinancialPeriod(hint);
  if(parsed.kind!=='UNKNOWN'&&parsed.asOf)return parsed;
  const shortQuarter=hint.toLowerCase().match(/(?:^|[\s._-])([1-4])\s*кв\.?\s*(20\d{2}|\d{2})(?:\b|$)/);
  if(shortQuarter){
   const q=Number(shortQuarter[1]);
   const rawYear=Number(shortQuarter[2]);
   const year=rawYear<100?2000+rawYear:rawYear;
   if(q===4)return parseFinancialPeriod('4 квартал '+year);
   return parseFinancialPeriod(q*3+' месяцев '+year);
  }
 }
 return null;
}

/**
 * Automatically builds a READY RAS FinancialStatementSnapshot from OCR/PDF BFO review fields
 * (preferring user-edited verified values when present) so BFO uploads populate BfoMatrix and Atlas
 * without forcing manual confirmation of every individual row.
 */
export function autoFinancialFromReview(source:PrivateSource,inn:string){
 const reviewFields=source.review?.fields;
 if(!Array.isArray(reviewFields)||!reviewFields.length||source.envelope.companyInn!==inn)return;
 const verified=source.verified??{};
 const val=(key:string):string|null=>{
  const v=verified[key]?.value;
  if(typeof v==='string'&&v.trim())return v.trim();
  const field=reviewFields.find(f=>f.key===key&&f.value!==null&&String(f.value).trim()!=='');
  return field?.value!=null?String(field.value).trim():null;
 };
 const detectedInn=val('company_inn')?.replace(/\D/g,'');
 if(detectedInn&&detectedInn!==inn)return;
 const unitRaw=val('statement_unit')??'';
 let scale:number|null=unitRaw==='₽'||/^руб/i.test(unitRaw)?1:/млн/i.test(unitRaw)?1000000:/тыс/i.test(unitRaw)?1000:null;
 const defaultScaleUsed=scale===null;
 if(scale===null)scale=1000;
 const hints=[
  ...reviewFields.map(f=>f.fragment??'').filter(Boolean),
  source.envelope.fileName??'',
 ];
 const period=resolveAutoPeriod(val('period_start'),val('period_end')??val('statement_date'),hints);
 if(!period||!period.asOf)return;
 const codes=new Set<string>([...Object.values(BALANCE_CODES),...Object.values(INCOME_CODES)]);
 const rawLines:Record<string,number>={};
 for(const code of codes){
  const n=nullableFinancialNumber(val(code));
  if(n!==null)rawLines[code]=n;
 }
 if(!Object.keys(rawLines).length)return;
 const warnings=[...new Set([...(source.envelope.warnings??[]),...(defaultScaleUsed?['BFO_DEFAULT_SCALE_THOUSANDS','FINANCIAL_SCALE_UNCONFIRMED']:[])])];
 const envelope={
  ...source.envelope,
  sourceType:period.kind==='ANNUAL'?'BFO' as const:'QUARTERLY' as const,
  status:'READY' as const,
  periodFrom:period.from??period.asOf,
  periodTo:period.to??period.asOf,
  parserVersion:source.ocr?'PRESCORE-BFO-OCR-AUTO-1':(source.review?.version||'PRESCORE-BFO-PDF-AUTO-1'),
  warnings,
 };
 const snapshot=normalizeSnapshot({source:envelope,period,scale,rawLines,accountingStandard:'RAS'});
 return {
  ...snapshot,
  quality:{
   ...snapshot.quality,
   warnings:[...new Set([...snapshot.quality.warnings,...(defaultScaleUsed?['FINANCIAL_SCALE_UNCONFIRMED']:[])])],
  },
  scaleConfidence:defaultScaleUsed?'ASSUMED' as const:'CONFIRMED' as const,
 };
}

