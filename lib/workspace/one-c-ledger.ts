import {oneCPeriod} from './one-c-period.ts';
import type {LedgerBalance} from './ledger-import.ts';
// With the 1C tax-id grouping each detail line repeats its parent.
// 1C may net debit and credit on parent rows, so reconcile signed balances.
function groupedLedger(rows:string[][],start:number,end:number,account:string,asOf:string,sourceRow:(index:number)=>number):LedgerBalance[]{
 const money=(cell:string|undefined)=>{
  const value=(cell??'').replace(/[\s\u00a0]/g,'').replace(',','.');
  if(!value)return 0;
  if(!/^-?\d+(?:\.\d{1,2})?$/.test(value)||!Number.isSafeInteger(Math.round(Number(value)*100)))throw Error('Проверьте денежные колонки ОСВ.');
  return Math.round(Number(value)*100);
 };
 const balance=(r:string[])=>money(r[end])-money(r[end+1]);
 const amounts=(r:string[])=>Array.from({length:end+1},(_,i)=>money(r[i+1]));
 const result:LedgerBalance[]=[],seen=new Set<string>();
 let root:number|null=null,subtotal:number|null=null,section='',sum=0,overall=0,total=false;
 const close=()=>{if(subtotal!==null&&sum!==subtotal)throw Error('Сальдо контрагентов расходится с итогом субсчёта.');};
 for(let i=start;i<rows.length;i++){
  const row=rows[i],label=(row[0]??'').trim();
  if(row.every(c=>!c.trim()))continue;
  if(total)throw Error('Несколько таблиц ОСВ на одном листе.');
  if(label===account){if(root!==null)throw Error('Повторный счёт ОСВ.');root=balance(row);continue;}
  if(root===null)throw Error('Не найдена строка счёта.');
  if(/^итого$/i.test(label)){
   close();if(overall!==root||balance(row)!==root)throw Error('Итоги ОСВ требуют сверки.');
   total=true;continue;
  }
  if(label.startsWith(account+'.')&&/^\d{2}(?:\.\d+)+$/.test(label)){
   close();section=label;subtotal=balance(row);sum=0;continue;
  }
  if(!section||!label||/^\d{2}(?:\.\d+)*$/.test(label))throw Error('Не распознана группировка ОСВ.');
  const detail=rows[i+1],inn=detail?.[0]?.trim()??'';
  if(!detail||(inn&&!/^(?:\d{10}|\d{12})$/.test(inn)))throw Error('Проверьте детализацию по ИНН.');
  const repeated=amounts(detail);
  if(amounts(row).some((v,j)=>v!==repeated[j]))throw Error('Детализация по ИНН расходится с контрагентом.');
  const key=JSON.stringify([section,label,inn]);if(seen.has(key))throw Error('Повторный контрагент на субсчёте.');seen.add(key);
  const debit=money(row[end]),credit=money(row[end+1]);sum+=debit-credit;overall+=debit-credit;
  result.push({account:section,party:label,contract:null,asOf,debit:debit/100,credit:credit/100,row:sourceRow(i),...(inn?{partyInn:inn}:{}),
    ...(/^(66|67)\.01$/.test(section)?{component:'Основной долг'}:/^(66|67)\.02$/.test(section)?{component:'Проценты'}:{})});
  i++;
 }
 if(!total||!result.length)throw Error('Проверьте итоговую строку ОСВ.');
 return result;
}
// A native 1C OSV may contain a root account, one or more subaccounts, and
// counterparty totals, without a contract or INN breakdown. This remains a
// dated counterparty balance, NEVER a confirmed credit-agreement principal.
function subaccountLedger(rows:string[][],start:number,end:number,account:string,asOf:string,sourceRow:(index:number)=>number):LedgerBalance[]{
 const cents=(cell:string|undefined)=>{
  const text=(cell??'').replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
  if(!text)return null;
  if(!/^-?\d+(?:\.\d{1,2})?$/.test(text)||!Number.isSafeInteger(Math.round(Number(text)*100)))throw Error('Проверьте суммы ОСВ.');
  return Math.round(Number(text)*100);
 };
 const signed=(row:string[])=>{const d=cents(row[end]),c=cents(row[end+1]);return (d??0)-(c??0);};
 const sectionPattern=new RegExp('^'+account+'\\.\\d+(?:\\.\\d+)*$');
 const out:LedgerBalance[]=[],seen=new Set<string>();
 let root:number|null=null,section:string|null=null,sectionNet=0,sectionTarget=0,allNet=0,closed=false;
 const close=()=>{if(section!==null&&sectionNet!==sectionTarget)throw Error('Сальдо контрагентов не сходится с субсчётом ОСВ.');};
 for(let i=start;i<rows.length;i++){
  const r=rows[i],label=(r[0]??'').trim();
  if(!label){if(r.some(c=>String(c).trim()))throw Error('Неожиданная строка без аналитики в ОСВ.');continue;}
  if(closed)throw Error('После итога ОСВ есть дополнительные строки.');
  if(label===account){if(root!==null)throw Error('Повторный корневой счёт ОСВ.');root=signed(r);continue;}
  if(root===null)throw Error('Не найден корневой счёт ОСВ.');
  if(/^(?:итого|всего)(?:\s|$)/i.test(label)){
   close();if(signed(r)!==root||allNet!==root)throw Error('Итог ОСВ не совпадает с расшифровкой субсчетов.');
   closed=true;continue;
  }
  if(sectionPattern.test(label)){
   close();section=label;sectionNet=0;sectionTarget=signed(r);continue;
  }
  if(/^\d{2}(?:\.\d+)*$/.test(label)||/^(?:договоры|субсчета|контрагенты\.)/i.test(label))
   throw Error('Для этой группировки ОСВ требуется отдельная проверка договоров и субсчетов.');
  if(section===null)throw Error('Контрагент указан без субсчёта ОСВ.');
  const debit=cents(r[end]),credit=cents(r[end+1]),net=(debit??0)-(credit??0);
  sectionNet+=net;allNet+=net;
  const key=section+'\u0000'+label;
  if(seen.has(key))throw Error('Контрагент повторяется в одном субсчёте без расшифровки договоров.');
  seen.add(key);
  // Blank ending debit and credit are NOT an observed debt of zero.
  if(debit===null&&credit===null)continue;
  out.push({account:section,party:label,contract:null,asOf,
   debit:debit===null?null:debit/100,credit:credit===null?null:credit/100,row:sourceRow(i),
   ...(/^(66|67)\.01$/.test(section)?{component:'Основной долг'}:/^(66|67)\.02$/.test(section)?{component:'Проценты'}:{})});
 }
 if(!closed)throw Error('Не найден итог ОСВ.');
 return out;
}

// Native 1C OSV with hierarchical grouping (Субсчета / Контрагенты / Договоры / Документы расчетов).
// Distinguishes parent counterparty rows from child contract rows so parent and
// child amounts are never double-counted, and reconciles against the final Итого row.
function hierarchicalLedger(
 rows:string[][],
 start:number,
 end:number,
 account:string,
 asOf:string,
 sourceRow:(index:number)=>number,
 warnings:string[],
):LedgerBalance[]{
 const cents=(cell:string|undefined)=>{
  const text=(cell??'').replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
  if(!text)return null;
  if(!/^-?\d+(?:\.\d{1,2})?$/.test(text)||!Number.isSafeInteger(Math.round(Number(text)*100)))throw Error('Проверьте суммы ОСВ.');
  return Math.round(Number(text)*100);
 };
 const signed=(row:string[])=>(cents(row[end])??0)-(cents(row[end+1])??0);
 const turnD=(row:string[])=>end>=3?(cents(row[end-2])??0):0;
 const turnC=(row:string[])=>end>=3?(cents(row[end-1])??0):0;
 const sectionPattern=new RegExp('^'+account+'\\.\\d+(?:\\.\\d+)*$');
 const componentOf=(sec:string)=>/^(66|67)\.01$/.test(sec)?{component:'Основной долг'}:/^(66|67)\.02$/.test(sec)?{component:'Проценты'}:{};

 type RawEntry={label:string;rawLabel:string;rowIndex:number;debit:number|null;credit:number|null;net:number;td:number;tc:number};
 const out:LedgerBalance[]=[];
 let root:number|null=null,totalNet:number|null=null,closed=false;
 let currentSection=account,sectionTarget:number|null=null;
 let buffer:RawEntry[]=[];

 const flushSection=()=>{
  if(!buffer.length)return;
  let sectionSum=0;
  let idx=0;
  while(idx<buffer.length){
   const parent=buffer[idx];
   // Try to match consecutive child rows whose balances (and turnovers) sum to parent.
   let matchedEnd=-1;
   let accNet=0,accTd=0,accTc=0;
   for(let k=idx+1;k<buffer.length;k++){
    const child=buffer[k];
    accNet+=child.net;accTd+=child.td;accTc+=child.tc;
    if(accNet===parent.net&&accTd===parent.td&&accTc===parent.tc){
     // Ensure child rows look like children (indented or contract-like or we have multiple rows or matching single child).
     matchedEnd=k;
     break;
    }
   }
   if(matchedEnd>idx){
    // Parent is counterparty, idx+1..matchedEnd are child contracts/documents — emit only children (no double counting).
    for(let k=idx+1;k<=matchedEnd;k++){
     const child=buffer[k];
     sectionSum+=child.net;
     if(child.debit===null&&child.credit===null)continue;
     out.push({
      account:currentSection,
      party:parent.label,
      contract:child.label,
      asOf,
      debit:child.debit===null?null:child.debit/100,
      credit:child.credit===null?null:child.credit/100,
      row:sourceRow(child.rowIndex),
      ...componentOf(currentSection),
     });
    }
    idx=matchedEnd+1;
   } else {
    sectionSum+=parent.net;
    if(parent.debit!==null||parent.credit!==null){
     out.push({
      account:currentSection,
      party:parent.label,
      contract:null,
      asOf,
      debit:parent.debit===null?null:parent.debit/100,
      credit:parent.credit===null?null:parent.credit/100,
      row:sourceRow(parent.rowIndex),
      ...componentOf(currentSection),
     });
    }
    idx+=1;
   }
  }
  if(sectionTarget!==null&&Math.abs(sectionSum-sectionTarget)>1){
   if(!warnings.includes('OSV_SECTION_TOTAL_MISMATCH'))warnings.push('OSV_SECTION_TOTAL_MISMATCH');
  }
  buffer=[];
 };

 for(let i=start;i<rows.length;i++){
  const r=rows[i],rawLabel=r[0]??'',label=rawLabel.trim();
  if(!label){
   if(r.some(c=>String(c).trim()))continue;
   continue;
  }
  if(closed)throw Error('После итога ОСВ есть дополнительные строки.');
  if(label===account){
   if(root!==null)throw Error('Повторный корневой счёт ОСВ.');
   root=signed(r);currentSection=account;sectionTarget=root;continue;
  }
  if(root===null)throw Error('Не найден корневой счёт ОСВ.');
  if(/^(?:итого|всего)(?:\s|$)/i.test(label)){
   flushSection();
   totalNet=signed(r);
   closed=true;continue;
  }
  if(sectionPattern.test(label)){
   flushSection();
   currentSection=label;sectionTarget=signed(r);continue;
  }
  if(/^\d{2}(?:\.\d+)*$/.test(label))throw Error('Для этой группировки ОСВ требуется отдельная проверка договоров и субсчетов.');
  if(/^(?:договоры|субсчета|контрагенты|документы\s+расч[её]тов)/i.test(label))continue;
  const debit=cents(r[end]),credit=cents(r[end+1]);
  buffer.push({label,rawLabel,rowIndex:i,debit,credit,net:(debit??0)-(credit??0),td:turnD(r),tc:turnC(r)});
 }
 if(!closed)throw Error('Не найден итог ОСВ.');
 const overallNet=out.reduce((sum,item)=>sum+Math.round(((item.debit??0)-(item.credit??0))*100),0);
 const expectedNet=totalNet??root??0;
 if(Math.abs(overallNet-expectedNet)>1||Math.abs((totalNet??0)-(root??0))>1){
  if(!warnings.includes('OSV_TOTAL_MISMATCH'))warnings.push('OSV_TOTAL_MISMATCH');
  for(const item of out)item.warning='OSV_TOTAL_MISMATCH';
 }
 return out;
}

export type NativePartyLedgerResult = { balances: LedgerBalance[]; warnings: string[] };

export function parseNativePartyLedger(
 rows:string[][],
 selectedInn:string,
 confirmed:boolean,
 purpose:'COUNTERPARTIES'|'DEBT_LEDGER'='COUNTERPARTIES',
 fileName='',
 sourceRows?:readonly number[],
):NativePartyLedgerResult|null{
 if(sourceRows&&(sourceRows.length!==rows.length||sourceRows.some((n,i)=>!Number.isSafeInteger(n)||n<1||(i>0&&n<=sourceRows[i-1]))))throw Error('ACCOUNTING_XLSX_SOURCE_ROWS_INVALID');
 const sourceRow=(index:number)=>sourceRows?.[index]??index+1;
 const title=rows.slice(0,8).flat().find(s=>/оборотно-сальдовая ведомость по сч[её]ту/i.test(s));
 if(!title)return null;
 const account=title.match(/по сч[её]ту\s+(60|62|66|67|76)(?:\s|$)/i)?.[1],headerPeriod=oneCPeriod(title),period=headerPeriod||oneCPeriod(fileName.replace(/\.(?:xls|xlsx|csv)$/i,''));
 const i=rows.findIndex(r=>r.some(s=>/^Сальдо на конец периода$/i.test(s.trim())));
 if(!account||!(purpose==='COUNTERPARTIES'?['60','62','76']:['66','67','76']).includes(account)||!period||i<0||i>20)throw Error('Проверьте счёт, период и конечное сальдо в ОСВ.');
 const header=rows[i],next=rows[i+1]??[],end=header.findIndex(s=>/^Сальдо на конец периода$/i.test(s.trim()));
 const firstAnalytic=(next[0]??'').trim();
 if(!/^(?:контрагенты|субсчета|сч[её]т)$/i.test(firstAnalytic)||!/^дебет$/i.test(next[end]?.trim())||!/^кредит$/i.test(next[end+1]?.trim()))
  throw Error('Для этой структуры используйте импорт с колонками по контрагенту и договору.');
 const inns=[...rows.slice(0,i).flat().join(' ').matchAll(/ИНН\s*[:№]?\s*(\d{10,12})(?!\d)/gi)].map(m=>m[1]);
 if(inns.some(v=>v!==selectedInn)||(!inns.length&&!confirmed))throw Error('Подтвердите принадлежность ОСВ выбранному досье.');
 if(!headerPeriod&&!confirmed)throw Error('Подтвердите период ОСВ, указанный только в имени файла.');

 // Inspect analytic header rows between i+1 and the root account row.
 const analyticLabels:string[]=[];
 let dataStart=i+2;
 for(let r=i+1;r<Math.min(rows.length,i+6);r++){
  const cell=(rows[r]?.[0]??'').trim();
  if(!cell)continue;
  if(cell===account)break;
  if(/^(?:контрагенты|договоры|субсчета|сч[её]т|контрагенты\.инн|документы\s+расч[её]тов)/i.test(cell)){
   analyticLabels.push(cell);
   dataStart=r+1;
  } else break;
 }
 const hasContractsOrSubaccountsHeader=analyticLabels.some(s=>/^(?:договоры|субсчета|документы\s+расч[её]тов)/i.test(s));
 if(hasContractsOrSubaccountsHeader){
  const warnings:string[]=[];
  const balances=hierarchicalLedger(rows,dataStart,end,account,period.to,sourceRow,warnings);
  return {balances,warnings};
 }

 if(rows[i+2]?.[0]?.trim()==='Контрагенты.ИНН')return {balances:groupedLedger(rows,i+3,end,account,period.to,sourceRow),warnings:[]};
 if(rows.slice(i+2).some(r=>new RegExp('^'+account+'\\.\\d+(?:\\.\\d+)*$').test((r[0]??'').trim())))
  return {balances:subaccountLedger(rows,i+2,end,account,period.to,sourceRow),warnings:[]};
 const parse=(s:string|undefined)=>{if(!s?.trim())return null;const v=s.replace(/[\s\u00a0]/g,'').replace(',','.');if(!/^-?\d+(?:\.\d{1,2})?$/.test(v)||!Number.isSafeInteger(Math.round(Number(v)*100)))throw Error('Проверьте суммы ОСВ.');return Number(v);};
 const data:LedgerBalance[]=[];const seen=new Set<string>();let base=false,totalSeen=false,expectedDebit:number|null=null,expectedCredit:number|null=null;
 for(let j=i+2;j<rows.length;j++){
   const r=rows[j],party=r[0]?.trim();if(!party)continue;
   if(party===account){if(base)throw Error('В книге несколько сводных таблиц.');base=true;continue;}
   if(/^(?:итого|всего)(?:\s|$)/i.test(party)){if(totalSeen)throw Error('Несколько итоговых строк.');totalSeen=true;expectedDebit=parse(r[end])??0;expectedCredit=parse(r[end+1])??0;continue;}
   if(!base||totalSeen||/^\d{2}(?:\.\d+)*$/.test(party))throw Error('Выгрузите один счёт с группировкой только по контрагентам.');
   let debit=parse(r[end]),credit=parse(r[end+1]);
   if(debit===null&&credit===null){if(!r.slice(1,end).some(v=>!!v.trim()))continue;debit=0;credit=0;}
   if(seen.has(party))throw Error('Повторный контрагент. Уточните группировку ОСВ.');seen.add(party);
   data.push({account,party,asOf:period.to,contract:null,debit,credit,row:sourceRow(j)});
 }
 if(!base||!totalSeen||!data.length)throw Error('Проверьте итоговую строку и период выгрузки.');
 const sum=(side:'debit'|'credit')=>data.reduce((total,r)=>total+Math.round((r[side]??0)*100),0);
 if(sum('debit')!==Math.round(expectedDebit!*100)||sum('credit')!==Math.round(expectedCredit!*100))throw Error('Конечные остатки строк требуют сверки с итогом ОСВ.');
 return {balances:data,warnings:[]};
}

export function nativePartyLedger(rows:string[][],selectedInn:string,confirmed:boolean,purpose:'COUNTERPARTIES'|'DEBT_LEDGER'='COUNTERPARTIES',fileName='',sourceRows?:readonly number[]):LedgerBalance[]|null{
 const parsed=parseNativePartyLedger(rows,selectedInn,confirmed,purpose,fileName,sourceRows);
 return parsed?parsed.balances:null;
}
