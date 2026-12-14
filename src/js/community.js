import { getSupabase, currentUser } from './auth.js';
import { ApiError, api } from './api.js';
import { supabaseConfigured } from './config.js';
import { getState } from './state.js';
import { cacheGet, cacheSet, queueReport, queueVote, all, put } from './storage.js';
import { t } from './i18n.js';

export const REPORT_TYPES = [
  { id: 'accident', labelKey: 'report.accident', icon: 'warning', color: '#b3261e' },
  { id: 'road_closed', labelKey: 'report.roadClosed', icon: 'alert', color: '#8a3f2c' },
  { id: 'traffic', labelKey: 'report.traffic', icon: 'warning', color: '#b06a1a' },
  { id: 'waterlogging', labelKey: 'report.waterlogging', icon: 'info', color: '#1c64d9' },
  { id: 'damaged_road', labelKey: 'report.damagedRoad', icon: 'warning', color: '#565a63' },
  { id: 'construction', labelKey: 'report.construction', icon: 'flag', color: '#92710f' },
  { id: 'broken_vehicle', labelKey: 'report.brokenVehicle', icon: 'car', color: '#6b4a1f' },
  { id: 'checkpoint', labelKey: 'report.checkpoint', icon: 'shield', color: '#4c3b8f' },
  { id: 'transport_issue', labelKey: 'report.transportIssue', icon: 'bus', color: '#0f766e' },
  { id: 'unsafe_area', labelKey: 'report.unsafeArea', icon: 'alert', color: '#8a1f5c' },
  { id: 'other', labelKey: 'report.other', icon: 'flag', color: '#565a63' }
];

export const REPORT_TYPE_BY_LABEL = Object.fromEntries(REPORT_TYPES.map((type) => [t(type.labelKey), type.id]));

const STATUS_KEYS = {
  pending: 'community.statusPending',
  community_confirmed: 'community.statusCommunity',
  highly_confirmed: 'community.statusHighly',
  under_review: 'community.statusReview',
  resolved: 'community.statusResolved',
  expired: 'community.statusExpired'
};

export function reportTypeMeta(typeId) {
  return REPORT_TYPES.find((type) => type.id === typeId) || REPORT_TYPES[REPORT_TYPES.length - 1];
}

export function statusLabel(status) {
  return t(STATUS_KEYS[status] || 'community.statusPending');
}

export function deriveStatus(report, votes = {}) {
  const still = Number(votes.still_here || 0);
  const resolved = Number(votes.resolved || 0);
  const incorrect = Number(votes.incorrect || 0);
  const ageHours = report.createdAt ? (Date.now() - new Date(report.createdAt).getTime()) / 3600000 : 0;
  if (ageHours > 48 && still < 2) return 'expired';
  if (resolved > still && resolved >= 2) return 'resolved';
  if (incorrect >= 3 && still === 0) return 'under_review';
  if (still >= 8) return 'highly_confirmed';
  if (still >= 3) return 'community_confirmed';
  return 'pending';
}

function fromRow(row) {
  const votes = {
    still_here: row.still_here ?? row.votes?.still_here ?? 0,
    resolved: row.resolved ?? row.votes?.resolved ?? 0,
    incorrect: row.incorrect ?? row.votes?.incorrect ?? 0
  };
  const base = {
    id: row.id,
    type: row.report_type || row.type || 'other',
    description: row.description || '',
    lat: row.lat != null ? Number(row.lat) : null,
    lon: row.lon != null ? Number(row.lon) : null,
    createdAt: row.created_at || row.createdAt || null,
    userId: row.user_id || null,
    photoUrl: row.photo_url || null,
    status: row.status || deriveStatus({ createdAt: row.created_at }, votes)
  };
  return { ...base, votes, status: row.status || deriveStatus(base, votes) };
}

function backendReady() {
  return (supabaseConfigured || api.configured) && getState().online;
}

const LOCAL_CACHE = 'communityLocal';

async function localFeed() {
  return (await cacheGet(LOCAL_CACHE)) || [];
}

async function storeLocalFeed(rows) {
  await cacheSet(LOCAL_CACHE, rows);
}

/** Nearby community reports, cached for offline reading. */
export async function fetchReports({ lat, lon, limit = 30 } = {}) {
  let lastError = null;
  if (supabaseConfigured && getState().online) {
    const sb = getSupabase();
    const { data, error } = await sb
      .from('community_reports_with_counts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (!error && data) {
      const rows = data.map(fromRow);
      await storeLocalFeed(rows);
      return { rows, source: 'supabase' };
    }
    if (error) lastError = error.message;
  }
  if (api.configured && getState().online) {
    try {
      const query = new URLSearchParams();
      if (Number.isFinite(lat)) query.set('lat', String(lat));
      if (Number.isFinite(lon)) query.set('lon', String(lon));
      query.set('limit', String(limit));
      const payload = await api.community(`?${query.toString()}`);
      if (Array.isArray(payload?.reports)) {
        const rows = payload.reports.map(fromRow);
        await storeLocalFeed(rows);
        return { rows, source: 'api' };
      }
    } catch (err) {
      lastError = err?.message || lastError;
      if (!(err instanceof ApiError)) throw err;
    }
  }
  const local = await localFeed();
  const pending = await all('queue');
  const pendingRows = pending
    .filter((item) => item.state !== 'synced')
    .map((item) =>
      fromRow({
        id: item.id,
        report_type: item.payload.type,
        description: item.payload.description,
        lat: item.payload.lat,
        lon: item.payload.lon,
        created_at: item.createdAt,
        status: 'pending'
      })
    );
  const rows = [...pendingRows, ...local].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  // An empty feed is only "empty" when the backend actually answered. If every
  // source failed, say so instead of implying the area has no reports.
  const source = rows.length ? 'local' : lastError ? 'unavailable' : 'empty';
  return { rows, source, error: lastError };
}

/** Create a report; offline reports are queued locally. */
export async function createReport({ type, description, lat, lon, photo = null, createdAt = null }) {
  // A queued report keeps its original timestamp so the server-side duplicate
  // key (user + client_id) still matches after a retry.
  const at = createdAt && !Number.isNaN(Date.parse(createdAt)) ? createdAt : new Date().toISOString();
  const payload = {
    type,
    report_type: type,
    description: String(description || '').trim(),
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    createdAt: at,
    photo: photo || null
  };

  if (!backendReady()) {
    await queueReport(payload);
    return { queued: true, source: 'local' };
  }

  if (supabaseConfigured) {
    const sb = getSupabase();
    const user = await currentUser();
    if (!user) throw new Error(t('app.signInRequired'));
    let photoUrl = null;
    if (payload.photo) {
      try {
        const blob = await (await fetch(payload.photo)).blob();
        const path = `${user.id}/${payload.createdAt.replace(/[^0-9a-zA-Z]/g, '')}.jpg`;
        const { error: uploadError } = await sb.storage.from('report-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
        if (!uploadError) photoUrl = sb.storage.from('report-photos').getPublicUrl(path).data.publicUrl;
      } catch {
        photoUrl = null;
      }
    }
    const { data, error } = await sb
      .from('community_reports')
      .insert({
        client_id: payload.createdAt,
        user_id: user.id,
        report_type: type,
        description: payload.description,
        lat: payload.lat,
        lon: payload.lon,
        photo_url: photoUrl,
        status: 'pending'
      })
      .select('id')
      .single();
    if (error) {
      if (String(error.message).includes('duplicate')) return { queued: false, duplicate: true, source: 'supabase' };
      await queueReport(payload);
      return { queued: true, source: 'local', error: error.message };
    }
    return { queued: false, id: data.id, source: 'supabase' };
  }

  try {
    const result = await api.createReport(payload);
    return { queued: false, id: result?.report?.id || result?.id, source: 'api' };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'AUTH_REQUIRED') throw err;
    await queueReport(payload);
    return { queued: true, source: 'local', error: err.message };
  }
}

/** Vote on a report. One vote per user is enforced by the database. */
export async function voteReport(reportId, vote) {
  if (!['still_here', 'resolved', 'incorrect'].includes(vote)) throw new Error(t('error.invalid'));
  if (!backendReady()) {
    await queueVote({ reportId, vote });
    return { queued: true };
  }
  if (supabaseConfigured) {
    const sb = getSupabase();
    const user = await currentUser();
    if (!user) throw new Error(t('community.signInVote'));
    const { error } = await sb
      .from('report_votes')
      .upsert({ report_id: reportId, user_id: user.id, vote }, { onConflict: 'report_id,user_id' });
    if (error) throw new Error(error.message);
    return { queued: false };
  }
  try {
    await api.vote(reportId, vote);
    return { queued: false };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'AUTH_REQUIRED') throw err;
    await queueVote({ reportId, vote });
    return { queued: true };
  }
}

export async function cacheVote(reportId, vote) {
  return put('votes', { id: `${reportId}:${vote}`, kind: 'vote', payload: { reportId, vote }, state: 'pending', createdAt: new Date().toISOString() });
}
