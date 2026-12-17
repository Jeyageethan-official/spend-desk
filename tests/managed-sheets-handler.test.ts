import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const origin = 'https://spenddesk.example.invalid';
const ownerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ownerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('managed Sheets handler isolates workbook status across verified accounts', async () => {
  const bundle = await build({
    entryPoints: ['supabase/functions/spenddesk-qa-integrations/handler.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    plugins: [{
      name: 'managed-sheets-provider-fixtures',
      setup(builder) {
        builder.onResolve({ filter: /googleSheetsSecure\.ts$/ }, () => ({ path: 'provider', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: `
            export const getConfig = () => ({});
            export const getQAGoogleConfig = () => { throw Error('QA credentials cannot be used'); };
            export const adminClient = () => ({});
            export const googleAccessToken = () => { throw Error('Status cannot request a Google token'); };
            export const withSecureDatabase = (_, run) => run({
              queryObject(parts, owner) {
                const query = parts.join('?');
                if (!['${ownerA}', '${ownerB}'].includes(owner)) throw Error('Unverified account');
                if (query.includes('private.google_sheets_connections')) return { rows: [{ status: 'connected' }] };
                if (query.includes('private.spenddesk_qa_delivery_events')) return { rows: [] };
                if (query.includes('private.spenddesk_qa_delivery')) {
                  const resource_id = owner === '${ownerA}' ? 'workbook-for-owner-a' : 'workbook-for-owner-b';
                  return { rows: [{ resource_id, state: 'ready' }] };
                }
                throw Error('Unexpected database operation');
              },
            });
          `,
        }));
      },
    }],
  });
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64');
  const previousDeno = Reflect.get(globalThis, 'Deno');
  const previousFetch = globalThis.fetch;
  const env = new Map([
    ['SUPABASE_URL', 'https://supabase.example.invalid'],
    ['SUPABASE_ANON_KEY', 'fixture-key'],
    ['SPENDDESK_MANAGED_SHEETS_ORIGIN', origin],
    ['SPENDDESK_MANAGED_SHEETS_ENABLED', 'true'],
  ]);
  let requestCount = 0;
  Reflect.set(globalThis, 'Deno', { env: { get: (name: string) => env.get(name) } });
  globalThis.fetch = async (input, init) => {
    requestCount++;
    const target = new URL(String(input));
    assert.equal(target.origin, 'https://supabase.example.invalid');
    const auth = new Headers(init?.headers).get('authorization');
    const id = auth === 'Bearer owner-a' ? ownerA : ownerB;
    if (target.pathname === '/auth/v1/user') {
      return Response.json({ id, email: 'fixture@example.invalid', email_confirmed_at: '2026-12-16' });
    }
    assert.equal(target.pathname, '/rest/v1/spenddesk_validated_accounts');
    assert.equal(target.searchParams.get('user_id'), 'eq.' + id);
    return Response.json([{ user_id: auth === 'Bearer wrong-owner' ? ownerA : id }]);
  };

  try {
    const { handleIntegrations } = await import(moduleUrl);
    const call = (authorization: string | null, body: unknown = { action: 'status' }, requestOrigin = origin) =>
      handleIntegrations(new Request(origin, {
        method: 'POST',
        headers: { Origin: requestOrigin, ...(authorization ? { Authorization: authorization } : {}) },
        body: JSON.stringify(body),
      }), 'managed-sheets');

    assert.equal((await call(null)).status, 401);
    assert.equal((await call('Bearer owner-a', { action: 'status' }, 'https://other.example.invalid')).status, 403);
    env.delete('SPENDDESK_MANAGED_SHEETS_ENABLED');
    assert.equal((await call('Bearer owner-a')).status, 503);
    assert.equal(requestCount, 0);
    env.set('SPENDDESK_MANAGED_SHEETS_ENABLED', 'true');

    assert.equal((await call('Bearer wrong-owner')).status, 403);
    assert.equal((await call('Bearer owner-a', { action: 'status', spreadsheetId: 'workbook-for-owner-b' })).status, 400);
    assert.equal((await call('Bearer owner-a', { action: 'drive_download' })).status, 400);
    for (const [authorization, workbook] of [
      ['Bearer owner-a', 'workbook-for-owner-a'],
      ['Bearer owner-b', 'workbook-for-owner-b'],
    ]) {
      const response = await call(authorization);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.sheets.url, 'https://docs.google.com/spreadsheets/d/' + workbook + '/edit');
      assert.deepEqual(result.drive.versions, []);
      assert.equal(result.telegram.linked, false);
    }
  } finally {
    Reflect.set(globalThis, 'Deno', previousDeno);
    globalThis.fetch = previousFetch;
  }
});
