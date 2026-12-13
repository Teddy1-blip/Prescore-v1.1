import {printPeriod,type PrintBankingV1} from '../../../lib/workspace/print-banking.ts';
const rub=(v:number|null)=>v===null?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(Math.round(v))+' ₽';
export function BankingAppendix({banking}:{banking:PrintBankingV1}){
 return <section className="cr-source-appendix cr-banking">
  <h2>Банковская выписка</h2>
  <p>Период выписки: {printPeriod(banking.periodFrom,banking.periodTo)}. Полных месяцев: {banking.fullMonths??'Не определено'}.</p>
  <p>Банковские поступления показывают движение денег по выписке и не являются бухгалтерской выручкой.</p>
  <table><thead><tr><th>Показатель</th><th>Значение</th><th>Период показателя</th><th>Полнота</th></tr></thead><tbody>{banking.facts.map(({label,fact:f})=><tr key={label}><th scope="row">{label}</th><td>{f.value===null||f.status==='UNKNOWN'?'Не определено':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(f.value)+(f.unit==='RUB'?' ₽':` ${f.unit}`)}</td><td>{printPeriod(f.periodFrom,f.periodTo)}</td><td>{f.status==='UNKNOWN'?'Не определено':f.status==='PARTIAL'?'Частичные данные':'Доступно по источнику'}</td></tr>)}</tbody></table>
  {banking.account51Reconciliation&&banking.account51Reconciliation.length>0&&<div className="cr-subblock">
   <h3>Сверка карточки 51 счёта с банковской выпиской</h3>
   <table><thead><tr><th>Период карточки</th><th>Поступления (51 / выписка)</th><th>Списания (51 / выписка)</th><th>Результат сверки</th></tr></thead><tbody>{banking.account51Reconciliation.map((row,idx)=><tr key={idx}><td>{printPeriod(row.periodFrom,row.periodTo)}</td><td>{rub(row.account51Debit)} / {rub(row.statementDebit)}</td><td>{rub(row.account51Credit)} / {rub(row.statementCredit)}</td><td>{row.summaryRu}</td></tr>)}</tbody></table>
  </div>}
  {banking.fallbackNotesRu&&banking.fallbackNotesRu.length>0&&<div className="cr-subblock">
   <h3>Примечания по источникам и составу расчёта</h3>
   <ul>{banking.fallbackNotesRu.map((note,idx)=><li key={idx}>{note}</li>)}</ul>
  </div>}
  <p>Неизвестные значения не равны нулю. Начальный остаток не восстанавливается обратным расчётом из других показателей.</p>
 </section>;
}
