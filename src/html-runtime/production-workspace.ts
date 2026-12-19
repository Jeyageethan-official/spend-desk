export const productionWorkspaceRoot = 'https://jeyageethan-official.github.io/spend-desk/';
export const productionSupabaseUrl = 'https://nlomzcogrzaejbwnhmjx.supabase.co';
export const productionSupabaseKey = 'sb_publishable_uuEEz0Pmx_1t9Z7_VHHJeQ_vgF5LHm2';

export function isProductionWorkspaceUrl(url: URL): boolean {
  const root = new URL(productionWorkspaceRoot);
  return url.origin === root.origin && url.pathname.startsWith(root.pathname);
}

export function isCleanWorkspaceUrl(url:URL):boolean {
  const app=new URL('app/',productionWorkspaceRoot);
  return url.origin===app.origin&&[app.pathname,app.pathname.slice(0,-1),app.pathname+'index.html'].includes(url.pathname);
}

export function productionWorkspaceDestination(url: URL): URL | null {
  if (!isProductionWorkspaceUrl(url) ||
      url.searchParams.get('workspace') === 'legacy' ||
      url.searchParams.get('type') === 'recovery' ||
      url.searchParams.has('code') ||
      url.searchParams.has('error') ||
      url.hash) return null;
  const destination = new URL('app/', productionWorkspaceRoot);
  const sheetsResult = url.searchParams.get('google_sheets');
  if (sheetsResult && ['connected', 'cancelled', 'error', 'reconnect_required'].includes(sheetsResult)) {
    destination.searchParams.set('route', 'integrations');
    destination.searchParams.set('google_sheets', sheetsResult);
  }
  return destination;
}

/** Use the approved native sign-in on the actual production origin only. */
export function productionAuthenticationDestination(url: URL): URL | null {
  if (!isProductionWorkspaceUrl(url) || url.searchParams.get('workspace') === 'legacy') return null;
  const destination = new URL('authentication.html', productionWorkspaceRoot);
  destination.search = url.search;
  destination.searchParams.set('stage', 'auth');
  destination.searchParams.set('draft', '1');
  const hash = new URLSearchParams(url.hash.slice(1));
  destination.searchParams.set('page', url.searchParams.get('type') === 'recovery' || hash.get('type') === 'recovery' ? 'reset' : 'signin');
  destination.hash = url.hash;
  return destination;
}
