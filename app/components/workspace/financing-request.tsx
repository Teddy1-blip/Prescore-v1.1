"use client";
import {useRef,useState,type FormEvent} from 'react';
import type {WorkspaceModelV1} from '../../../lib/workspace/model';
import {Panel} from './client-insights';
const purposes={UNKNOWN:'Цель не выбрана',WORKING_CAPITAL:'Оборотные средства',CONTRACT_EXECUTION:'Исполнение контракта',REFINANCING:'Рефинансирование',INVESTMENT:'Инвестиции',EQUIPMENT:'Оборудование',SEASONAL_NEED:'Сезонная потребность',LIQUIDITY_GAP:'Кассовый разрыв',OTHER:'Другая цель'};
const products={UNKNOWN:'Продукт пока не выбран',TERM_LOAN:'Срочный кредит',CREDIT_LINE:'Кредитная линия',REVOLVING_CREDIT_LINE:'Возобновляемая линия',OVERDRAFT:'Овердрафт',BANK_GUARANTEE:'Банковская гарантия',FACTORING:'Факторинг',LEASING:'Лизинг',OTHER:'Другой продукт'};
const urgencies={UNKNOWN:'Срок получения не указан',IMMEDIATE:'Как можно скорее',WITHIN_30_DAYS:'В течение 30 дней',WITHIN_60_DAYS:'В течение 60 дней',LATER:'Позднее'};
const collateralTypes={REAL_ESTATE:'Коммерческая / жилая недвижимость',EQUIPMENT:'Оборудование и спецтехника',VEHICLES:'Транспорт',INVENTORY:'Товарно-материальные запасы',RECEIVABLES:'Права требования (дебиторка)',OTHER:'Иное обеспечение'};
export function FinancingRequest({model,saved}:{model:WorkspaceModelV1;saved:()=>void|Promise<void>}){
 const r=model.basic.financingRequest,pending=useRef(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(pending.current)return;
  pending.current=true;setBusy(true);setError('');setMessage('');
  const data=new FormData(event.currentTarget),number=(key:string)=>String(data.get(key)??'').trim()===''?null:Number(data.get(key));
  const colVal=number('collateralMarketValue'),colType=String(data.get('collateralAssetType')??'').trim();
  const collateralProfile=colVal!==null&&colVal>0?{marketValue:colVal,...(colType?{assetType:colType}:{})}:undefined;
  const gcCount=number('groupEntityCount'),gcRev=number('groupRevenue'),gcEbitda=number('groupEbitda'),gcDebt=number('groupOtherDebt');
  const groupContext=gcCount!==null||gcRev!==null||gcEbitda!==null||gcDebt!==null?{entityCount:gcCount,totalGroupRevenue:gcRev,totalGroupEbitda:gcEbitda,otherEntitiesDebt:gcDebt}:undefined;
  try{
   const response=await fetch('/api/workspace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'financing-request',analysisId:model.analysisId,financingRequest:{purpose:data.get('purpose'),product:data.get('product'),amount:number('amount'),termMonths:number('termMonths'),annualRatePercent:number('annualRatePercent'),urgency:data.get('urgency'),contractReference:data.get('contractReference'),...(collateralProfile?{collateralProfile}:{}),...(groupContext?{groupContext}:{})}})});
   const body=await response.json();
   if(!response.ok||!body.saved)throw Error(body.error||'Параметры не сохранены');
   await saved();
   setMessage('Параметры сохранены. Результат серверного расчёта обновляется в анализе.');
  }catch(error){setError(error instanceof Error?error.message:'Не удалось сохранить параметры');}
  finally{pending.current=false;setBusy(false);}
 }
 return <Panel title="Цель и параметры финансирования">
  <p className="pc-muted">Это ваш запрос. Он не подтверждает договор, не является банковским предложением и не повышает оценку сам по себе. Ставка и срок используются только в явно заданном сценарии.</p>
  {model.access.readOnly?<p>Параметры меняет владелец компании. Цель: {r?purposes[r.purpose]:'не указана'}. Срочность: {urgencies[r?.urgency??'UNKNOWN']}.</p>:<form className="pc-request-form" onSubmit={submit}>
   <fieldset disabled={busy}>
    <label>Цель финансирования<select aria-label="Цель финансирования" name="purpose" defaultValue={r?.purpose??'UNKNOWN'}>{Object.entries(purposes).map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
    <label>Предпочтительный продукт<select aria-label="Предпочтительный продукт" name="product" defaultValue={r?.product??'UNKNOWN'}>{Object.entries(products).map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
    <label>Реестровый номер контракта<input name="contractReference" maxLength={160} defaultValue={r?.contractReference??''} placeholder="Если связан с заявкой"/></label>
    <label>Запрошенная сумма, ₽<input name="amount" type="number" min="0" defaultValue={r?.amount??''} placeholder="Не указана"/></label>
    <label>Срок, месяцев<input name="termMonths" type="number" min="1" max="600" step="1" defaultValue={r?.termMonths??''} placeholder="Не указан"/></label>
    <label>Когда требуется финансирование<select aria-label="Когда требуется финансирование" name="urgency" defaultValue={r?.urgency??'UNKNOWN'}>{Object.entries(urgencies).map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
    <label>Ставка сценария, % годовых<input name="annualRatePercent" type="number" min="0" max="1000" step="any" defaultValue={r?.annualRatePercent??''} placeholder="Без сценария"/></label>
   </fieldset>
   <details className="cv2-optional-params">
    <summary>Залог и группа компаний (опционально)</summary>
    <p className="pc-muted">Поля необязательны. Залог рассчитывает отдельный залоговый ориентир с дисконтом и потолком по DSCR. Данные группы компаний учитываются строго как ориентир со слов компании и не заменяют расчёт по основному ИНН.</p>
    <fieldset disabled={busy}>
     <label>Тип залога<select name="collateralAssetType" defaultValue={r?.collateralProfile?.assetType??''}><option value="">Без залога</option>{Object.entries(collateralTypes).map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
     <label>Рыночная стоимость залога, ₽<input name="collateralMarketValue" type="number" min="0" defaultValue={r?.collateralProfile?.marketValue??''} placeholder="Не указана"/></label>
     <label>Компаний в группе (шт.)<input name="groupEntityCount" type="number" min="1" step="1" defaultValue={r?.groupContext?.entityCount??''} placeholder="Не указано"/></label>
     <label>Совокупная выручка ГК, ₽/год<input name="groupRevenue" type="number" min="0" defaultValue={r?.groupContext?.totalGroupRevenue??''} placeholder="Ориентир со слов компании"/></label>
     <label>Совокупная EBITDA ГК, ₽/год<input name="groupEbitda" type="number" defaultValue={r?.groupContext?.totalGroupEbitda??''} placeholder="Ориентир со слов компании"/></label>
     <label>Долг других юрлиц ГК, ₽<input name="groupOtherDebt" type="number" min="0" defaultValue={r?.groupContext?.otherEntitiesDebt??''} placeholder="Ориентир со слов компании"/></label>
    </fieldset>
   </details>
   <p className="pc-muted">Пустые сумма, срок и ставка остаются неизвестными. Нулевая ставка означает явный беспроцентный сценарий; она не подставляется автоматически.</p>
   <button className="pc-primary" disabled={busy}>{busy?'Сохраняем…':'Сохранить параметры'}</button>
   {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </form>}
 </Panel>;
}
