import {logUploadFailure} from '../release/security.ts';
import {createHash} from 'node:crypto';
import {bureauReview} from './bureau-review.ts';
import type {QueryExecutor} from '../db/compatibility.ts';
import {recognizeLocalDocument,OCR_MAX_BYTES,type OcrPage,type OcrLayout} from '../document-poc/local-ocr.ts';
import {reviewFields} from '../document-poc/review-fields.ts';
import {documentStorage} from '../storage/documents.ts';
import type {PrivateSource} from './dossier-sources.ts';
import {autoFinancialFromReview} from './reviewed-financial.ts';
import {withDossierSources} from './dossier-bank.ts';
import type {AnalysisResult} from '../prescore.ts';

type Progress={layout:OcrLayout;through:number;total:number;pages:OcrPage[];warnings:string[];version:string};
export type OcrProgress=Progress;
const families={CREDIT_DOCUMENT:'CREDIT',COMMERCIAL_DOCUMENT:'COMMERCIAL',BFO_REVIEW:'BFO',BKI:'BKI'} as const;

// One bounded batch per request. A concurrent reviewer wins over OCR, and page text comes from storage.
export async function recognizeDossierBatch(db:QueryExecutor,owner:string,id:string,sourceId:string,layout:OcrLayout,requestId:string|null=null){
 const row=(await db.query(`SELECT s.source_type,s.payload,s.document_id,d.company_inn,f.storage_key,f.size_bytes FROM dossier_sources s
   JOIN company_dossiers d ON d.id=s.dossier_id JOIN client_documents f ON f.id=s.document_id AND f.owner_email=d.owner_email
   WHERE d.id=$1 AND d.owner_email=$2 AND s.source_id=$3`,[id,owner,sourceId])).rows[0];
 const family=row&&families[row.source_type as keyof typeof families];
 if(!row||!family)return {status:404,error:'Документ недоступен.'};
 const payload=row.payload as PrivateSource,previous=payload.ocr;
 if(family==='BKI'&&payload.bki)return {status:409,error:'Отчёт уже обработан.'};
 if(payload.review?.anchor==='paragraph')return {status:400,error:'Документ Word уже разобран по абзацам.'};
 if(Object.keys(payload.verified??{}).length)return {status:409,error:'В документе уже есть подтверждённые поля.'};
 if(previous&&previous.layout!==layout)return {status:409,error:'Продолжите в выбранной раскладке страниц.'};
 if(previous&&previous.through===previous.total)return {status:200,through:previous.through,total:previous.total};
 if(!row.storage_key||Number(row.size_bytes)>OCR_MAX_BYTES)return {status:413,error:'Файл превышает лимит локального OCR.'};
 const bytes=await documentStorage().get(String(row.storage_key));
 if(bytes.length!==Number(row.size_bytes))return {status:409,error:'Оригинал не прошёл проверку размера.'};
 if(payload.envelope.contentHash&&createHash('sha256').update(bytes).digest('hex')!==payload.envelope.contentHash)return {status:409,error:'Оригинал не совпадает с сохранённым источником.'};
 let batch;
 try{batch=await recognizeLocalDocument(bytes,{layout,bureau:family==='BKI',financial:family==='BFO',quality:'HIGH',forceRaster:family==='BFO',fromPage:(previous?.through??0)+1});}
 catch(error){
   const diagnosticId=logUploadFailure('DOSSIER_OCR',error,requestId);
   const reason=error instanceof Error?error.message:'';
   if(reason==='OCR_BUSY')return {status:429,diagnosticId,error:'Сервер распознавания занят.'};
   if(['OCR_BINARY_UNAVAILABLE','OCR_PROCESS_TIMEOUT'].includes(reason))return {status:503,diagnosticId,error:'Локальное распознавание временно недоступно.'};
   return {status:422,diagnosticId,error:'Не удалось распознать страницы этого документа.'};
 }
 const progress:Progress={layout,through:batch.processedTo,total:batch.pageCount,version:batch.version,
   pages:[...(previous?.pages??[]),...batch.pages],warnings:[...new Set([...(previous?.warnings??[]),...batch.warnings])]};
 const update:Partial<PrivateSource>={ocr:progress};
 let appliedSnapshot=false;
 if(progress.through===progress.total){
   update.review=family==='BKI'?bureauReview(progress.pages,payload,progress.warnings):
     reviewFields(sourceId,progress.pages,progress.total,family,layout,progress.warnings,progress.pages.flatMap(p=>p.tables??[]));
   if(family==='BFO'&&row.company_inn){
     const candidate:PrivateSource={...payload,ocr:progress,review:update.review};
     const snapshot=autoFinancialFromReview(candidate,String(row.company_inn));
     if(snapshot){
       update.snapshot=snapshot;
       update.envelope=snapshot.source;
       appliedSnapshot=true;
     }
   }
 }
 const saved=await db.query(`UPDATE dossier_sources SET payload=payload||$1::jsonb WHERE dossier_id=$2 AND source_id=$3
   AND coalesce((payload->'ocr'->>'through')::int,0)=$4 AND coalesce(payload->'verified','{}'::jsonb)='{}'::jsonb RETURNING source_id`,
   [JSON.stringify(update),id,sourceId,previous?.through??0]);
 if(saved.rows.length&&appliedSnapshot&&row.company_inn){
   const current=(await db.query("SELECT id,payload FROM analyses WHERE owner_email=$1 AND company_inn=$2 AND archive_state='ACTIVE' ORDER BY created_at DESC,id DESC LIMIT 1",[owner,row.company_inn])).rows[0];
   if(current){
     const mergedPayload:PrivateSource={...payload,...update};
     const analysis=JSON.parse(String(current.payload)) as AnalysisResult;
     const updated=withDossierSources(analysis,[{id:sourceId,kind:String(row.source_type),documentId:row.document_id?String(row.document_id):null,payload:mergedPayload}]);
     await db.query("UPDATE analyses SET payload=$1 WHERE owner_email=$2 AND id=$3",[JSON.stringify(updated),owner,current.id]);
   }
 }
 return saved.rows.length?{status:200,through:progress.through,total:progress.total,applied:appliedSnapshot}:{status:409,error:'Документ изменился. Обновите досье.'};
}
