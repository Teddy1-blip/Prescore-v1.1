import {documentAccessSQL, brokerApplicationSQL} from '../../../lib/auth/broker-authorizations';
import {documentStorage} from "../../../lib/storage/documents";
import {getRuntime} from "../../../lib/platform/runtime";
import { requireApiUser, unauthorized } from "../api-auth";

type PreparedStatement = {
  bind: (...values: unknown[]) => PreparedStatement;
  run: () => Promise<unknown>;
};

type RuntimeDatabase = {
  prepare: (query: string) => PreparedStatement;
  batch: (statements: PreparedStatement[]) => Promise<Array<{ results: unknown[] }>>;
};

async function database() {
  const env = getRuntime();
  return env.DB as unknown as RuntimeDatabase;
}

async function ensureSchema(db: RuntimeDatabase) {
  // Schema is managed by SQL migrations (lib/db/migrations/0001..0013).
  void db;
}

const MAX_BYTES = 1_250_000;
const PDF_MAX_BYTES = 16 * 1024 * 1024;

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorized();
  try {
    const url = new URL(request.url);
    const db = await database();
    await ensureSchema(db);
    const downloadId = url.searchParams.get("download")?.trim();
    if (downloadId) {
      const result = await db.batch([db.prepare(`SELECT d.file_name AS fileName, d.mime_type AS mimeType, d.content_base64 AS contentBase64, d.storage_key AS storageKey
        FROM client_documents d CROSS JOIN (SELECT ?::text AS email) actor
        WHERE d.id=? AND (?=1 OR ${documentAccessSQL('d','actor.email')}) LIMIT 1`).bind(user.email,downloadId,user.isAdmin?1:0)]);
      const file = (result[0]?.results as Array<{ fileName: string; mimeType: string; contentBase64: string; storageKey: string }> | undefined)?.[0];
      if (!file) return Response.json({ error: "Документ не найден" }, { status: 404 });
      const bytes = file.contentBase64 ? Uint8Array.from(atob(file.contentBase64), char => char.charCodeAt(0)) : await documentStorage().get(file.storageKey);
      return new Response(bytes, { headers: { "Content-Type": file.mimeType, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    }
    const inn = (url.searchParams.get("inn") || "").replace(/\D/g, "");
    const applicationId = url.searchParams.get("applicationId")?.trim() || "";
    if (!inn && !applicationId) return Response.json({ error: "Укажите ИНН или заявку" }, { status: 400 });
    const query = db.prepare(`SELECT d.id, d.company_inn AS companyInn, d.analysis_id AS analysisId, d.application_id AS applicationId,
      d.category, d.file_name AS fileName, d.mime_type AS mimeType, d.size_bytes AS sizeBytes, d.uploaded_by AS uploadedBy, d.status, d.created_at AS createdAt
      FROM client_documents d CROSS JOIN (SELECT ?::text AS email) actor
      WHERE ${applicationId?'d.application_id':'d.company_inn'}=? AND (?=1 OR ${documentAccessSQL('d','actor.email')}) ORDER BY d.created_at DESC`)
      .bind(user.email,applicationId||inn,user.isAdmin?1:0);
    const result = await db.batch([query]);
    return Response.json({ documents: result[0]?.results ?? [], maxBytes: MAX_BYTES, pdfMaxBytes: PDF_MAX_BYTES, storage: "Пилотное защищённое хранилище" });
  } catch {
    return Response.json({ error: "Не удалось загрузить документы. Попробуйте позже." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await requireApiUser();
  if (!user) return unauthorized();
  try {
    const body = await request.json() as { dossierId?: string; companyInn?: string; analysisId?: string; applicationId?: string; category?: string; fileName?: string; mimeType?: string; sizeBytes?: number; contentBase64?: string; uploadedBy?: string };
    const companyInn = String(body.companyInn || "").replace(/\D/g, "");
    const fileName = String(body.fileName || "").trim().slice(0, 240);
    const sizeBytes = Number(body.sizeBytes) || 0;
    const limit = /\.pdf$/i.test(fileName) ? PDF_MAX_BYTES : MAX_BYTES;
    const contentBase64 = String(body.contentBase64 || "");
    if (!/^(?:\d{10}|\d{12})$/.test(companyInn) || !fileName || sizeBytes <= 0 || sizeBytes > limit || !contentBase64) return Response.json({ error: `Файл должен быть до ${Math.round(limit / 1000)} КБ и привязан к корректному ИНН` }, { status: 400 });
    if (contentBase64.length > Math.ceil(limit * 4 / 3) + 16) return Response.json({ error: "Размер содержимого превышен" }, { status: 400 });
    const allowed = /\.(pdf|xlsx?|csv|txt|docx?)$/i;
    if (!allowed.test(fileName)) return Response.json({ error: "Допустимы PDF, Excel, CSV, TXT, DOC и DOCX" }, { status: 400 });
    const db = await database();
    await ensureSchema(db);
    const analysisId = String(body.analysisId || "");
    const applicationId = String(body.applicationId || "");
    const dossierId=typeof body.dossierId==='string'?body.dossierId:'';
    if(dossierId){
      const proof=db.prepare('SELECT id FROM company_dossiers WHERE id=? AND company_inn=? AND owner_email=?').bind(dossierId,companyInn,user.email);
      if(!(await db.batch([proof]))[0]?.results.length)return Response.json({error:'Досье недоступно.'},{status:404});
    }
    if (!analysisId && !applicationId && !dossierId && !user.isAdmin) return Response.json({error:"Укажите досье, анализ или заявку"},{status:400});
    // Every supplied relationship must belong to the same company and be accessible.
    if (analysisId) {
      const query = user.isAdmin
        ? db.prepare("SELECT id FROM analyses WHERE archive_state = 'ACTIVE' AND id = ? AND company_inn = ?").bind(analysisId, companyInn)
        : db.prepare("SELECT id FROM analyses WHERE archive_state = 'ACTIVE' AND id = ? AND company_inn = ? AND owner_email = ?").bind(analysisId, companyInn, user.email);
      if (!(await db.batch([query]))[0]?.results?.length) return Response.json({error:"Нет доступа к досье"},{status:403});
    }
    if (applicationId) {
      const query = db.prepare(`SELECT d.id FROM deals d JOIN analyses a ON a.id = d.analysis_id
        WHERE d.id = ? AND a.company_inn = ? AND a.archive_state='ACTIVE' AND ((d.owner_email = ? AND a.owner_email=d.owner_email) OR ? = 1)
        UNION SELECT ap.id FROM agent_applications ap JOIN agent_accounts u ON u.agent_code = ap.agent_code
        JOIN agent_leads l ON l.id = ap.lead_id AND l.agent_code = ap.agent_code CROSS JOIN (SELECT ?::text AS email) actor
        WHERE ap.id = ? AND l.company_inn = ? AND ((${brokerApplicationSQL('ap','actor.email')}) OR ? = 1) AND (ap.analysis_id='' OR EXISTS(SELECT 1 FROM analyses exact WHERE exact.id=ap.analysis_id AND exact.company_inn=l.company_inn))`)
        .bind(applicationId,companyInn,user.email,user.isAdmin?1:0,user.email,applicationId,companyInn,user.isAdmin?1:0);
      if (!(await db.batch([query]))[0]?.results?.length) return Response.json({error:"Нет доступа к досье"},{status:403});
    }
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const bytes = Buffer.from(contentBase64,"base64");
    if(bytes.length!==sizeBytes || bytes.length>limit) return Response.json({error:"Размер файла не совпадает с содержимым"},{status:400});
    const stored = await documentStorage().put(bytes,String(body.mimeType || "application/octet-stream"));
    const storageKey = stored.key;
    try { await db.prepare(`INSERT INTO client_documents (id, company_inn, analysis_id, application_id, category, file_name, mime_type, size_bytes, content_base64, uploaded_by, status, storage_key, owner_email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Загружен', ?, ?, ?)`)
      .bind(id, companyInn, analysisId, applicationId, String(body.category || "Прочее").slice(0, 80), fileName, String(body.mimeType || "application/octet-stream"), sizeBytes, "", user.email, storageKey, user.email, createdAt).run();
    } catch (error) { await documentStorage().delete(storageKey); throw error; }
    return Response.json({ document: { id, companyInn, analysisId: body.analysisId || "", applicationId: body.applicationId || "", category: body.category || "Прочее", fileName, mimeType: body.mimeType || "application/octet-stream", sizeBytes, uploadedBy: user.email, status: "Загружен", createdAt } }, { status: 201 });
  } catch {
    return Response.json({ error: "Не удалось сохранить документ. Повторите загрузку." }, { status: 500 });
  }
}
