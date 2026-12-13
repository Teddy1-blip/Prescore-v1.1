import { getRuntime } from '../../../../lib/platform/runtime';
import { requireApiUser } from '../../api-auth';

export const dynamic = 'force-dynamic';

const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
  Vary: 'Cookie, Authorization',
};

function adminJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

export type AdminClientCompanyRow = {
  ownerEmail: string;
  dossierId: string;
  analysisId: string;
  companyName: string;
  companyInn: string;
  sourceCount: number;
  applicationCount: number;
  latestApplicationStatus: string;
  periodFrom: string;
  periodTo: string;
  updatedAt: string;
};

export type AdminClientSummary = {
  email: string;
  role: string;
  tier: string;
  lastActiveAt: string;
  companyCount: number;
  applicationCount: number;
  companies: AdminClientCompanyRow[];
};

export type AdminBrokerApplicationRow = {
  id: string;
  analysisId: string;
  dossierId: string;
  ownerEmail: string;
  companyName: string;
  companyInn: string;
  product: string;
  amount: number;
  termMonths: number;
  contactChannel: string;
  contactValue: string;
  comment: string;
  attachedPackage: string;
  status: string;
  nextAction: string;
  createdAt: string;
  updatedAt: string;
};

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (!user) return adminJson({ error: 'Требуется вход' }, 401);
  if (!user.isAdmin) return adminJson({ error: 'Доступ только администратору' }, 403);

  const url = new URL(request.url);
  const search = (url.searchParams.get('search') ?? '').trim().toLowerCase();
  const filter = (url.searchParams.get('filter') ?? '').trim();

  try {
    const pool = getRuntime().DB.pool;

    const usersMap = new Map<string, { email: string; role: string; tier: string; lastActiveAt: string }>();

    try {
      const uRes = await pool.query(
        `SELECT lower(u.email) AS email,
                COALESCE(NULLIF(string_agg(DISTINCT pr.role, ','), ''), 'CLIENT') AS role,
                COALESCE(u."updatedAt"::text, u."createdAt"::text, '') AS last_active
         FROM "user" u
         LEFT JOIN platform_roles pr ON pr.user_id = u.id
         GROUP BY u.id, u.email, u."updatedAt", u."createdAt"
         ORDER BY last_active DESC LIMIT 500`,
      );
      for (const r of uRes.rows as Array<{ email?: string; role?: string; last_active?: string }>) {
        const email = String(r.email ?? '').trim().toLowerCase();
        if (!email) continue;
        usersMap.set(email, {
          email,
          role: String(r.role ?? 'CLIENT'),
          tier: 'FREE',
          lastActiveAt: String(r.last_active ?? ''),
        });
      }
    } catch { /* auth user table may not exist in isolated fixtures */ }

    const ensureUser = (email: string, activity = '') => {
      const norm = email.trim().toLowerCase();
      if (!norm) return null;
      const existing = usersMap.get(norm);
      if (existing) {
        if (activity && activity > existing.lastActiveAt) existing.lastActiveAt = activity;
        return existing;
      }
      const created = { email: norm, role: 'CLIENT', tier: 'FREE', lastActiveAt: activity };
      usersMap.set(norm, created);
      return created;
    };

    try {
      const subRes = await pool.query(
        `SELECT DISTINCT lower(owner_email) AS email
         FROM billing_subscriptions
         WHERE status = 'ACTIVE' AND access_until > CURRENT_TIMESTAMP`,
      );
      for (const r of subRes.rows as Array<{ email?: string }>) {
        const u = ensureUser(String(r.email ?? ''));
        if (u) u.tier = 'FULL';
      }
    } catch { /* billing_subscriptions optional */ }

    const companiesByKey = new Map<string, AdminClientCompanyRow>();

    try {
      const dRes = await pool.query(
        `SELECT d.id AS dossier_id,
                lower(d.owner_email) AS owner_email,
                d.company_inn AS company_inn,
                d.created_at AS created_at,
                (SELECT COUNT(*) FROM dossier_sources s WHERE s.dossier_id = d.id) AS source_count
         FROM company_dossiers d
         ORDER BY d.created_at DESC LIMIT 1000`,
      );
      for (const r of dRes.rows as Array<{
        dossier_id: string;
        owner_email: string;
        company_inn: string;
        created_at?: string;
        source_count?: number | string;
      }>) {
        const email = String(r.owner_email ?? '').trim().toLowerCase();
        const inn = String(r.company_inn ?? '').trim();
        if (!email || !inn) continue;
        ensureUser(email, String(r.created_at ?? ''));
        const key = `${email}:${inn}`;
        companiesByKey.set(key, {
          ownerEmail: email,
          dossierId: String(r.dossier_id),
          analysisId: '',
          companyName: `Компания ИНН ${inn}`,
          companyInn: inn,
          sourceCount: Number(r.source_count ?? 0),
          applicationCount: 0,
          latestApplicationStatus: '',
          periodFrom: '',
          periodTo: '',
          updatedAt: String(r.created_at ?? ''),
        });
      }
    } catch { /* company_dossiers optional */ }

    try {
      const aRes = await pool.query(
        `SELECT id,
                lower(owner_email) AS owner_email,
                company_name,
                company_inn,
                period_from,
                period_to,
                created_at
         FROM analyses
         WHERE archive_state = 'ACTIVE'
         ORDER BY created_at DESC LIMIT 1000`,
      );
      for (const r of aRes.rows as Array<{
        id: string;
        owner_email: string;
        company_name?: string;
        company_inn?: string;
        period_from?: string;
        period_to?: string;
        created_at?: string;
      }>) {
        const email = String(r.owner_email ?? '').trim().toLowerCase();
        const inn = String(r.company_inn ?? '').trim();
        if (!email) continue;
        ensureUser(email, String(r.created_at ?? ''));
        const key = `${email}:${inn || r.id}`;
        const existing = companiesByKey.get(key);
        const name = String(r.company_name ?? '').trim();
        if (existing) {
          if (!existing.analysisId) {
            existing.analysisId = String(r.id);
            existing.periodFrom = String(r.period_from ?? '');
            existing.periodTo = String(r.period_to ?? '');
          }
          if (name && (!existing.companyName || existing.companyName.startsWith('Компания ИНН '))) {
            existing.companyName = name;
          }
          if (String(r.created_at ?? '') > existing.updatedAt) {
            existing.updatedAt = String(r.created_at ?? '');
          }
        } else {
          companiesByKey.set(key, {
            ownerEmail: email,
            dossierId: '',
            analysisId: String(r.id),
            companyName: name || (inn ? `Компания ИНН ${inn}` : 'Компания'),
            companyInn: inn,
            sourceCount: 1,
            applicationCount: 0,
            latestApplicationStatus: '',
            periodFrom: String(r.period_from ?? ''),
            periodTo: String(r.period_to ?? ''),
            updatedAt: String(r.created_at ?? ''),
          });
        }
      }
    } catch { /* analyses optional */ }

    const applications: AdminBrokerApplicationRow[] = [];
    try {
      const dealsRes = await pool.query(
        `SELECT d.id,
                d.analysis_id,
                COALESCE(d.dossier_id, '') AS dossier_id,
                lower(COALESCE(d.owner_email, '')) AS owner_email,
                d.company_name,
                COALESCE(d.company_inn, a.company_inn, '') AS company_inn,
                d.product,
                d.amount,
                COALESCE(d.term_months, 0) AS term_months,
                COALESCE(d.contact_channel, '') AS contact_channel,
                COALESCE(d.contact_value, '') AS contact_value,
                COALESCE(d.comment, '') AS comment,
                COALESCE(d.attached_package, '') AS attached_package,
                d.status,
                d.next_action,
                d.created_at,
                d.updated_at
         FROM deals d
         LEFT JOIN analyses a ON a.id = d.analysis_id
         ORDER BY d.updated_at DESC LIMIT 300`,
      );
      for (const r of dealsRes.rows as Array<Record<string, unknown>>) {
        const email = String(r.owner_email ?? '').trim().toLowerCase();
        const inn = String(r.company_inn ?? '').trim();
        if (email) ensureUser(email, String(r.updated_at ?? r.created_at ?? ''));
        const appRow: AdminBrokerApplicationRow = {
          id: String(r.id ?? ''),
          analysisId: String(r.analysis_id ?? ''),
          dossierId: String(r.dossier_id ?? ''),
          ownerEmail: email,
          companyName: String(r.company_name ?? ''),
          companyInn: inn,
          product: String(r.product ?? ''),
          amount: Number(r.amount ?? 0),
          termMonths: Number(r.term_months ?? 0),
          contactChannel: String(r.contact_channel ?? ''),
          contactValue: String(r.contact_value ?? ''),
          comment: String(r.comment ?? ''),
          attachedPackage: String(r.attached_package ?? ''),
          status: String(r.status ?? ''),
          nextAction: String(r.next_action ?? ''),
          createdAt: String(r.created_at ?? ''),
          updatedAt: String(r.updated_at ?? ''),
        };
        applications.push(appRow);
        if (email && inn) {
          const company = companiesByKey.get(`${email}:${inn}`);
          if (company) {
            company.applicationCount += 1;
            if (!company.latestApplicationStatus) company.latestApplicationStatus = appRow.status;
          }
        }
      }
    } catch { /* deals table may not have migrated columns yet */ }

    const clients: AdminClientSummary[] = [...usersMap.values()]
      .map((u) => {
        const companies = [...companiesByKey.values()]
          .filter((c) => c.ownerEmail === u.email)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const applicationCount = applications.filter((a) => a.ownerEmail === u.email).length;
        return {
          ...u,
          companyCount: companies.length,
          applicationCount,
          companies,
        };
      })
      .filter((c) => {
        if (filter === 'with-applications' && c.applicationCount === 0) return false;
        if (!search) return true;
        if (c.email.includes(search)) return true;
        return c.companies.some(
          (co) => co.companyInn.toLowerCase().includes(search) || co.companyName.toLowerCase().includes(search),
        );
      })
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt) || a.email.localeCompare(b.email));

    const filteredApplications = search
      ? applications.filter(
          (a) =>
            a.ownerEmail.includes(search) ||
            a.companyInn.toLowerCase().includes(search) ||
            a.companyName.toLowerCase().includes(search) ||
            a.product.toLowerCase().includes(search),
        )
      : applications;

    return adminJson({
      clients,
      applications: filteredApplications,
      totals: {
        clients: clients.length,
        companies: clients.reduce((sum, c) => sum + c.companyCount, 0),
        applications: filteredApplications.length,
      },
    });
  } catch {
    return adminJson({ error: 'Не удалось загрузить список клиентов' }, 500);
  }
}
