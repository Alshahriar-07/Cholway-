import { pendingItems, markSynced, markFailed, all, remove } from './storage.js';
import { createReport, voteReport } from './community.js';
import { setState, getState } from './state.js';
import { apiConfigured, supabaseConfigured } from './config.js';

let running = false;
let timer = null;
let lastResult = null;

export async function refreshPendingCount() {
  const { total } = await pendingItems();
  setState({ pendingSync: total });
  return total;
}

/** Push queued reports and votes to the backend when the connection returns. */
export async function syncNow() {
  if (running) return lastResult;
  if (!getState().online) {
    await refreshPendingCount();
    return { ok: false, reason: 'offline', synced: 0 };
  }
  if (!apiConfigured && !supabaseConfigured) {
    await refreshPendingCount();
    return { ok: false, reason: 'no-backend', synced: 0 };
  }
  running = true;
  let synced = 0;
  let failed = 0;
  try {
    const reports = (await all('queue')).filter((row) => row.state !== 'synced');
    for (const row of reports) {
      try {
        const result = await createReport(row.payload);
        if (result.queued) {
          await markFailed('queue', row.id, result.error || 'not-ready');
          failed += 1;
          break;
        }
        await markSynced('queue', row.id, result.id || null);
        synced += 1;
      } catch (err) {
        await markFailed('queue', row.id, err.message);
        failed += 1;
        if (err.code === 'AUTH_REQUIRED') break;
      }
    }

    const votes = await all('votes');
    for (const row of votes) {
      try {
        const result = await voteReport(row.payload.reportId, row.payload.vote);
        if (result.queued) {
          await markFailed('votes', row.id, 'queued');
          failed += 1;
          break;
        }
        await remove('votes', row.id);
        synced += 1;
      } catch (err) {
        await markFailed('votes', row.id, err.message);
        failed += 1;
        if (err.code === 'AUTH_REQUIRED') break;
      }
    }
    lastResult = { ok: failed === 0, synced, failed };
    return lastResult;
  } finally {
    running = false;
    await refreshPendingCount();
  }
}

function onOnline() {
  setState({ online: true });
  document.getElementById('connBadge')?.setAttribute('hidden', '');
  syncNow();
}

function onOffline() {
  setState({ online: false });
  document.getElementById('connBadge')?.removeAttribute('hidden');
}

export function startSync() {
  stopSync();
  timer = setInterval(() => {
    if (getState().online) syncNow();
  }, 60000);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  refreshPendingCount();
}

export function stopSync() {
  if (timer) clearInterval(timer);
  timer = null;
  window.removeEventListener('online', onOnline);
  window.removeEventListener('offline', onOffline);
}
