import {
  ArrowLeft,
  Bike,
  BusFront,
  Car,
  CarFront,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  Compass,
  CornerUpRight,
  Crosshair,
  Download,
  ExternalLink,
  Flag,
  Footprints,
  Globe,
  History,
  Hospital,
  House,
  Info,
  Languages,
  Layers,
  LayoutDashboard,
  LocateFixed,
  Lock,
  Mail,
  MapPin,
  Menu,
  Minus,
  Navigation,
  Phone,
  Plus,
  RefreshCw,
  Route,
  Search,
  Settings,
  ShieldCheck,
  Siren,
  Sparkles,
  Trash2,
  TriangleAlert,
  UserRound,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  createElement
} from 'lucide';

/** Semantic names used by the app, mapped to one Lucide icon each. */
const ICONS = {
  home: House,
  nav: Navigation,
  ride: CarFront,
  profile: UserRound,
  menu: Menu,
  search: Search,
  chevron: ChevronRight,
  'chevron-down': ChevronDown,
  back: ArrowLeft,
  close: X,
  locate: LocateFixed,
  crosshair: Crosshair,
  layers: Layers,
  compass: Compass,
  plus: Plus,
  minus: Minus,
  bus: BusFront,
  hospital: Hospital,
  cng: Car,
  car: Car,
  bike: Bike,
  walk: Footprints,
  warning: TriangleAlert,
  alert: CircleAlert,
  pin: MapPin,
  download: Download,
  globe: Globe,
  languages: Languages,
  lock: Lock,
  mail: Mail,
  phone: Phone,
  camera: Camera,
  clock: Clock,
  check: Check,
  refresh: RefreshCw,
  shield: ShieldCheck,
  settings: Settings,
  flag: Flag,
  route: Route,
  history: History,
  dashboard: LayoutDashboard,
  emergency: Siren,
  volume: Volume2,
  'volume-off': VolumeX,
  sparkles: Sparkles,
  info: Info,
  offline: WifiOff,
  external: ExternalLink,
  trash: Trash2,
  turn: CornerUpRight,
  'chevron-left': ChevronLeft
};

const cache = new Map();

/**
 * Return a Lucide SVG string. Icons share size, stroke width and alignment so
 * the interface uses a single icon language.
 */
export function icon(name, extraClass = '', size = 20) {
  const key = `${name}|${extraClass}|${size}`;
  if (cache.has(key)) return cache.get(key);
  const node = ICONS[name] || Info;
  let html;
  try {
    const el = createElement(node, {
      class: `icon ${extraClass}`.trim(),
      width: size,
      height: size,
      'stroke-width': 1.8,
      'aria-hidden': 'true',
      focusable: 'false'
    });
    html = el.outerHTML;
  } catch {
    html = '';
  }
  cache.set(key, html);
  return html;
}

/** Fill static [data-icon] placeholders (top bar, tab bar, drawer). */
export function mountIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    if (el.dataset.mounted === 'true') return;
    const name = el.dataset.icon;
    if (!name) return;
    el.innerHTML = icon(name, el.dataset.iconClass || '', Number(el.dataset.iconSize) || 20);
    el.dataset.mounted = 'true';
    el.removeAttribute('aria-hidden');
    el.setAttribute('aria-hidden', 'true');
  });
}
