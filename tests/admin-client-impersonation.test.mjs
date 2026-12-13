import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_CLIENT_HEADER, resolveWorkspaceOwner } from '../app/api/api-auth.ts';
import { createWorkspaceRuntime } from './fixtures/workspace-runtime.mjs';
import { statementFixture } from './fixtures/block1-statements.mjs';

test('resolveWorkspaceOwner strictly isolates non-admin users and allows admin client impersonation', () => {
  const reqWithHeader = new Request('https://prescore.test/api/workspace', {
    headers: { [ADMIN_CLIENT_HEADER]: 'victim@company.test' },
  });
  const reqWithQuery = new Request('https://prescore.test/api/workspace?asClient=victim@company.test');
  const reqPlain = new Request('https://prescore.test/api/workspace');

  // Non-admin can NEVER impersonate another user via header or query
  assert.deepEqual(
    resolveWorkspaceOwner(reqWithHeader, { email: 'attacker@user.test', isAdmin: false }),
    { ownerEmail: 'attacker@user.test', actingAsClient: false },
  );
  assert.deepEqual(
    resolveWorkspaceOwner(reqWithQuery, { email: 'attacker@user.test', isAdmin: false }),
    { ownerEmail: 'attacker@user.test', actingAsClient: false },
  );

  // Admin without explicit target uses own email
  assert.deepEqual(
    resolveWorkspaceOwner(reqPlain, { email: 'admin@prescore.test', isAdmin: true }),
    { ownerEmail: 'admin@prescore.test', actingAsClient: false },
  );

  // Admin with explicit header or query resolves target client email
  assert.deepEqual(
    resolveWorkspaceOwner(reqWithHeader, { email: 'admin@prescore.test', isAdmin: true }),
    { ownerEmail: 'victim@company.test', actingAsClient: true },
  );
  assert.deepEqual(
    resolveWorkspaceOwner(reqWithQuery, { email: 'admin@prescore.test', isAdmin: true }),
    { ownerEmail: 'victim@company.test', actingAsClient: true },
  );
});

test('/api/admin/clients and admin broker status PATCH enforce ADMIN role and client isolation', async () => {
  const rt = await createWorkspaceRuntime();
  const json = (body) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  try {
    const a = (
      await (
        await rt.request('/api/analysis', json({ statements: [{ fileName: 'synthetic.txt', text: statementFixture() }] }))
      ).json()
    ).analysis;

    // Create a broker deal as owner
    const dealId = 'broker-deal-1';
    const created = await rt.request(
      '/api/workspace',
      json({
        type: 'deal',
        deal: {
          id: dealId,
          analysisId: a.id,
          companyName: a.companyName,
          product: 'Оборотный кредит',
          amount: 5000000,
          termMonths: 12,
          contactChannel: 'Telegram',
          contactValue: '@owner',
          consentAt: new Date().toISOString(),
          noCallsBrokerFlow: true,
        },
      }),
    );
    assert.equal(created.status, 201);

    // /api/admin/clients: 401 unauthenticated, 403 non-admin, 200 admin
    assert.equal((await rt.request('/api/admin/clients', {}, null)).status, 401);
    assert.equal((await rt.request('/api/admin/clients', {}, rt.owner)).status, 403);
    const listRes = await rt.request('/api/admin/clients', {}, rt.admin);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.ok(listBody.clients.some((c) => c.email === rt.owner.email));
    assert.ok(listBody.applications.some((app) => app.id === dealId && app.status === 'Отправлена'));

    // Non-admin cannot impersonate owner via header on /api/workspace
    const strangerAttempt = await rt.request(
      '/api/workspace',
      { headers: { [ADMIN_CLIENT_HEADER]: rt.owner.email } },
      rt.stranger,
    );
    assert.equal(strangerAttempt.status, 200);
    const strangerBody = await strangerAttempt.json();
    assert.equal(strangerBody.analyses.length, 0);

    // Admin WITH header sees owner's workspace
    const adminAsOwner = await rt.request(
      '/api/workspace',
      { headers: { [ADMIN_CLIENT_HEADER]: rt.owner.email } },
      rt.admin,
    );
    assert.equal(adminAsOwner.status, 200);
    const adminBody = await adminAsOwner.json();
    assert.ok(adminBody.analyses.some((x) => x.id === a.id));

    // Non-admin cannot change broker status to 'В работе у поддержки'
    const clientPatch = await rt.request(
      '/api/workspace',
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: dealId, status: 'В работе у поддержки' }),
      },
      rt.owner,
    );
    assert.equal(clientPatch.status, 403);

    // Admin CAN update broker status
    const adminPatch = await rt.request(
      '/api/workspace',
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', [ADMIN_CLIENT_HEADER]: rt.owner.email },
        body: JSON.stringify({ id: dealId, status: 'Передана в банки', comment: 'Отправлено в 3 банка' }),
      },
      rt.admin,
    );
    assert.equal(adminPatch.status, 200);
    const ownerAfter = await (await rt.request('/api/workspace', {}, rt.owner)).json();
    assert.equal(ownerAfter.deals.find((d) => d.id === dealId)?.status, 'Передана в банки');
  } finally {
    await rt.close();
  }
});
