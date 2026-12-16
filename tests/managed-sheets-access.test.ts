import assert from 'node:assert/strict';
import { test } from 'node:test';
import { managedSheetsAction, managedSheetsEnrollmentMatches, managedSheetsOrigin, managedSheetsOwner } from '../supabase/functions/spenddesk-qa-integrations/managed-sheets-access.ts';
import { QA_EMAIL, QA_ID } from '../supabase/functions/spenddesk-qa-integrations/shared/qaGoogleOAuth.ts';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const user = { id, email: ' Pilot@Example.invalid ', email_confirmed_at: '2026-12-16T00:00:00Z' };

test('managed Sheets requires an exact HTTPS origin', () => {
  assert.equal(managedSheetsOrigin('https://spenddesk.example.invalid'), 'https://spenddesk.example.invalid');
  for (const origin of [undefined, 'http://localhost:3000', 'https://*.example.invalid', 'https://example.invalid/', 'https://example.invalid?x=1']) {
    assert.equal(managedSheetsOrigin(origin), null);
  }
});

test('managed Sheets excludes the QA identity and binds enrollment to the verified owner', () => {
  const owner = managedSheetsOwner(user);
  assert.deepEqual(owner, { id, email: 'pilot@example.invalid' });
  for (const value of [
    { ...user, id: QA_ID },
    { ...user, email: QA_EMAIL },
    { ...user, email_confirmed_at: undefined },
    { ...user, is_anonymous: true },
    { ...user, id: id + '?foreign=true' },
  ]) {
    assert.equal(managedSheetsOwner(value), null);
  }
  assert.equal(managedSheetsEnrollmentMatches(id, [{ user_id: id }]), true);
  assert.equal(managedSheetsEnrollmentMatches(id, [{ user_id: QA_ID }]), false);
  assert.equal(managedSheetsEnrollmentMatches(id, []), false);
});

test('managed Sheets cannot accept a caller-selected account or workbook', () => {
  for (const request of [
    { action: 'sheets_sync', userId: QA_ID },
    { action: 'sheets_setup', spreadsheetId: 'other-workbook' },
    { action: 'google_disconnect' },
    { action: 'drive_download' },
    { action: 'telegram_auto', enabled: true },
    { action: 'save', expected: null, next: {} },
    { action: 'constructor' },
  ]) {
    assert.equal(managedSheetsAction(request), false);
  }
  assert.equal(managedSheetsAction({ action: 'sheets_sync', expectedHash: 'current-revision' }), true);
  assert.equal(managedSheetsAction({ action: 'status' }), true);
});
