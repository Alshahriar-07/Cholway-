/** Application state with tiny subscribe support. */
export const state = {
  page: 'home',
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  user: null,
  profile: null,
  from: null, // {name, lat, lon}
  to: null,
  position: null, // real device GPS: {lat, lon, accuracy, heading, speed, at}
  mapMode: 'simple',
  criterion: 'cheapest',
  modeFilter: [],
  journeys: [],
  journey: null,
  pendingSync: 0,
  busy: false,
  canGoBack: false
};

const listeners = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
