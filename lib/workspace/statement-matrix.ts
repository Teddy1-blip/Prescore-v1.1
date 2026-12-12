import {BALANCE_CODES, INCOME_CODES, type FinancialStatementSnapshot} from '../credit-engine/contracts/financial-statements.ts';
import {validDate} from '../credit-engine/financial-analysis/periods.ts';

export const statementGroups = [
  {form:'Ф1', title:'Актив · I. Внеоборотные активы', fields:['NON_CURRENT_ASSETS','INTANGIBLE_ASSETS','FIXED_ASSETS']},
  {form:'Ф1', title:'Актив · II. Оборотные активы', fields:['CURRENT_ASSETS','INVENTORIES','INPUT_VAT','RECEIVABLES','SHORT_TERM_FIN_INVESTMENTS','CASH','OTHER_CURRENT_ASSETS','ASSETS_TOTAL']},
  {form:'Ф1', title:'Пассив · III. Капитал и резервы', fields:['EQUITY','RETAINED_EARNINGS']},
  {form:'Ф1', title:'Пассив · IV. Долгосрочные обязательства', fields:['LONG_TERM_LIABILITIES','LONG_TERM_BORROWINGS']},
  {form:'Ф1', title:'Пассив · V. Краткосрочные обязательства', fields:['SHORT_TERM_LIABILITIES','SHORT_TERM_BORROWINGS','PAYABLES','OTHER_SHORT_TERM_LIABILITIES','BALANCE_TOTAL']},
  {form:'Ф2', title:'Отчёт о финансовых результатах', fields:Object.keys(INCOME_CODES) as (keyof typeof INCOME_CODES)[]},
] as const;
export const statementCodes = {...BALANCE_CODES,...INCOME_CODES};
export type StatementField = keyof typeof statementCodes;
export type StatementCell = {value:number; original:number; confidence:string};
export type StatementEvidence = {id:string; name:string; received:string; documentId:string|null; scale:number|null; sourceTag?:string;
  values:Partial<Record<StatementField,StatementCell>>};
export type StatementPeriod = {id:string; period:FinancialStatementSnapshot['period']; selected:StatementEvidence; alternatives:StatementEvidence[]; difference:number|null; changes?:Partial<Record<StatementField,{value:number;previousDate:string}>>};
export type StatementMatrix = {inn:string; through:string; interim:boolean; periods:StatementPeriod[]};
function detectSourceTag(source:FinancialStatementSnapshot):string|undefined{
  if(source.source.provider==='CHECKO')return 'Checko';
  const parser=(source.source.parserVersion??'').toUpperCase();
  const file=(source.source.fileName??'').toLowerCase();
  if(parser.includes('OCR'))return 'OCR';
  if(file.endsWith('.pdf')||parser.includes('EXTRACTOR')||parser.includes('PDF'))return 'PDF';
  if(file.endsWith('.xlsx')||file.endsWith('.xls'))return 'Excel';
  if(file.endsWith('.csv'))return 'CSV';
  return undefined;
}
function sumPresent(values:StatementEvidence['values'],keys:StatementField[]):StatementCell|undefined{
  const present=keys.map(k=>values[k]).filter((v):v is StatementCell=>Boolean(v));
  if(!present.length)return undefined;
  return {
    value:present.reduce((acc,c)=>acc+c.value,0),
    original:present.reduce((acc,c)=>acc+c.original,0),
    confidence:present.every(c=>c.confidence==='HIGH')?'HIGH':'MEDIUM',
  };
}
export function projectStatement(source:FinancialStatementSnapshot, documentId:string|null):StatementEvidence {
  const values:StatementEvidence['values']={};
  const fields={...source.balance,...source.income};
  for(const key of Object.keys(statementCodes) as StatementField[]){
    const fact=fields[key];
    if(key in INCOME_CODES && source.period.flowPeriodType==='UNKNOWN')continue;
    if(fact?.status==='KNOWN' && fact.origin==='REPORTED' && ['HIGH','MEDIUM'].includes(fact.confidence)
      && source.confirmedScale && Number.isFinite(fact.value) && Number.isFinite(fact.rawValue)){
      values[key]={value:fact.value!,original:fact.rawValue!,confidence:fact.confidence};
    }
  }
  if(!values.NON_CURRENT_ASSETS){
    const derived=sumPresent(values,['INTANGIBLE_ASSETS','FIXED_ASSETS']);
    if(derived)values.NON_CURRENT_ASSETS=derived;
  }
  if(!values.CURRENT_ASSETS){
    const derived=sumPresent(values,['INVENTORIES','INPUT_VAT','RECEIVABLES','SHORT_TERM_FIN_INVESTMENTS','CASH','OTHER_CURRENT_ASSETS']);
    if(derived)values.CURRENT_ASSETS=derived;
  }
  if(!values.ASSETS_TOTAL && values.NON_CURRENT_ASSETS && values.CURRENT_ASSETS){
    values.ASSETS_TOTAL=sumPresent(values,['NON_CURRENT_ASSETS','CURRENT_ASSETS']);
  }
  if(!values.BALANCE_TOTAL && values.EQUITY && (values.LONG_TERM_LIABILITIES||values.SHORT_TERM_LIABILITIES)){
    values.BALANCE_TOTAL=sumPresent(values,['EQUITY','LONG_TERM_LIABILITIES','SHORT_TERM_LIABILITIES']);
  }
  return {id:source.sourceId,name:source.source.fileName||source.source.sourceName||(source.sourceType==='BFO'?'Бухгалтерская отчётность':'Промежуточная отчётность'),
    received:source.source.receivedAt,documentId,scale:source.confirmedScale,sourceTag:detectSourceTag(source),values};
}
const ends=['03-31','06-30','09-30'];
const quarterEnds=['03-31','06-30','09-30','12-31'] as const;
function monthEndDate(year:number,month:number){
  const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
  return `${year}-${String(month).padStart(2,'0')}-${String(lastDay).padStart(2,'0')}`;
}
export function validStatementPeriod(p:FinancialStatementSnapshot['period']){
  const year=p.year;
  if(year===null||!validDate(p.asOf)||year!==Number(p.asOf!.slice(0,4)))return false;
  if(p.kind==='SNAPSHOT')return p.flowPeriodType==='UNKNOWN';
  if(!validDate(p.from)||!validDate(p.to)||p.to!==p.asOf||p.from!>p.to!||p.from!.slice(0,4)!==String(year))return false;
  if(p.kind==='ANNUAL')return p.flowPeriodType==='FULL_YEAR'&&p.monthsCovered===12&&p.from===year+'-01-01'&&p.to===year+'-12-31';
  if(p.kind!=='INTERIM')return false;
  const endMonth=Number(p.to!.slice(5,7));
  if(endMonth<1||endMonth>12||p.to!==monthEndDate(year,endMonth))return false;
  if(p.flowPeriodType==='CUMULATIVE_YTD'){
    return p.from===year+'-01-01'&&p.monthsCovered===endMonth;
  }
  if(p.flowPeriodType==='STANDALONE_PERIOD'){
    const startMonth=Number(p.from!.slice(5,7));
    const months=endMonth-startMonth+1;
    return startMonth>=1&&startMonth<=endMonth&&months>=1&&months<=11
      &&p.from===`${year}-${String(startMonth).padStart(2,'0')}-01`&&p.monthsCovered===months;
  }
  return p.flowPeriodType==='UNKNOWN';
}
export type StatementColumn={id:string;year:number;annual:boolean;title:string;basis:string;period?:StatementPeriod};
export function statementColumns(matrix:StatementMatrix,history=false):StatementColumn[]{
  const periods=matrix.periods.filter(p=>p.period.asOf&&p.period.asOf<=matrix.through);
  const years=periods.filter(p=>p.period.kind==='ANNUAL').map(p=>p.period.year!);
  const lastAnnual=years.length?Math.max(...years):0;
  const columns:StatementColumn[]=[];
  for(let year=years.length?Math.min(...years):1;year<=lastAnnual;year++){
    const period=periods.find(p=>p.period.kind==='ANNUAL'&&p.period.year===year);
    columns.push({id:period?.id??'year-'+year,year,title:String(year),annual:true,basis:'Полный год',period});
  }
  if(!matrix.interim)return columns;
  const interim=periods.filter(p=>p.period.kind!=='ANNUAL'&&(history||p.period.year!>lastAnnual));
  const interimYears=new Set(interim.map(p=>p.period.year!));
  if(lastAnnual)for(let y=lastAnnual+1;y<=Number(matrix.through.slice(0,4));y++)interimYears.add(y);
  for(const year of [...interimYears].sort()){
    for(const [index,end] of ends.entries()){
      const date=year+'-'+end, matches=interim.filter(p=>p.period.asOf===date);
      if(date>matrix.through&&!matches.length)continue;
      const title=year+' · '+(index+1)+' кв.';
      if(!matches.length)columns.push({id:date,year,title,annual:false,basis:'',period:undefined});
      for(const p of matches){
        columns.push({id:p.id,year,title,annual:false,basis:interimBasis(p),period:p});
      }
    }
    for(const p of interim.filter(p=>p.period.year===year&&!ends.includes(p.period.asOf!.slice(5)))){
      columns.push({id:p.id,year,title:p.period.asOf!,annual:false,basis:interimBasis(p),period:p});
    }
  }
  return columns;
}

function interimBasis(p:StatementPeriod):string{
  return p.period.flowPeriodType==='CUMULATIVE_YTD'
    ? p.period.monthsCovered+' мес. с начала года'
    : p.period.flowPeriodType==='STANDALONE_PERIOD'
      ? 'Отдельный квартал'
      : 'Только баланс';
}

/**
 * Interactive BfoMatrix column layout:
 * - Annual group: 2022-2025 (or all available years in 'all'/'history' mode).
 * - Interim group: all 4 quarters of 2025, all 4 quarters of 2026, plus any dynamically uploaded
 *   interim periods (e.g. 2024 · 2 кв.) in chronological order.
 */
export function bfoMatrixColumns(matrix:StatementMatrix,range:'recent'|'all'|'history'='recent'):StatementColumn[]{
  const periods=matrix.periods.filter(p=>p.period.asOf);
  const annualPeriods=periods.filter(p=>p.period.kind==='ANNUAL');
  const annualYearsSet=new Set<number>([2022,2023,2024,2025,...annualPeriods.map(p=>p.period.year!).filter(Boolean)]);
  const sortedAnnualYears=[...annualYearsSet].sort((a,b)=>a-b);
  const visibleAnnualYears=range==='recent'?sortedAnnualYears.slice(-4):sortedAnnualYears;
  const columns:StatementColumn[]=visibleAnnualYears.map(year=>{
    const period=annualPeriods.find(p=>p.period.year===year);
    return {id:period?.id??'year-'+year,year,title:String(year),annual:true,basis:'Полный год',period};
  });
  const interimPeriods=periods.filter(p=>p.period.kind!=='ANNUAL');
  if(!matrix.interim&&!interimPeriods.length)return columns;

  const standardYears=new Set<number>([2025,2026]);
  const dynamicPeriods=interimPeriods.filter(p=>!standardYears.has(p.period.year!));
  type InterimEntry={sortKey:string;column:StatementColumn};
  const interimEntries:InterimEntry[]=[];

  for(const p of dynamicPeriods){
    const asOf=p.period.asOf!;
    const year=p.period.year!;
    const qIdx=quarterEnds.indexOf(asOf.slice(5) as typeof quarterEnds[number]);
    const title=qIdx>=0?`${year} · ${qIdx+1} кв.`:asOf;
    interimEntries.push({
      sortKey:asOf+':0:'+p.id,
      column:{id:p.id,year,title,annual:false,basis:interimBasis(p),period:p},
    });
  }

  for(const year of [2025,2026]){
    for(const [index,end] of quarterEnds.entries()){
      const date=`${year}-${end}`;
      const title=`${year} · ${index+1} кв.`;
      const matches=interimPeriods.filter(p=>p.period.asOf===date);
      if(!matches.length){
        interimEntries.push({
          sortKey:date+':0',
          column:{id:date,year,title,annual:false,basis:'',period:undefined},
        });
      }else{
        for(const p of matches){
          interimEntries.push({
            sortKey:date+':1:'+p.id,
            column:{id:p.id,year,title,annual:false,basis:interimBasis(p),period:p},
          });
        }
      }
    }
    for(const p of interimPeriods.filter(p=>p.period.year===year&&!quarterEnds.includes(p.period.asOf!.slice(5) as typeof quarterEnds[number]))){
      interimEntries.push({
        sortKey:p.period.asOf!+':2:'+p.id,
        column:{id:p.id,year,title:p.period.asOf!,annual:false,basis:interimBasis(p),period:p},
      });
    }
  }

  interimEntries.sort((a,b)=>a.sortKey.localeCompare(b.sortKey));
  return [...columns,...interimEntries.map(e=>e.column)];
}
export const displayUnits:Record<number,string>={1:'₽',1000:'тыс. ₽',1000000:'млн ₽'};
const numberFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:8});
export function statementNumber(value:number|undefined,scale:number){return value===undefined?'—':numberFormat.format(value/scale);}

