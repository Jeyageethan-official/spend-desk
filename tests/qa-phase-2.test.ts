import assert from 'node:assert/strict';
import test from 'node:test';
import { dueLoanCount, phase2Message, reminderWindow, validBackupVersion, validManagedTitle } from '../supabase/functions/spenddesk-qa-integrations/phase-2';

test('reminders use the selected local day and reject invalid schedules', () => {
  const time = new Date('2026-12-15T18:45:00Z');
  assert.deepEqual(reminderWindow(time,'00:15','Asia/Colombo'),{day:'2026-12-16',due:true});
  assert.deepEqual(reminderWindow(time,'00:16','Asia/Colombo'),{day:'2026-12-16',due:false});
  assert.equal(reminderWindow(time,'24:00','Asia/Colombo'),null);
  assert.equal(reminderWindow(time,'09:00','unknown/zone'),null);
});
test('only pending due and overdue loans qualify', () => {
  assert.equal(dueLoanCount([
    {status:'pending',dueDate:'2026-12-15'}, {status:'pending',dueDate:'2026-12-16'},
    {status:'settled',dueDate:'2026-12-15'}, {status:'pending',dueDate:'2026-12-17'},
    {status:'pending'},
  ],'2026-12-16'),2);
});
test('backup and reminder messages contain no ledger balances, names, or amounts', () => {
  for(const tamil of [false,true]){
    for(const kind of ['backup_success','backup_failure','reminder'] as const){
      const result=phase2Message(kind,tamil,2);
      assert.match(result,/^<b>SpendDesk \| [^<]+<\/b>\n\n/);
      assert.doesNotMatch(result,/SpendDesk QA/);
      assert.doesNotMatch(result,/LKR|USD|Rs\.?|https?:/);
      assert.equal(result.includes('2'),kind==='reminder');
    }
  }
});
test('sheet names and backup history selectors are bounded', () => {
  assert.ok(validManagedTitle('QA mirror'));
  assert.equal(validManagedTitle(' '),false);
  assert.equal(validManagedTitle('line\nbreak'),false);
  assert.equal(validManagedTitle('x'.repeat(101)),false);
  assert.ok(validBackupVersion('061d0a5e-fb3f-4a1c-9458-cff6b6c329b2'));
  assert.equal(validBackupVersion('abc/drive/v3'),false);
});
