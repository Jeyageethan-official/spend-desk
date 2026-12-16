import { QA_EMAIL, QA_ID } from './shared/qaGoogleOAuth.ts';

const actions = {
  status: [],
  sheets_setup: [],
  sheets_attachment: ['attached'],
  sheets_rename: ['title'],
  sheets_auto: ['enabled'],
  sheets_sync: ['expectedHash'],
  sheets_retry: ['expectedHash'],
  after_save: ['expectedHash'],
  sheets_premium_preflight: ['expectedHash'],
  sheets_premium_install: ['expectedHash'],
  sheets_premium_refresh: ['expectedHash'],
} as const;

export function managedSheetsOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && !url.hostname.includes('*') ? value : null;
  } catch {
    return null;
  }
}

export function managedSheetsOwner(value: unknown): { id: string; email: string } | null {
  if (!value || typeof value !== 'object') return null;
  const user = value as Record<string, unknown>;
  const id = user.id;
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (typeof id !== 'string' || id === QA_ID ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id) ||
      !email || email === QA_EMAIL || typeof user.email_confirmed_at !== 'string' ||
      !user.email_confirmed_at || user.is_anonymous === true) return null;
  return { id, email };
}

export function managedSheetsAction(value: Record<string, unknown>): boolean {
  const action = value.action;
  if (typeof action !== 'string' || !Object.hasOwn(actions, action)) return false;
  const fields: readonly string[] = actions[action as keyof typeof actions];
  return Object.keys(value).every(key => key === 'action' || fields.includes(key));
}

export function managedSheetsEnrollmentMatches(id: string, value: unknown): boolean {
  return Array.isArray(value) && value.length === 1 && value[0]?.user_id === id;
}
