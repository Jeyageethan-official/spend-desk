import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { ErrorBoundary } from '../ErrorBoundary';
import { stageClient } from './auth-stage';
import { resolveWorkspaceAccess } from './stage-release-access';
import { isProductionWorkspaceUrl, productionWorkspaceDestination } from './production-workspace';
import '../index.css';

const root = document.getElementById('root')!;

if (!isProductionWorkspaceUrl(new URL(location.href))) {
  root.textContent = 'This build is configured for the SpendDesk production site.';
} else {
  createRoot(root).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>);
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }
  if (import.meta.env.VITE_WORKSPACE_CANDIDATE === 'true') {
    try {
      observeWorkspaceEnrollment();
    } catch {
      // Continue on the existing entry when the production client is unavailable.
    }
  }
}

function observeWorkspaceEnrollment() {
  const client = stageClient();
  let currentOwner: string | undefined;
  let disposed = false;

  const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') currentOwner = undefined;
    if (!session || (event !== 'INITIAL_SESSION' && event !== 'SIGNED_IN')) return;
    const destination = productionWorkspaceDestination(new URL(location.href));
    if (!destination || currentOwner === session.user.id) return;
    const owner = session.user;
    currentOwner = owner.id;
    // Leave the Supabase auth callback before calling auth or functions again.
    window.setTimeout(() => void openVerifiedWorkspace(owner, destination), 0);
  });

  async function openVerifiedWorkspace(owner: { id: string; email?: string }, destination: URL) {
    const access = await resolveWorkspaceAccess(owner, true, async () => {
      const { data, error } = await client.functions.invoke('spenddesk-workspace-candidate', {
        body: { action: 'capabilities' },
      });
      if (error) throw error;
      return data;
    }, async () => {
      const { data, error } = await client.auth.getUser();
      return error ? null : data.user?.id ?? null;
    }, true);
    if (!disposed && currentOwner === owner.id && access === 'candidate' &&
        productionWorkspaceDestination(new URL(location.href))?.href === destination.href) {
      location.replace(destination.href);
    }
  }

  window.addEventListener('pagehide', () => {
    disposed = true;
    subscription.unsubscribe();
  }, { once: true });
}
