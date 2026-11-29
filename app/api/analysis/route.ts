import {randomUUID} from 'node:crypto';
import {documentStorage} from '../../../lib/storage/documents';
import {stagingOwnerWorkspace} from '../../../lib/platform/staging-access';
import {saveDossier,ownedDossier} from '../../../lib/workspace/dossier';
import {dossierSources} from '../../../lib/workspace/dossier-sources';
import {withDossierSources} from '../../../lib/workspace/dossier-bank';
import type { StatementScreeningResult } from "../../../lib/credit-engine/contracts/sources";
import {loadChecko,checkoKey,checkoState,validInn} from "../../../lib/external/checko-cache";
import {safeErrorText,logUploadFailure} from '../../../lib/release/security';
import {getRuntime} from "../../../lib/platform/runtime";
import { analysisForStorage, analyzeBankStatements, screenBankStatements, type StatementInput } from "../../../lib/prescore";
import { sha256Hex } from "../../../lib/credit-engine/source-foundation";
import { applyAnalysisControls, readControlState } from "../../../lib/admin-controls";
import { requireApiUser, resolveWorkspaceOwner, unauthorized } from "../api-auth";
import { analysisView, ensureFreeEntitlement, grantFullEntitlement, resolveAnalysisTier } from "../../../lib/entitlements";

const MAX_FILES = 30;
const MAX_SOURCE_LENGTH = 60 * 1024 * 1024;

export async function POST(request: Request) {
  const actor = await requireApiUser();
  if (!actor) return unauthorized();
  const { ownerEmail } = resolveWorkspaceOwner(request, actor);
  const user = { ...actor, email: ownerEmail };
  let stage='BANK_DECODE';
  try {
    const body = await request.json() as { dossierId?:string; statements?: Array<{fileName?:string;text?:string;base64?:string}> };
    const statements = Array.isArray(body.statements) ? body.statements : [];
    if (!statements.length || statements.length > MAX_FILES) return Response.json({ error: "Добавьте от 1 до 30 выписок" }, { status: 400 });
    const candidates: StatementInput[] = [];
    const originals = new Map<string, Uint8Array>();
    const keepOriginals = stagingOwnerWorkspace(user.email);
    const excluded = new Map<number, StatementScreeningResult>();
    let totalLength = 0;
    for (const [index, item] of statements.entries()) {
      const fileName = String(item?.fileName || `statement-${index+1}.txt`).slice(0,180);
      let text: string;
      let content: string | Uint8Array;
      if (typeof item?.base64 === "string") {
        if (!item.base64 || item.base64.length>20*1024*1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.base64)) {
          excluded.set(index,{fileName,status:"INVALID",reason:"Некорректный файл или превышен предел 15 МБ."});
          continue;
        }
        content = Buffer.from(item.base64,"base64");
        try { text = new TextDecoder("utf-8",{fatal:true}).decode(content); }
        catch { text = new TextDecoder("windows-1251").decode(content); }
      } else {
        text = typeof item?.text === "string" ? item.text : "";
        content = text;
      }
      totalLength += typeof content === "string" ? Buffer.byteLength(content,"utf8") : content.byteLength;
      if (totalLength>MAX_SOURCE_LENGTH) return Response.json({error:"Суммарный размер выписок превышает 60 МБ"}, {status:413});
      const contentHash = await sha256Hex(content);
      if (!/\.txt$/i.test(fileName)) {
        excluded.set(index,{fileName,status:"UNSUPPORTED",contentHash,sourceId:`statement:${contentHash}`,reason:"Банковский анализ принимает TXT 1CClientBankExchange в UTF-8 или Windows-1251."});
        continue;
      }
      if (keepOriginals && typeof content !== "string") originals.set(contentHash, content);
      candidates.push({fileName,text,fileHash:typeof content!=="string",contentHash,sourceId:`statement:${contentHash}`});
    }
    stage='BANK_SCREEN';
    const screened = screenBankStatements(candidates);
    const receipts = screened.screeningResults[Symbol.iterator]();
    const screeningResults = statements.map((_,i) => excluded.get(i) ?? receipts.next().value!);
    if (!screened.accepted.length) return Response.json({error:"Среди выбранных файлов нет пригодной выписки.", screeningResults}, {status:400});
    const safeStatements = screened.accepted;
    const rejectedFiles = [...screened.unrecognizedFiles,...Array.from(excluded.values(),r=>r.fileName)];
    stage='BANK_ANALYZE';
    let result = analyzeBankStatements(safeStatements, { screeningResults });
    stage='BANK_DATABASE';
    const env = getRuntime();
    type Statement = { bind: (...values: unknown[]) => Statement; run: () => Promise<unknown>; first: <T = unknown>() => Promise<T | null> };
    const db = env.DB as unknown as { prepare: (query: string) => Statement; batch: (statements: Statement[]) => Promise<Array<{ results: unknown[] }>> };
    await db.prepare(`CREATE TABLE IF NOT EXISTS analyses (
      id TEXT PRIMARY KEY, company_name TEXT NOT NULL, company_inn TEXT NOT NULL DEFAULT '', file_name TEXT NOT NULL,
      period_from TEXT NOT NULL, period_to TEXT NOT NULL, score INTEGER NOT NULL, grade TEXT NOT NULL,
      readiness TEXT NOT NULL, payload TEXT NOT NULL, owner_email TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).run();
    try { await db.prepare("ALTER TABLE analyses ADD COLUMN owner_email TEXT NOT NULL DEFAULT ''").run(); } catch { /* already migrated */ }
    if(body.dossierId){
        const selected=await ownedDossier(env.DB.pool,user.email,body.dossierId);
        if(!validInn(result.companyInn)||selected?.inn!==result.companyInn)return Response.json({error:'ИНН выписки не совпадает с выбранным досье.'},{status:409});
      }
    // Commit the external observation before the first read of the new decision.
    try {
      const acquired=validInn(result.companyInn)
        ? await loadChecko(env.DB,result.companyInn,{key:checkoKey(env),cacheOnly:false})
        : {status:'FAILED' as const};
      result.checkoAttempt=checkoState(acquired);
    } catch { result.checkoAttempt={status:'FAILED',fetchedAt:null}; }
    stage='BANK_SAVE';
    const company=validInn(result.companyInn)?await saveDossier(env.DB.pool,user.email,result.companyInn):null;
    const storedKeys:string[]=[];
    const tx=await env.DB.pool.connect();
    try{
      await tx.query('BEGIN');
      if(company){
        await tx.query('SELECT id FROM company_dossiers WHERE id=$1 AND owner_email=$2 FOR UPDATE',[company.id,user.email]);
        for (const source of result.sourceManifest?.bankStatements ?? []) {
          const bytes = source.contentHash && originals.get(source.contentHash);
          if (!bytes || source.companyInn !== company.inn) continue;
          const existing = await tx.query('SELECT document_id FROM dossier_sources WHERE dossier_id=$1 AND source_id=$2',[company.id,source.sourceId]);
          if (existing.rows[0]?.document_id) continue;
          const documentId = randomUUID();
          const {key} = await documentStorage().put(bytes,'text/plain');
          storedKeys.push(key);
          await tx.query(`INSERT INTO client_documents (id,company_inn,category,file_name,mime_type,size_bytes,content_base64,uploaded_by,owner_email,storage_key)
            VALUES ($1,$2,'BANK_STATEMENT',$3,'text/plain',$4,'',$5,$5,$6)`,[documentId,company.inn,source.fileName,bytes.length,user.email,key]);
          await tx.query(`INSERT INTO dossier_sources (dossier_id,source_id,source_type,payload,document_id)
            VALUES ($1,$2,'BANK_STATEMENT',$3,$4)
            ON CONFLICT (dossier_id,source_id) DO UPDATE SET document_id=EXCLUDED.document_id
            WHERE dossier_sources.document_id IS NULL`,[company.id,source.sourceId,JSON.stringify({envelope:source}),documentId]);
        }
        result=withDossierSources(result,await dossierSources(tx,user.email,company.id));
      }
      const stored=analysisForStorage(result);
      await tx.query(`INSERT INTO analyses (id, company_name, company_inn, file_name, period_from, period_to, score, grade, readiness, payload, owner_email, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[result.id,result.companyName,result.companyInn,result.fileName,result.periodFrom,result.periodTo,result.score,result.grade,result.readiness,JSON.stringify(stored),user.email,result.createdAt]);
      await tx.query('COMMIT');
    } catch (error) {
      await tx.query('ROLLBACK');
      for (const key of storedKeys) {
        const referenced = await tx.query('SELECT id FROM client_documents WHERE storage_key=$1',[key]);
        if (!referenced.rows.length) await documentStorage().delete(key);
      }
      throw error;
    } finally { tx.release(); }
    stage='BANK_ENTITLEMENT';
    await ensureFreeEntitlement(db, result.id, user.email, result.companyInn);
    try {
      const paid = await db.prepare(`SELECT id FROM payment_orders WHERE company_inn = ? AND user_email = ? AND status = 'Оплачен'
        AND (analysis_id = '' OR analysis_id = ?) ORDER BY created_at DESC LIMIT 1`)
        .bind(result.companyInn, user.email, result.id).first<{ id?: string }>();
      if (paid?.id) {
        await grantFullEntitlement(db, { analysisId: result.id, userEmail: user.email, companyInn: result.companyInn, orderId: paid.id, grantedBy: "PAID_ORDER" });
        await db.prepare("UPDATE payment_orders SET analysis_id = ?, updated_at = ? WHERE id = ? AND analysis_id = ''").bind(result.id, new Date().toISOString(), paid.id).run();
      }
    } catch { /* payment schema can be migrated later */ }
    stage='BANK_PROJECTION';
    const controls = await readControlState(db);
    const controlled = applyAnalysisControls(result, controls);
    const tier = await resolveAnalysisTier(db, { analysisId: result.id, userEmail: user.email, companyInn: result.companyInn, privileged: user.isAdmin });
    return Response.json({
      analysis: analysisView(controlled, tier),
      processedBy: "server",
      tier,
      rejectedFiles,
      screeningResults,
    });
  } catch (error) {
    const diagnosticId=logUploadFailure(stage,error,request.headers.get('x-request-id'));
    return Response.json({ error: safeErrorText(error, "Не удалось выполнить анализ"), diagnosticId }, { status: 400 });
  }
}
