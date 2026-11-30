import { redirect } from 'next/navigation';
import { requireChatGPTUser } from '../../chatgpt-auth';
import { AdminClientWorkspace } from '../admin-clients';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function AdminClientPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  const user = await requireChatGPTUser('/admin');
  if (!user.roles.includes('ADMIN')) redirect('/dashboard');
  const params = await searchParams;
  const clientEmail = (params.client ?? '').trim().toLowerCase();
  if (!clientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) {
    redirect('/admin');
  }
  return <AdminClientWorkspace clientEmail={clientEmail} />;
}
