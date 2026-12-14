import { fetchReports, voteReport, reportTypeMeta, statusLabel, cacheVote } from '../community.js';
import { icon, esc, toast, relativeTime, emptyState, notice, skeletonRows } from '../ui.js';
import { navigate } from '../router.js';
import { getState } from '../state.js';
import { lastPosition } from '../map.js';
import { t } from '../i18n.js';

const voted = new Set();

function reportHtml(row) {
  const meta = reportTypeMeta(row.type);
  const votes = row.votes || {};
  const still = Number(votes.still_here || 0);
  const resolved = Number(votes.resolved || 0);
  const incorrect = Number(votes.incorrect || 0);
  const status = row.status || 'pending';
  return `<article class="incident" data-report="${esc(row.id)}">
    <div class="incident-head">
      <span class="incident-dot" style="background:${esc(meta.color)}1a;color:${esc(meta.color)}">${icon(meta.icon, '', 16)}</span>
      <div class="grow">
        <div class="incident-kind">${esc(t(meta.labelKey))}</div>
        <div class="incident-time">${esc(relativeTime(row.createdAt))}</div>
      </div>
      <span class="tag ${status === 'resolved' ? 'ok' : status === 'pending' ? '' : 'warn'}">${esc(statusLabel(status))}</span>
    </div>
    ${row.description ? `<p class="incident-body">${esc(row.description)}</p>` : ''}
    <div class="incident-confirm">${esc(still ? t('community.confirmedBy', { n: still }) : t('community.noConfirmations'))} · ${esc(t('community.voteHint'))}</div>
    <div class="votes" role="group" aria-label="Confirm this report">
      <button type="button" data-vote="still_here" data-id="${esc(row.id)}" class="${voted.has(`${row.id}:still_here`) ? 'voted' : ''}" ${voted.size ? '' : ''}>
        ${esc(t('community.stillHere'))} (${still})
      </button>
      <button type="button" data-vote="resolved" data-id="${esc(row.id)}" class="${voted.has(`${row.id}:resolved`) ? 'voted' : ''}">
        ${esc(t('community.resolved'))} (${resolved})
      </button>
      <button type="button" data-vote="incorrect" data-id="${esc(row.id)}" class="${voted.has(`${row.id}:incorrect`) ? 'voted' : ''}">
        ${esc(t('community.incorrect'))} (${incorrect})
      </button>
    </div>
  </article>`;
}

export async function render(view) {
  const position = lastPosition();
  view.innerHTML = `<div class="page" aria-label="${esc(t('community.title'))}">
    <div class="page-head">
      <h1 class="page-title">${esc(t('community.title'))}</h1>
      <span class="spacer"></span>
      <button type="button" class="btn btn-primary btn-sm" id="newReport">${icon('plus')} ${esc(t('community.newReport'))}</button>
    </div>
    <div id="feed" class="mt-sm">${skeletonRows(3)}</div>
  </div>`;

  view.querySelector('#newReport').addEventListener('click', () => navigate('report'));

  const feed = view.querySelector('#feed');
  let rows = [];

  async function load() {
    try {
      const result = await fetchReports({ lat: position?.lat, lon: position?.lon, limit: 40 });
      rows = result.rows || [];
      paint(result);
    } catch (err) {
      feed.innerHTML = notice(esc(err.message || t('community.loadError')), 'error');
    }
  }

  function paint(result) {
    if (!rows.length) {
      if (result?.source === 'unavailable') {
        feed.innerHTML = notice(esc(t('community.loadError')), 'warn', 'offline');
        if (result.error) feed.insertAdjacentHTML('beforeend', `<p class="hint-line">${esc(result.error)}</p>`);
        return;
      }
      feed.innerHTML = emptyState(t('community.emptyTitle'), t('community.emptyHint'), 'flag');
      feed.insertAdjacentHTML('afterbegin', `<p class="hint-line">${esc(t('community.info'))}</p>`);
      return;
    }
    feed.innerHTML = `<div class="list">${rows.map(reportHtml).join('')}</div>
      <p class="hint-line">${esc(t('community.info'))}</p>`;
    if (result?.source === 'local') {
      feed.insertAdjacentHTML('afterbegin', notice(esc(t('community.offlineNotice', { n: getState().pendingSync })), 'warn', 'offline'));
    }
    feed.querySelectorAll('[data-vote]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = button.dataset.id;
        const vote = button.dataset.vote;
        button.disabled = true;
        try {
          const resultVote = await voteReport(id, vote);
          voted.add(`${id}:${vote}`);
          toast(resultVote.queued ? t('community.voteQueued') : t('community.voteSaved'), 'good');
          await load();
        } catch (err) {
          button.disabled = false;
          if (err.message === t('community.signInVote')) {
            toast(err.message, 'bad');
            navigate('auth');
            return;
          }
          await cacheVote(id, vote);
          toast(t('community.voteFailed'), 'bad');
        }
      });
    });
  }

  await load();
}
