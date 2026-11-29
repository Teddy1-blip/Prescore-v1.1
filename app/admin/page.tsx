import { redirect } from 'next/navigation';
import { requireChatGPTUser } from '../chatgpt-auth';
import { AdminClientsHome } from './admin-clients';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function AdminPage() {
  const user = await requireChatGPTUser('/admin');
  if (!user.roles.includes('ADMIN')) redirect('/dashboard');
  return <AdminClientsHome />;
}
