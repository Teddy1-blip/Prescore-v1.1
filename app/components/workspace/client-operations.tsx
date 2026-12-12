"use client";
import { ChangeEvent, DragEvent, ReactNode, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, BriefcaseBusiness, Gauge, MessageSquareText, Plus, Search, ShieldCheck, Trash2, UploadCloud, X } from "lucide-react";
import { type AnalysisResult } from "../../../lib/prescore";
import type {StatementScreeningResult} from "../../../lib/credit-engine/contracts/sources";
import ApplicationChat from "../../dashboard/application-chat";
import { useApplyApplication } from "./approved/live-shell";
export type StoredAnalysis = { historyPurpose?: 'WORK' | 'QA'; id: string; companyName: string; companyInn: string; createdAt?: string; periodFrom?: string; periodTo?: string; bankNames?: string[]; viewTier?: string; screeningResults?: StatementScreeningResult[] };

export function BrokerPermissions({analysisId}:{analysisId:string}){
 const [grants,setGrants]=useState<Array<{id:string;action:string;brokerEmail:string;expiresAt:string}>>([]),[email,setEmail]=useState(''),[purpose,setPurpose]=useState('DOSSIER'),[days,setDays]=useState(30),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const pending=useRef(false);
 useEffect(()=>{let active=true;fetch('/api/workspace?projection=broker-authorizations&analysisId='+encodeURIComponent(analysisId),{cache:'no-store'}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error||'Разрешения недоступны');if(active)setGrants(b.grants);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[analysisId]);
 async function save(grantId?:string){
  if(pending.current)return;pending.current=true;setBusy(true);setError('');
  try{const r=await fetch('/api/workspace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'broker-authorization',analysisId,operation:grantId?'revoke':'grant',grantId,brokerEmail:email,purpose,days,confirmed,requestId:crypto.randomUUID()})});const body=await r.json();if(!r.ok)throw Error(body.error||'Изменение не сохранено');
   setConfirmed(false);const fresh=await fetch('/api/workspace?projection=broker-authorizations&analysisId='+encodeURIComponent(analysisId),{cache:'no-store'});const data=await fresh.json();if(!fresh.ok)throw Error(data.error||'Обновите список разрешений');setGrants(data.grants);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить разрешение');}finally{pending.current=false;setBusy(false);}
 }
 return <section className="ps-card"><h2>Разрешения агенту</h2><p>Выберите подключённого агента по подтверждённой почте. Каждый вид разрешения подтверждается отдельно.</p>
 <fieldset disabled={busy} className="ps-form-grid"><label>Почта агента<input type="email" value={email} onChange={e=>{setEmail(e.target.value);setConfirmed(false);}}/></label><label>Вид разрешения<select value={purpose} onChange={e=>{setPurpose(e.target.value);setConfirmed(false);}}><option value="DOSSIER">Доступ к выбранному анализу</option><option value="REFERRAL">Партнёрская привязка новых заказов</option></select></label><label>Срок, дней<input type="number" min="1" max="365" value={days} onChange={e=>{setDays(Number(e.target.value));setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{purpose==='DOSSIER'?'Разрешаю читать этот анализ, отчёт, документы и AI-контекст, работать с заявками по нему. Это не назначает партнёрское вознаграждение.':'Подтверждаю агента для партнёрской привязки новых заказов моей компании. Это не открывает документы и не меняет существующие заказы.'}</label><button disabled={!email||!confirmed||busy} onClick={()=>void save()}>Подтвердить разрешение</button></fieldset>
 {error&&<p role="alert">{error}</p>}<ul>{grants.map(g=><li key={g.id}><strong>{g.brokerEmail}</strong> · {g.action==='GRANT_DOSSIER'?'Доступ к анализу':'Новые заказы'} · до {new Date(g.expiresAt).toLocaleDateString('ru-RU')} <button disabled={busy} onClick={()=>void save(g.id)}>Отозвать</button></li>)}</ul><p>Отзыв прекращает следующие обращения к серверу. Уже скачанные файлы отозвать невозможно. Сохранённая атрибуция заказов остаётся прежней.</p></section>;
}
const rubles = (n: number) => new Intl.NumberFormat("ru-RU", {maximumFractionDigits:0}).format(n) + " ₽";
const formatDate = (s: string) => s ? s.split("-").reverse().join(".") : "Не указан";
export type Deal = {
  id: string; analysisId: string; companyName: string; companyInn?: string; dossierId?: string;
  product: string; amount: number; termMonths?: number;
  contactChannel?: string; contactValue?: string; comment?: string; attachedPackage?: string;
  noCallsBrokerFlow?: boolean;
  status: string; owner: string; nextAction: string; bank?: string; applicationGroupId?: string;
  consentAt?: string; createdAt?: string; updatedAt?: string;
  statusHistory?: Array<{ id: string; fromStatus: string; toStatus: string; actorRole: string; publicComment: string; createdAt: string }>;
};

function PageHeading({ kicker, title, body, action }: { kicker: string; title: string; body: string; action?: ReactNode }) {
  return <div className="ps-heading"><div><span>{kicker}</span><h1>{title}</h1><p>{body}</p></div>{action}</div>;
}

type BankUpload = {fileName:string; base64:string;preview:string};
export type UploadReceipt={screeningResults?:StatementScreeningResult[];rejectedFiles?:string[]};
const screeningLabels:Record<string,string>={ACCEPTED:'Принят',DUPLICATE:'Дубликат',COMPANY_MISMATCH:'Другой ИНН',UNSUPPORTED:'Формат не поддерживается',UNRECOGNIZED:'Не распознан',INVALID:'Некорректный файл'};
export function ScreeningSummary({receipt,open=false}:{receipt:UploadReceipt;open?:boolean}){
 const rows=receipt.screeningResults??[],accepted=rows.filter(r=>r.status==='ACCEPTED'),rejected=rows.filter(r=>r.status!=='ACCEPTED');
 const fallback=(receipt.rejectedFiles??[]).filter(name=>!rows.some(r=>r.fileName===name));
 if(!rows.length&&!fallback.length)return null;
 const list=(items:StatementScreeningResult[])=>items.map((r,i)=><li key={i}><strong>{r.fileName}</strong><span>{screeningLabels[r.status]??'Статус не уточнён'}</span>{r.reason&&<p>{r.reason}</p>}{r.bankName&&<small>{r.bankName} · {formatDate(r.periodFrom??'')} — {formatDate(r.periodTo??'')}</small>}</li>);
 return <details className="ws-screening ws-section" open={open}><summary>Серверная проверка файлов</summary><p>В расчёт входят только файлы, принятые сервером.</p><div className="ws-screening-groups"><section data-screening="accepted"><h3>Приняты сервером: {accepted.length}</h3><ul>{list(accepted)}</ul></section><section data-screening="rejected"><h3>Исключены: {rejected.length+fallback.length}</h3><ul>{list(rejected)}{fallback.map((name,i)=><li key={i}>{name} — исключён сервером; подробная причина не опубликована.</li>)}</ul></section></div></details>;
}
export function AnalysisHistory({analyses,selectedId,select}:{analyses:StoredAnalysis[];selectedId:string;select:(id:string)=>void}){
 return <details className="ws-analysis-history ws-section"><summary>История анализов ({analyses.length})</summary><p>Сохранённые версии. Доступ и периоды указаны по данным сервера.</p>{analyses.map(a=><article key={a.id} aria-current={a.id===selectedId?'true':undefined}><div><strong>{a.companyName}</strong><p>ИНН {a.companyInn} · {formatDate(a.periodFrom??'')} — {formatDate(a.periodTo??'')}</p><small>Создан: {a.createdAt?new Date(a.createdAt).toLocaleString('ru-RU'):'Дата не указана'} · {a.viewTier==='FULL'?'Полный доступ':a.viewTier==='FREE'||a.viewTier==='BASIC'?'Базовый доступ':'Доступ не уточнён'}</small>{a.bankNames?.length?<p>{a.bankNames.join(' · ')}</p>:null}</div><button onClick={()=>select(a.id)} disabled={a.id===selectedId}>{a.id===selectedId?'Выбран':'Открыть'}</button></article>)}</details>;
}
function statementPreview(text:string) {
 const header=text.split(/^СекцияДокумент=/m,1)[0];
 const field=(name:string)=>header.match(new RegExp('^'+name+'=(.+)$','m'))?.[1].trim();
 const accounts=new Set([...header.matchAll(/^РасчСчет=(.+)$/gm)].map(m=>m[1].trim()));
 const range=[field('ДатаНачала'),field('ДатаКонца')].filter(Boolean).join(' — ');
 const bank=field('Отправитель');
 return [bank,range,accounts.size?'Счетов: '+accounts.size:''].filter(Boolean).join(' · ')||'Реквизиты уточнит сервер';
}
export function Analyze({onResult,dossierId}:{dossierId?:string;onResult:(result:AnalysisResult,receipt?:UploadReceipt)=>void|Promise<void>}){
 const input=useRef<HTMLInputElement>(null),pending=useRef(false),reading=useRef(false);
 const [statements,setStatements]=useState<BankUpload[]>([]),[processing,setProcessing]=useState(false),[adding,setAdding]=useState(false),[error,setError]=useState(''),[localRejected,setLocalRejected]=useState<Array<{fileName:string;reason:string}>>([]),[receipt,setReceipt]=useState<UploadReceipt>({});
 async function addFiles(files:File[]){
  if(pending.current||reading.current||!files.length)return;reading.current=true;setAdding(true);setError('');setReceipt({});
  const candidates:BankUpload[]=[],rejected:Array<{fileName:string;reason:string}>=[];
  try{for(const file of files){
   if(statements.length+candidates.length>=30){rejected.push({fileName:file.name,reason:'До 30 файлов в одном запросе.'});continue;}
   if(!/\.txt$/i.test(file.name)||file.size>15*1024*1024){rejected.push({fileName:file.name,reason:'В эту форму загружается TXT 1CClientBankExchange до 15 МБ. Выписки Excel (СберБизнес XLSX), ОСВ и БФО в PDF/Excel загружайте в разделе «Документы».'});continue;}
   try {
    const buffer=await file.arrayBuffer();
    const bytes=new Uint8Array(buffer), chunks:string[]=[];
    for(let i=0;i<bytes.length;i+=32768) chunks.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
    let text:string;
    try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);} catch {text=new TextDecoder('windows-1251').decode(bytes);}
    candidates.push({fileName:file.name,base64:btoa(chunks.join('')),preview:statementPreview(text)});
   } catch { rejected.push({fileName:file.name,reason:'Не удалось прочитать файл. Выберите его повторно.'}); }
  }setStatements(current=>[...current,...candidates]);setLocalRejected(rejected);}finally{reading.current=false;setAdding(false);if(input.current)input.current.value='';}
 }
 async function calculate(){
  if(pending.current||reading.current||!statements.length)return;pending.current=true;setProcessing(true);setError('');setReceipt({});
  try{const response=await fetch('/api/analysis',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dossierId,statements:statements.map(({fileName,base64})=>({fileName,base64}))})});const body=await response.json() as UploadReceipt&{analysis?:AnalysisResult;error?:string};setReceipt(body);
   if(!response.ok||!body.analysis)throw Error(body.error||'Серверный расчёт не выполнен');await onResult(body.analysis,body);
  }catch(e){setError(e instanceof TypeError?'Нет подтверждения сохранения. Проверьте историю анализов перед повторным запросом.':e instanceof Error?e.message:'Не удалось выполнить анализ');}
  finally{pending.current=false;setProcessing(false);}
 }
 return <><PageHeading kicker="БАНКОВСКИЕ ВЫПИСКИ" title="Загрузить банковские выписки" body="Выберите выписки одной компании за нужный период. Можно добавить несколько банков и счетов."/>
 <div className="pc-statement-upload"><section className="ps-card ps-upload-card"><div className="ps-dropzone" onDragOver={(e:DragEvent)=>e.preventDefault()} onDrop={(e:DragEvent)=>{e.preventDefault();void addFiles(Array.from(e.dataTransfer.files));}}>
 <input ref={input} multiple type="file" disabled={processing||adding} accept=".txt,text/plain" onChange={(e:ChangeEvent<HTMLInputElement>)=>void addFiles(Array.from(e.target.files??[]))}/>
 <UploadCloud/><h2>{processing?'Сервер проверяет и рассчитывает анализ…':adding?'Читаем файлы…':'Выберите банковские выписки'}</h2><p>TXT 1CClientBankExchange (UTF-8 или Windows-1251). До 30 файлов по 15 МБ.</p><button disabled={processing||adding} onClick={()=>input.current?.click()}>{statements.length?'Добавить ещё':'Выбрать файлы'}</button></div>
 {statements.length>0&&<div className="ps-statement-list"><div className="ps-statement-list-head"><strong>Готовы к отправке: {statements.length}</strong><button disabled={processing||adding} onClick={()=>{setStatements([]);setLocalRejected([]);setReceipt({});setError('');}}>Очистить</button></div><div className="pc-upload-queue">{statements.map((s,i)=><article key={i}><span><b>{s.fileName}</b><small>{s.preview}</small></span><button disabled={processing||adding} aria-label={'Удалить '+s.fileName} onClick={()=>setStatements(current=>current.filter((_,n)=>n!==i))}><Trash2/></button></article>)}</div><button className="ps-analyze-files-button" disabled={processing||adding} onClick={()=>void calculate()}><Gauge/>{processing?'Проверяем и рассчитываем…':'Рассчитать по выбранным файлам'}</button></div>}
 {localRejected.length>0&&<section role="status"><h3>Не отправлены на сервер</h3>{localRejected.map((r,i)=><p key={i}><strong>{r.fileName}</strong>: {r.reason}</p>)}</section>}
 <ScreeningSummary receipt={receipt} open/>{error&&<div className="ps-upload-error" role="alert"><AlertTriangle/><span><b>Нет подтверждённого результата</b><p>{error}</p><p>Ранее сохранённые анализы доступны в истории. Выбранные файлы сохранены в форме для проверки и повторной попытки.</p></span></div>}</section>
 </div></>;
}

function dealStatusTone(status: string): string {
  if (["Есть предложение", "Одобрена", "Выдана"].includes(status)) return "cv2-tag-positive";
  if (["Передана в банки", "Отправлена в банк", "На рассмотрении у финансового партнёра", "Предварительное решение", "В работе у поддержки"].includes(status)) return "cv2-tag-accent";
  if (["Отправлена", "Новая", "Подготовка документов"].includes(status)) return "cv2-tag-warning";
  return "cv2-tag-neutral";
}

const ADMIN_DEAL_STATUSES = [
  "Отправлена",
  "В работе у поддержки",
  "Передана в банки",
  "Есть предложение",
  "Закрыта",
] as const;

export function Crm({ deals, analyses, selected, addDeal, updateDeal, readOnly=false, adminMode=false, onApply }: { deals: Deal[]; analyses: StoredAnalysis[]; selected: StoredAnalysis | null; addDeal: (deal: Omit<Deal, "id">) => Promise<void>; updateDeal: (id: string, status: string) => Promise<void>; readOnly?:boolean; adminMode?:boolean; onApply?: (product?: string) => void }) {
  const applyFromShell = useApplyApplication();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chatDeal, setChatDeal] = useState<Deal | null>(null);
  const shown = deals.filter((deal) => `${deal.companyName} ${deal.product} ${deal.bank??""} ${deal.attachedPackage??""}`.toLowerCase().includes(query.toLowerCase()));
  const pending=useRef(new Set<string>()),[pendingIds,setPendingIds]=useState<string[]>([]),[actionError,setActionError]=useState('');
  async function cancel(id:string){if(pending.current.has(id)||!window.confirm('Отменить заявку?'))return;pending.current.add(id);setPendingIds([...pending.current]);setActionError('');try{await updateDeal(id,'Отменена клиентом');}catch(e){setActionError(e instanceof Error?e.message:'Не удалось отменить заявку');}finally{pending.current.delete(id);setPendingIds([...pending.current]);}}
  async function changeStatus(id:string,status:string){if(pending.current.has(id))return;pending.current.add(id);setPendingIds([...pending.current]);setActionError('');try{await updateDeal(id,status);}catch(e){setActionError(e instanceof Error?e.message:'Не удалось обновить статус');}finally{pending.current.delete(id);setPendingIds([...pending.current]);}}
  const total = deals.reduce((sum, deal) => sum + deal.amount, 0);
  const openForm = () => { const fn = onApply ?? applyFromShell; if (fn) fn(''); else setOpen(true); };
  return <><div className="pc-section-intro"><div><span>ЗАЯВКИ НА ФИНАНСИРОВАНИЕ</span><h2>Отправленные заявки без звонков</h2><p>Вся работа с банками-партнёрами ведётся письменно через поддержку. По каждой заявке фиксируются статус, прикреплённый пакет и история.</p></div>{!readOnly&&<button type="button" className="btn primary ps-primary-button" onClick={openForm}><Plus /> Подать заявку без звонков</button>}</div><div className="ps-crm-kpis"><span><small>ЗАЯВОК</small><b>{deals.length}</b></span><span><small>ЗАПРОШЕНО</small><b>{rubles(total)}</b></span><span><small>ПЕРЕДАНО В БАНКИ</small><b>{deals.filter((deal) => ["Передана в банки", "Отправлена в банк", "На рассмотрении у финансового партнёра", "Предварительное решение"].includes(deal.status)).length}</b></span><span><small>ЕСТЬ ПРЕДЛОЖЕНИЕ</small><b>{deals.filter((deal) => ["Есть предложение", "Одобрена"].includes(deal.status)).length}</b></span></div>{open&&!readOnly && <DealForm analyses={analyses} selected={selected} close={() => setOpen(false)} submit={async(deal) => { await addDeal(deal); setOpen(false); }} />}{actionError&&<p role="alert">{actionError}</p>}<section className="ps-card ps-crm-table"><div className="ps-crm-toolbar"><label><Search /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Продукт, компания, банк или пакет" /></label><span><ShieldCheck /> Без звонков · передача в банки только с вашим согласием</span></div>{shown.length ? <div className="ps-table-scroll"><table><thead><tr><th>Продукт и дата</th><th>Сумма и срок</th><th>Прикреплённый пакет</th><th>Письменная связь</th><th>Статус и история</th><th>Действия</th></tr></thead><tbody>{shown.map((deal) => <tr key={deal.id}><td><b>{deal.product}</b><small>{deal.companyName}{deal.companyInn ? ` · ИНН ${deal.companyInn}` : ''}</small><small>Создана: {deal.createdAt?new Date(deal.createdAt).toLocaleDateString('ru-RU'):'Дата не указана'}</small></td><td><strong>{rubles(deal.amount)}</strong>{deal.termMonths ? <small>Срок: {deal.termMonths} мес.</small> : null}{deal.bank ? <small>{deal.bank}</small> : null}</td><td><small>{deal.attachedPackage || 'Профиль компании и анализ Prescore'}</small>{deal.comment ? <small>{deal.comment}</small> : null}</td><td><b>{deal.contactChannel || 'Чат в кабинете'}</b>{deal.contactValue ? <small>{deal.contactValue}</small> : <small>{deal.nextAction}</small>}</td><td><span className={'cv2-tag ps-application-status ' + dealStatusTone(deal.status)}>{deal.status}</span>{adminMode&&<select aria-label="Сменить статус заявки" className="cv2-admin-status-select" value={ADMIN_DEAL_STATUSES.includes(deal.status as typeof ADMIN_DEAL_STATUSES[number])?deal.status:''} disabled={pendingIds.includes(deal.id)} onChange={e=>{if(e.target.value)void changeStatus(deal.id,e.target.value);}}><option value="" disabled>Сменить статус…</option>{ADMIN_DEAL_STATUSES.map(st=><option key={st} value={st}>{st}</option>)}</select>}<details className="ps-status-history"><summary>История · {deal.statusHistory?.length ?? 0}</summary>{deal.statusHistory?.map((item) => <p key={item.id}><b>{item.toStatus}</b><small>{new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.createdAt))} · {item.publicComment}</small></p>)}</details></td><td>{readOnly?<span>Режим просмотра</span>:<div className="ps-application-actions"><button type="button" className="ps-chat-open" onClick={() => setChatDeal(deal)}><MessageSquareText /> Чат</button>{!["Выдана", "Закрыта", "Отклонена", "Отменена клиентом"].includes(deal.status) && <button type="button" className="ps-cancel-application" disabled={pendingIds.includes(deal.id)} onClick={()=>void cancel(deal.id)}>Отменить</button>}</div>}</td></tr>)}</tbody></table></div> : <div className="ps-empty-crm"><BriefcaseBusiness /><h3>Заявок пока нет</h3><p>Отправьте заявку без звонков — поддержка прикрепит ваше досье и подберёт предложения банков письменно.</p>{!readOnly&&<button type="button" className="btn primary" onClick={openForm}>Подать заявку без звонков</button>}</div>}</section>{chatDeal&&!readOnly && <ApplicationChat key={chatDeal.id} applicationId={chatDeal.id} title={`${chatDeal.product} · ${chatDeal.bank || "поддержка Prescore"}`} companyInn={chatDeal.companyInn || selected?.companyInn || ""} analysisId={chatDeal.analysisId} role="client" close={() => setChatDeal(null)} />}</>;
}

export function DealForm({ analyses, selected, initialProduct, close, submit }: { analyses: StoredAnalysis[]; selected: StoredAnalysis | null; initialProduct?: string; close: () => void; submit: (deal: Omit<Deal, "id">) => Promise<void> }) {
  const [analysisId, setAnalysisId] = useState(selected?.id ?? analyses[0]?.id ?? "");
  const [product, setProduct] = useState(initialProduct || "Оборотная линия");
  const [bank, setBank] = useState("");
  const [amount, setAmount] = useState(0);
  const [nextAction, setNextAction] = useState("Собрать документы и выбрать 3 партнёров");
  const pending=useRef(false),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState('');
  async function save(){if(pending.current||!company)return;pending.current=true;setSaving(true);setSaveError('');try{await submit({analysisId:company.id,companyName:company.companyName,product,bank,amount,status:'Черновик',owner:'Клиент',nextAction:nextAction||'Выбрать банк и проверить документы'});}catch(e){setSaveError(e instanceof Error?e.message:'Заявка не сохранена. Повторите попытку.');}finally{pending.current=false;setSaving(false);}}
  const company = analyses.find((item) => item.id === analysisId) ?? selected;
  return <div className="ps-deal-form ps-card"><div><span><small>НОВАЯ ЗАЯВКА В БАНК</small><h2>Подготовить обращение</h2></span><button disabled={saving} onClick={close} aria-label="Закрыть форму заявки"><X /></button></div><fieldset disabled={saving} className="ps-form-grid"><label>Компания<select value={analysisId} onChange={(event) => setAnalysisId(event.target.value)}>{analyses.map((item) => <option key={item.id} value={item.id}>{item.companyName}</option>)}</select></label><label>Банк или партнёр<input value={bank} onChange={(event) => setBank(event.target.value)} placeholder="Можно выбрать позже" /></label><label>Продукт<select value={product} onChange={(event) => setProduct(event.target.value)}><option>Оборотная линия</option><option>Контрактный кредит</option><option>Овердрафт</option><option>Факторинг</option><option>Рефинансирование</option><option>Лизинг</option><option>Банковская гарантия</option></select></label><label>Сумма, ₽<input type="number" min="0" step="10000" value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></label><label>Следующее действие<input value={nextAction} onChange={(event) => setNextAction(event.target.value)} /></label></fieldset>{saveError&&<p role="alert">{saveError}</p>}<div className="ps-form-actions"><button disabled={saving} onClick={close}>Отмена</button><button disabled={!company||saving} onClick={()=>void save()}>{saving?"Сохраняем…":"Создать черновик"} <ArrowRight /></button></div><p className="ps-legal-line">Создание черновика не передаёт данные в банк. Перед отправкой потребуется отдельное согласие клиента.</p></div>;
}
