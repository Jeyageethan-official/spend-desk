export const productionWorkspaceRoot = 'https://jeyageethan-official.github.io/spend-desk/';
export const productionSupabaseUrl = 'https://nlomzcogrzaejbwnhmjx.supabase.co';
export const productionSupabaseKey = 'sb_publishable_uuEEz0Pmx_1t9Z7_VHHJeQ_vgF5LHm2';

export function isProductionWorkspaceUrl(url: URL): boolean {
  const root = new URL(productionWorkspaceRoot);
  return url.origin === root.origin && url.pathname.startsWith(root.pathname);
}

export function productionWorkspaceDestination(url: URL): URL | null {
  if (!isProductionWorkspaceUrl(url) ||
      url.searchParams.get('workspace') === 'legacy' ||
      url.searchParams.get('type') === 'recovery' ||
      url.searchParams.has('code') ||
      url.searchParams.has('error') ||
      url.hash) return null;
  const destination = new URL('native-shell-preview.html?stage=auth&draft=1', productionWorkspaceRoot);
  const sheetsResult = url.searchParams.get('google_sheets');
  if (sheetsResult && ['connected', 'cancelled', 'error', 'reconnect_required'].includes(sheetsResult)) {
    destination.searchParams.set('route', 'integrations');
  }
  return destination;
}
