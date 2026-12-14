/**
 * Draggable bottom sheet with three snap points: collapsed, half, full.
 * Collapsed is the default so the map stays the main surface.
 * The grip handles pointer drag; the content scrolls only when expanded.
 */
const ORDER = ['collapsed', 'half', 'full'];
let cleanupActive = null;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createSheet(sheet, { initial = 'collapsed', onChange } = {}) {
  const grip = sheet?.querySelector('[data-sheet-grip]');
  const body = sheet?.querySelector('[data-sheet-body]');
  const parent = sheet?.parentElement;
  if (!sheet || !grip) return null;

  cleanupActive?.();
  cleanupActive = null;

  let state = initial;
  let metrics = null;
  let drag = null;
  let suppressClick = false;

  function measure() {
    const vh = parent?.clientHeight || window.innerHeight;
    const full = Math.max(200, vh - 10);
    const collapsed = Math.min(Math.round(grip.offsetHeight) + 2, Math.round(vh * 0.5));
    const half = Math.min(full, Math.max(collapsed + 110, Math.round(vh * 0.46)));
    metrics = { vh, collapsed, half, full };
    return metrics;
  }

  function heightOf(name) {
    return measure()[name];
  }

  function setHeight(px) {
    const value = Math.round(px);
    sheet.style.height = `${value}px`;
    document.documentElement.style.setProperty('--sheet-h', `${value}px`);
  }

  function apply(next, { animate = true } = {}) {
    state = next;
    sheet.dataset.state = next;
    sheet.classList.toggle('is-dragging', !animate);
    setHeight(heightOf(next));
    if (body) body.style.overflowY = next === 'collapsed' ? 'hidden' : 'auto';
    grip.setAttribute('aria-expanded', String(next !== 'collapsed'));
    onChange?.(next);
  }

  function nextState(from, direction) {
    const index = Math.max(0, ORDER.indexOf(from));
    return ORDER[clamp(index + direction, 0, ORDER.length - 1)];
  }

  function finishDrag(event) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const wasDrag = drag.moved;
    const from = drag.from;
    const current = sheet.getBoundingClientRect().height;
    const velocity = drag.velocity;
    drag = null;
    if (grip.hasPointerCapture?.(event?.pointerId)) {
      try {
        grip.releasePointerCapture(event.pointerId);
      } catch {
        /* pointer already released */
      }
    }
    if (!wasDrag) return;
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 60);
    const projected = current + velocity * 140;
    const candidates = ORDER.map((name) => ({ name, height: heightOf(name) }));
    let target = candidates.reduce((best, item) =>
      Math.abs(item.height - projected) < Math.abs(best.height - projected) ? item : best
    ).name;
    if (target === from && Math.abs(velocity) > 0.9) target = nextState(from, velocity > 0 ? 1 : -1);
    apply(target);
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target.closest('input, textarea, select')) return;
    if (!metrics) measure();
    drag = {
      id: event.pointerId,
      startY: event.clientY,
      startHeight: sheet.getBoundingClientRect().height,
      from: state,
      moved: false,
      velocity: 0,
      lastY: event.clientY,
      lastT: performance.now()
    };
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      /* capture is best effort */
    }
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      sheet.classList.add('is-dragging');
      sheet.dataset.state = 'drag';
    }
    if (event.cancelable) event.preventDefault();
    const now = performance.now();
    const elapsed = Math.max(1, now - drag.lastT);
    drag.velocity = (drag.lastY - event.clientY) / elapsed;
    drag.lastY = event.clientY;
    drag.lastT = now;
    setHeight(clamp(drag.startHeight - dy, metrics.collapsed, metrics.full));
  }

  function onPointerUp(event) {
    finishDrag(event);
  }

  function onGripClick(event) {
    if (suppressClick) return;
    if (event.target.closest('button, a, input, textarea, select')) return;
    if (state === 'collapsed') apply('half');
    else if (state === 'half') apply('full');
    else apply('collapsed');
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      apply(nextState(state, 1));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      apply(nextState(state, -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      apply('collapsed');
    } else if (event.key === 'End') {
      event.preventDefault();
      apply('full');
    }
  }

  function onResize() {
    measure();
    setHeight(heightOf(state));
  }

  grip.addEventListener('pointerdown', onPointerDown);
  grip.addEventListener('pointermove', onPointerMove);
  grip.addEventListener('pointerup', onPointerUp);
  grip.addEventListener('pointercancel', onPointerUp);
  grip.addEventListener('click', onGripClick);
  grip.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);

  measure();
  apply(initial, { animate: false });
  requestAnimationFrame(() => sheet.classList.remove('is-dragging'));

  const destroy = () => {
    grip.removeEventListener('pointerdown', onPointerDown);
    grip.removeEventListener('pointermove', onPointerMove);
    grip.removeEventListener('pointerup', onPointerUp);
    grip.removeEventListener('pointercancel', onPointerUp);
    grip.removeEventListener('click', onGripClick);
    grip.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    window.visualViewport?.removeEventListener('resize', onResize);
    if (cleanupActive === destroy) cleanupActive = null;
  };
  cleanupActive = destroy;

  return {
    expand() {
      apply('half');
    },
    collapse() {
      apply('collapsed');
    },
    getState() {
      return state;
    },
    refresh: onResize,
    destroy
  };
}
