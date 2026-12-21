'use strict';
/*
 * TRT Tracker
 * A personal log for TRT injections, blood work and a daily check-in
 * (how you feel 1-10, did you work out, did you eat well).
 * Everything is stored in this browser's localStorage. Nothing is sent anywhere.
 */

/* =========================================================================
   Constants
   ========================================================================= */
const STORAGE_KEY = 'trt-tracker:v1';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const DEFAULT_SITES = ['Left glute', 'Right glute', 'Left delt', 'Right delt', 'Left quad', 'Right quad', 'Left abdomen', 'Right abdomen'];

const COMPOUNDS = [
  'Testosterone cypionate',
  'Testosterone enanthate',
  'Testosterone propionate',
  'Testosterone undecanoate',
  'Sustanon 250',
  'HCG',
];

// Common adult-male reference ranges. Every lab differs, so these are editable in Settings.
const DEFAULT_MARKERS = [
  { id: 'totalT', name: 'Total testosterone', unit: 'ng/dL', low: 264, high: 916 },
  { id: 'freeT', name: 'Free testosterone', unit: 'pg/mL', low: 46, high: 224 },
  { id: 'e2', name: 'Estradiol (sensitive)', unit: 'pg/mL', low: 7.6, high: 42.6 },
  { id: 'hct', name: 'Hematocrit', unit: '%', low: 38.5, high: 50 },
  { id: 'hgb', name: 'Hemoglobin', unit: 'g/dL', low: 13.2, high: 17.1 },
  { id: 'psa', name: 'PSA', unit: 'ng/mL', low: null, high: 4 },
  { id: 'shbg', name: 'SHBG', unit: 'nmol/L', low: 16.5, high: 55.9 },
  { id: 'lh', name: 'LH', unit: 'mIU/mL', low: 1.7, high: 8.6 },
  { id: 'fsh', name: 'FSH', unit: 'mIU/mL', low: 1.5, high: 12.4 },
  { id: 'prolactin', name: 'Prolactin', unit: 'ng/mL', low: 4, high: 15.2 },
  { id: 'hdl', name: 'HDL cholesterol', unit: 'mg/dL', low: 40, high: null },
  { id: 'ldl', name: 'LDL cholesterol', unit: 'mg/dL', low: null, high: 100 },
  { id: 'trig', name: 'Triglycerides', unit: 'mg/dL', low: null, high: 150 },
  { id: 'alt', name: 'ALT', unit: 'U/L', low: null, high: 44 },
  { id: 'ast', name: 'AST', unit: 'U/L', low: null, high: 40 },
];

/* =========================================================================
   Small helpers
   ========================================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v) => (typeof v === 'string' ? v : '');
const numOrNull = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && String(v).trim() !== '' ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const uid = () =>
  (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fmtNum = (n, max = 1) =>
  isNum(n) ? n.toLocaleString(undefined, { maximumFractionDigits: max }) : '—';

/* ---------- Dates (local calendar days as "YYYY-MM-DD") ---------- */
const pad = (n) => String(n).padStart(2, '0');
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const todayKey = () => toKey(new Date());
const addDays = (k, n) => {
  const d = fromKey(k);
  d.setDate(d.getDate() + n);
  return toKey(d);
};
/** Whole days from a to b (positive when b is later). */
const diffDays = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000);
const keysBetween = (a, b) => {
  const out = [];
  for (let k = a; k <= b; k = addDays(k, 1)) out.push(k);
  return out;
};
const fmt = (k, opts) => fromKey(k).toLocaleDateString(undefined, opts);
const fmtDate = (k) => fmt(k, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtDateLong = (k) => fmt(k, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const fmtDateShort = (k) => fmt(k, { month: 'short', day: 'numeric' });
const fmtDateYear = (k) => fmt(k, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtMonthYear = (k) => fmt(k, { month: 'short', year: 'numeric' });
const fmtMonth = (k) => fmt(k, { month: 'short' });
const fmtWeekday = (k) => fmt(k, { weekday: 'short' });

/* ---------- Icons (inline SVG, stroke = currentColor) ---------- */
const ICONS = {
  pulse: '<path d="M2.5 13h4l2-5 3.5 10 2.5-7 1.5 2h5.5"/>',
  today: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M8.8 15.2l2.2 2.2 4.4-4.4"/>',
  syringe: '<g transform="rotate(45 12 12)"><rect x="9.25" y="6" width="5.5" height="10" rx="1"/><path d="M12 16v6M9 2.5h6M12 2.5V6M9.25 9.5H12M9.25 12.5H12"/></g>',
  flask: '<path d="M9 3h6M10 3v6.5l-5.3 8.8A1.8 1.8 0 0 0 6.2 21h11.6a1.8 1.8 0 0 0 1.5-2.7L14 9.5V3M7.2 15h9.6"/>',
  chart: '<path d="M3.5 3.5v17h17"/><path d="M7.5 15l3.5-4.5 3 3 5.5-7"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'chev-left': '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  'chev-right': '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  alert: '<path d="M12 3.5L2.5 20h19L12 3.5z"/><path d="M12 10v4.5M12 17.3v.2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  download: '<path d="M12 3.5v11.5M7 10l5 5 5-5M4 20.5h16"/>',
  upload: '<path d="M12 15V3.5M7 8.5l5-5 5 5M4 20.5h16"/>',
  shield: '<path d="M12 3l8 3v6c0 4.6-3.4 8.3-8 9-4.6-.7-8-4.4-8-9V6l8-3z"/><path d="M8.8 12.2l2.2 2.2 4.2-4.2"/>',
  trash: '<path d="M4 7h16M9.5 7V4h5v3M6 7l1 13.5h10L18 7M10 11v6M14 11v6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  dot: '<circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  camera: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2L9 4h6l1.5 2h2A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M6.5 12h11"/><rect x="3" y="8.5" width="3.5" height="7" rx="1"/><rect x="17.5" y="8.5" width="3.5" height="7" rx="1"/>',
  utensils: '<path d="M5 3v6a2.5 2.5 0 0 0 5 0V3M7.5 3v18M19 15V3c-2.5 1-4 3.5-4 7v5h4zm0 0v6"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;

/* =========================================================================
   Storage
   ========================================================================= */
function defaultState() {
  return {
    version: 1,
    settings: {
      intervalDays: 7,
      workoutGoal: 4,
      compound: 'Testosterone cypionate',
      doseMg: 100,
      concentration: 200,
      doseUnit: 'ml', // what shots are typed and shown in: 'ml' (what you draw) or 'mg'
      sites: [...DEFAULT_SITES],
      lastExport: null,
    },
    markers: DEFAULT_MARKERS.map((m) => ({ ...m, hidden: false, custom: false })),
    daily: {},
    injections: [],
    labs: [],
  };
}

function cleanDay(v) {
  const o = {};
  if (isNum(v.feel) && v.feel >= 1 && v.feel <= 10) o.feel = Math.round(v.feel);
  if (typeof v.workout === 'boolean') o.workout = v.workout;
  if (typeof v.ate === 'boolean') o.ate = v.ate;
  for (const k of ['workoutNote', 'foodNote', 'notes']) if (typeof v[k] === 'string' && v[k].trim()) o[k] = v[k];
  if (isNum(v.updatedAt)) o.updatedAt = v.updatedAt;
  return o;
}

/** Validate and fill in anything missing. Throws if the input isn't tracker data at all. */
function normalize(s) {
  if (!isObj(s) || !('daily' in s || 'injections' in s || 'labs' in s)) throw new Error('Not TRT Tracker data');
  const d = defaultState();

  const settings = { ...d.settings, ...(isObj(s.settings) ? s.settings : {}) };
  settings.intervalDays = clampInt(settings.intervalDays, 1, 60, 7);
  settings.workoutGoal = clampInt(settings.workoutGoal, 1, 7, 4);
  settings.compound = str(settings.compound);
  settings.doseMg = numOrNull(settings.doseMg);
  settings.concentration = numOrNull(settings.concentration);
  settings.doseUnit = settings.doseUnit === 'mg' ? 'mg' : 'ml';
  settings.sites = Array.isArray(settings.sites) ? settings.sites.filter((x) => typeof x === 'string' && x.trim()) : d.settings.sites;
  settings.lastExport = typeof settings.lastExport === 'string' && DATE_RE.test(settings.lastExport) ? settings.lastExport : null;

  const markers = (Array.isArray(s.markers) ? s.markers : [])
    .filter((m) => isObj(m) && typeof m.id === 'string' && m.id)
    .map((m) => ({
      id: m.id,
      name: str(m.name) || m.id,
      unit: str(m.unit),
      low: numOrNull(m.low),
      high: numOrNull(m.high),
      hidden: !!m.hidden,
      custom: !!m.custom,
    }));
  for (const m of d.markers) if (!markers.some((x) => x.id === m.id)) markers.push(m);

  const daily = {};
  if (isObj(s.daily)) {
    for (const [k, v] of Object.entries(s.daily)) {
      if (!DATE_RE.test(k) || !isObj(v)) continue;
      const day = cleanDay(v);
      if (Object.keys(day).some((x) => x !== 'updatedAt')) daily[k] = day;
    }
  }

  const injections = (Array.isArray(s.injections) ? s.injections : [])
    .filter((i) => isObj(i) && DATE_RE.test(i.date))
    .map((i) => ({
      id: str(i.id) || uid(),
      date: i.date,
      compound: str(i.compound),
      doseMg: numOrNull(i.doseMg),
      concentration: numOrNull(i.concentration),
      site: str(i.site),
      notes: str(i.notes),
      createdAt: isNum(i.createdAt) ? i.createdAt : 0,
    }));

  const labs = (Array.isArray(s.labs) ? s.labs : [])
    .filter((l) => isObj(l) && DATE_RE.test(l.date))
    .map((l) => {
      const values = {};
      if (isObj(l.values)) for (const [k, v] of Object.entries(l.values)) if (isNum(v)) values[k] = v;
      return {
        id: str(l.id) || uid(),
        date: l.date,
        lab: str(l.lab),
        notes: str(l.notes),
        values,
        createdAt: isNum(l.createdAt) ? l.createdAt : 0,
      };
    });

  return { version: 1, settings, markers, daily, injections, labs };
}

let loadProblem = false;
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return normalize(JSON.parse(raw));
  } catch (err) {
    console.error('Could not read saved data', err);
    // Keep the unreadable copy so nothing is lost, then start fresh.
    try { if (raw) localStorage.setItem(`${STORAGE_KEY}:unreadable-${Date.now()}`, raw); } catch { /* ignore */ }
    loadProblem = true;
    return defaultState();
  }
}

let askedPersist = false;
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error(err);
    toast('Could not save. Browser storage is full or blocked.', true);
    return false;
  }
  if (!askedPersist && navigator.storage && navigator.storage.persist) {
    askedPersist = true;
    navigator.storage.persist().catch(() => {});
  }
  return true;
}

let state = load();

/* =========================================================================
   Data access
   ========================================================================= */
const byDateDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0));
const sortedInjections = () => [...state.injections].sort(byDateDesc);
const sortedLabs = () => [...state.labs].sort(byDateDesc);
const lastInjection = () => sortedInjections()[0] || null;

/* Shots are stored in mg, each with its vial strength, and shown in the unit picked in Settings. */
const inMl = () => state.settings.doseUnit !== 'mg';
const shotMl = (i) => (isNum(i.doseMg) && isNum(i.concentration) && i.concentration > 0 ? +(i.doseMg / i.concentration).toFixed(3) : null);
/** [main, other]: "0.3 mL" and "60 mg" (the other way round in mg mode). Either can be ''. */
function shotParts(i) {
  const ml = shotMl(i);
  const mlText = ml != null ? `${fmtNum(ml, 3)} mL` : '';
  const mgText = isNum(i.doseMg) ? `${fmtNum(i.doseMg)} mg` : '';
  return inMl() && mlText ? [mlText, mgText] : [mgText || mlText, mgText ? mlText : ''];
}
const shotAmount = (i, both = false) => {
  const [main, other] = shotParts(i);
  return !main ? 'Shot' : both && other ? `${main} (${other})` : main;
};

function nextDue() {
  const last = lastInjection();
  if (!last) return null;
  const due = addDays(last.date, state.settings.intervalDays);
  return { last, due, inDays: diffDays(todayKey(), due), since: diffDays(last.date, todayKey()) };
}

function nextSite(lastSite) {
  const sites = state.settings.sites;
  if (!sites.length) return '';
  const i = sites.indexOf(lastSite);
  return i === -1 ? sites[0] : sites[(i + 1) % sites.length];
}

/** Days between the most recent injection on/before `k` and `k`. */
function daysAfterShot(k) {
  const prior = state.injections.filter((i) => i.date <= k).sort(byDateDesc)[0];
  return prior ? diffDays(prior.date, k) : null;
}

const getDay = (k) => state.daily[k] || {};

function setDay(k, patch) {
  const cur = { ...getDay(k), ...patch };
  for (const key of Object.keys(cur)) {
    const v = cur[key];
    if (v == null || (typeof v === 'string' && !v.trim())) delete cur[key];
  }
  delete cur.updatedAt;
  if (Object.keys(cur).length === 0) delete state.daily[k];
  else state.daily[k] = { ...cur, updatedAt: Date.now() };
  save();
}

function summarize(keys) {
  let feelSum = 0, feelN = 0, workouts = 0, workoutN = 0, ateWell = 0, ateN = 0, logged = 0;
  for (const k of keys) {
    const d = state.daily[k];
    if (!d) continue;
    logged++;
    if (isNum(d.feel)) { feelSum += d.feel; feelN++; }
    if (typeof d.workout === 'boolean') { workoutN++; if (d.workout) workouts++; }
    if (typeof d.ate === 'boolean') { ateN++; if (d.ate) ateWell++; }
  }
  return { avgFeel: feelN ? feelSum / feelN : null, feelN, workouts, workoutN, ateWell, ateN, logged, days: keys.length };
}

function streak() {
  let k = todayKey();
  if (!state.daily[k]) k = addDays(k, -1);
  let n = 0;
  while (state.daily[k]) { n++; k = addDays(k, -1); }
  return n;
}

function rangeText(m) {
  if (m.low != null && m.high != null) return `${fmtNum(m.low, 2)}–${fmtNum(m.high, 2)}`;
  if (m.high != null) return `under ${fmtNum(m.high, 2)}`;
  if (m.low != null) return `over ${fmtNum(m.low, 2)}`;
  return '';
}
function flagOf(m, v) {
  if (!isNum(v)) return null;
  if (m.low != null && v < m.low) return 'low';
  if (m.high != null && v > m.high) return 'high';
  return m.low != null || m.high != null ? 'ok' : null;
}
function flagChip(m, v, showOk = false) {
  const f = flagOf(m, v);
  if (f === 'high') return `<span class="chip high" title="Above the typical range">${icon('up')}High</span>`;
  if (f === 'low') return `<span class="chip low" title="Below the typical range">${icon('down')}Low</span>`;
  if (f === 'ok' && showOk) return `<span class="chip ok">${icon('check')}In range</span>`;
  return '';
}

/* =========================================================================
   UI state, rendering & routing
   ========================================================================= */
const view = $('#view');
const dlg = $('#dialog');
const TABS = ['today', 'trt', 'labs', 'history', 'settings'];
const ui = { tab: 'today', date: todayKey(), historyRange: 30, historyStart: null, labMarker: null };
let cleanups = [];
let lastSeenToday = todayKey();

function render() {
  cleanups.forEach((fn) => fn());
  cleanups = [];
  const active = document.activeElement;
  const fid = active && view.contains(active) ? active.dataset.fid : null;

  $$('.tabs a').forEach((a) => {
    if (a.dataset.tab === ui.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const views = { today: viewToday, trt: viewTrt, labs: viewLabs, history: viewHistory, settings: viewSettings };
  view.innerHTML = views[ui.tab]();
  const after = { today: afterToday, history: afterHistory, labs: afterLabs }[ui.tab];
  if (after) after();

  if (fid) {
    const el = view.querySelector(`[data-fid="${CSS.escape(fid)}"]`);
    if (el) el.focus({ preventScroll: true });
  }
}

function route() {
  const t = location.hash.replace('#', '');
  ui.tab = TABS.includes(t) ? t : 'today';
  render();
}

const stat = (v, unit, label) =>
  `<div class="stat"><div class="v">${esc(v)}${unit ? `<small>${esc(unit)}</small>` : ''}</div><div class="k">${esc(label)}</div></div>`;

const dateBadge = (k) => `<div class="date-badge" aria-hidden="true"><span>${esc(fmtMonth(k))}</span><b>${fromKey(k).getDate()}</b></div>`;

/** Card header with an icon badge. `right` is trusted HTML (links, counts). */
const cardHead = (iconName, title, right = '', id = '') =>
  `<div class="card-head"><h2 class="card-title"${id ? ` id="${id}"` : ''}><span class="badge-i" aria-hidden="true">${icon(iconName)}</span>${esc(title)}</h2>${right}</div>`;

/* ---------------------------- Today ---------------------------- */
function viewToday() {
  const t = todayKey();
  if (ui.date > t) ui.date = t;
  const k = ui.date;
  const isToday = k === t;
  const title = isToday ? 'Today' : k === addDays(t, -1) ? 'Yesterday' : fmtDate(k);
  return `
    <div class="page-head">
      <div>
        <p class="eyebrow">${esc(fmtDateLong(k))}</p>
        <h1>${esc(title)}</h1>
      </div>
      <div class="day-nav">
        <button class="icon-btn" data-action="day-prev" data-fid="day-prev" aria-label="Previous day">${icon('chev-left')}</button>
        <input type="date" data-action="day-pick" value="${k}" max="${t}" aria-label="Pick a day to log">
        <button class="icon-btn" data-action="day-next" data-fid="day-next" aria-label="Next day" ${isToday ? 'disabled' : ''}>${icon('chev-right')}</button>
      </div>
    </div>
    ${backupNudge()}
    <div class="dash">
      ${scoreCard()}
      <div class="dash-col col-a">
        ${checkinCard(k)}
        <section class="card">
          ${cardHead('chart', "How you've felt", '<span class="muted small">Last 30 days</span>')}
          <div class="chart" id="feel-chart"></div>
          <p class="chart-note"><span class="tri"></span> injection day · dotted line = days without a check-in</p>
        </section>
      </div>
      <div class="dash-col col-b">
        ${trtDueCard(true)}
        ${weekCard()}
        ${latestLabsCard()}
      </div>
    </div>`;
}

function afterToday() {
  const t = todayKey();
  mountFeelChart($('#feel-chart'), addDays(t, -29), t);
}

function checkinCard(k) {
  const d = getDay(k);
  const logged = !!state.daily[k];
  const scale = Array.from({ length: 10 }, (_, i) => i + 1)
    .map((n) => `<button type="button" class="scale-btn" data-action="feel" data-value="${n}" data-fid="feel-${n}" aria-pressed="${d.feel === n}" aria-label="${n} out of 10">${n}</button>`)
    .join('');
  return `
    <section class="card" aria-labelledby="checkin-h">
      ${cardHead('edit', 'Daily check-in', `<span class="save-state ${logged ? 'saved' : ''}" id="save-state">${logged ? `${icon('check')}Saved` : 'Not logged yet'}</span>`, 'checkin-h')}
      <div class="field">
        <div class="label-row"><span class="label" id="feel-l">How do you feel?</span><span class="muted small">1 = awful · 10 = great</span></div>
        <div class="scale" role="group" aria-labelledby="feel-l">${scale}</div>
      </div>
      ${yesNoField('workout', 'Did you work out?', d.workout, 'workoutNote', d.workoutNote, 'What did you do? (optional)')}
      ${yesNoField('ate', 'Did you eat well?', d.ate, 'foodNote', d.foodNote, 'What did you eat? (optional)')}
      <label class="field">
        <span class="label">Notes</span>
        <textarea data-field="notes" rows="2" placeholder="Energy, sleep, mood, libido, side effects…">${esc(d.notes || '')}</textarea>
      </label>
      ${logged ? `<button type="button" class="link-btn danger" data-action="clear-day">Clear this day</button>` : ''}
    </section>`;
}

function yesNoField(field, label, val, noteField, note, placeholder) {
  return `
    <div class="field">
      <span class="label" id="${field}-l">${esc(label)}</span>
      <div class="yn-row">
        <div class="seg" role="group" aria-labelledby="${field}-l">
          <button type="button" data-action="yn" data-field="${field}" data-value="true" data-fid="${field}-yes" aria-pressed="${val === true}">${icon('check')}Yes</button>
          <button type="button" data-action="yn" data-field="${field}" data-value="false" data-fid="${field}-no" aria-pressed="${val === false}">${icon('x')}No</button>
        </div>
        <input type="text" data-field="${noteField}" value="${esc(note || '')}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
      </div>
    </div>`;
}

/** onToday: the Today page version (link to the Injections page + its own Log button). */
function trtDueCard(onToday) {
  const head = onToday
    ? cardHead('syringe', 'Injections', '<a class="small-link" href="#trt">All shots</a>')
    : cardHead('syringe', 'Schedule');
  const nd = nextDue();
  if (!nd) {
    return `<section class="card">${head}
      <p class="muted" ${onToday ? 'style="margin-bottom:14px"' : ''}>No injections logged yet. Log a shot and the app will count down to the next one (every ${plural(state.settings.intervalDays, 'day')}, change it in Settings).</p>
      ${onToday ? `<button class="btn primary" data-action="add-injection">${icon('plus')}Log injection</button>` : ''}
    </section>`;
  }
  const { last, due, inDays, since } = nd;
  let status;
  if (inDays < 0) status = `<span class="chip warn">${icon('alert')}Overdue by ${plural(-inDays, 'day')}</span>`;
  else if (inDays === 0) status = 'Shot due today';
  else if (inDays === 1) status = 'Next shot tomorrow';
  else status = `Next shot in ${inDays} days`;

  const interval = state.settings.intervalDays;
  const segs = Math.min(interval, 30);
  const filled = Math.min(segs, Math.round((Math.max(0, since) / interval) * segs));
  const cycle = Array.from({ length: segs }, (_, i) => `<span class="${i < filled ? 'on' : ''}"></span>`).join('');
  const cycleLabel = since <= 0 ? 'Injected today' : `Day ${since} of ${interval}`;
  const dose = shotAmount(last, true);

  return `<section class="card">${head}
    <div class="due-row">
      <div>
        <p class="due-status">${status}</p>
        <p class="muted small">Due ${esc(fmtDate(due))} · Last: ${esc(dose)} on ${esc(fmtDate(last.date))}${last.site ? ` · ${esc(last.site)}` : ''}</p>
      </div>
      ${onToday ? `<button class="btn ${inDays <= 0 ? 'primary' : ''}" data-action="add-injection">${icon('plus')}Log injection</button>` : ''}
    </div>
    <div class="cycle" aria-hidden="true">${cycle}</div>
    <p class="cycle-label">${esc(cycleLabel)}</p>
  </section>`;
}

function weekCard() {
  const t = todayKey();
  const keys = keysBetween(addDays(t, -6), t);
  const s = summarize(keys);
  const st = streak();
  const shots = new Set(state.injections.map((i) => i.date));
  // yes = filled, no = faded, not logged = empty slot
  const ic = (v, name, cls = 'yes') =>
    v === true ? `<span class="dt-ic ${cls}">${icon(name)}</span>` : v === false ? `<span class="dt-ic no">${icon(name)}</span>` : '<span class="dt-ic"></span>';
  const tiles = keys.map((k) => {
    const d = getDay(k);
    const feel = isNum(d.feel) ? d.feel : null;
    const shot = shots.has(k);
    const said = [
      feel != null ? `feel ${feel} of 10` : 'no feel rating',
      d.workout === true ? 'worked out' : d.workout === false ? 'no workout' : '',
      d.ate === true ? 'ate well' : d.ate === false ? "didn't eat well" : '',
      shot ? 'injection' : '',
    ].filter(Boolean).join(', ');
    return `<button type="button" class="day-tile ${k === t ? 'today' : ''} ${k === ui.date ? 'sel' : ''} ${state.daily[k] ? '' : 'unlogged'}"
        data-action="pick-day" data-value="${k}" aria-label="${esc(`${fmtDate(k)}: ${said}. Open to log or edit.`)}">
      <span class="dt-wd">${esc(fmtWeekday(k))}</span>
      <span class="dt-num">${fromKey(k).getDate()}</span>
      <span class="dt-bar"><span style="height:${feel == null ? 0 : feel * 10}%"></span></span>
      <span class="dt-feel">${feel == null ? '–' : feel}</span>
      <span class="dt-icons">${ic(d.workout, 'dumbbell')}${ic(d.ate, 'utensils')}${shot ? `<span class="dt-ic shot">${icon('syringe')}</span>` : '<span class="dt-ic"></span>'}</span>
    </button>`;
  }).join('');
  const mini = (v, unit, label) => `<div><span class="v"><b>${esc(v)}</b>${unit ? `<small>${esc(unit)}</small>` : ''}</span><span class="k">${esc(label)}</span></div>`;
  return `
    <section class="card">
      ${cardHead('today', 'Last 7 days', '<a class="small-link" href="#history">History</a>')}
      <div class="mini-stats">
        ${mini(s.avgFeel == null ? '–' : fmtNum(s.avgFeel, 1), s.avgFeel == null ? '' : '/10', 'avg feel')}
        ${mini(s.workouts, '/7', 'workouts')}
        ${mini(s.ateWell, '/7', 'ate well')}
        ${mini(st, st === 1 ? ' day' : ' days', 'streak')}
      </div>
      <div class="week-tiles">${tiles}</div>
      <p class="chart-note week-key">
        <span class="k">${icon('dumbbell')}Workout</span><span class="k">${icon('utensils')}Ate well</span><span class="k">${icon('syringe')}Shot</span><span>· faded = no · tap a day to log it</span>
      </p>
    </section>`;
}

function latestLabsCard() {
  const labs = sortedLabs();
  if (!labs.length) {
    return `<section class="card">
      ${cardHead('flask', 'Blood work')}
      <p class="muted" style="margin-bottom:14px">No lab results yet. Snap a photo of your report (or add a PDF) and the numbers fill in for you, then see trends over time.</p>
      <button class="btn" data-action="add-lab">${icon('camera')}Add lab results</button>
    </section>`;
  }
  const l = labs[0];
  const ago = diffDays(l.date, todayKey());
  const ms = state.markers.filter((m) => isNum(l.values[m.id]));
  return `<section class="card">
    ${cardHead('flask', 'Latest blood work', '<a class="small-link" href="#labs">All results</a>')}
    <p class="muted small card-sub">${esc(fmtDateYear(l.date))} · ${ago <= 0 ? 'today' : `${plural(ago, 'day')} ago`}${l.lab ? ` · ${esc(l.lab)}` : ''}</p>
    <div class="lab-mini">
      ${ms.slice(0, 6).map((m) => `
        <div class="lab-mini-item">
          <div class="k">${esc(m.name)}</div>
          <div class="v">${esc(fmtNum(l.values[m.id], 2))} <small>${esc(m.unit)}</small></div>
          ${flagChip(m, l.values[m.id], true)}
        </div>`).join('')}
    </div>
    ${ms.length > 6 ? `<p class="muted small" style="margin-top:10px">+ ${ms.length - 6} more on the Labs tab</p>` : ''}
  </section>`;
}

/* ---------------------------- Weekly score ---------------------------- */
// A personal wellness score (0-100) for the 7 days ending on `endKey`, built from the person's own check-ins.
// Each part's points are shown, and the score is exactly their sum, so it's never a mystery.
const SCORE_WEIGHTS = { feel: 0.4, workouts: 0.2, eating: 0.2, shots: 0.2 };

function shotStatusOn(k) {
  const prior = state.injections.filter((i) => i.date <= k).sort(byDateDesc)[0];
  if (!prior) return null;
  return { overdue: Math.max(0, diffDays(addDays(prior.date, state.settings.intervalDays), k)) };
}

function weeklyScore(endKey) {
  const keys = keysBetween(addDays(endKey, -6), endKey);
  const s = summarize(keys);
  if (s.feelN < 2) return null;
  const goal = state.settings.workoutGoal;
  const parts = [{
    key: 'feel', label: 'How you feel', pct: ((s.avgFeel - 1) / 9) * 100,
    detail: `Avg ${fmtNum(s.avgFeel, 1)}/10 over ${plural(s.feelN, 'day')}`,
  }];
  if (s.workoutN > 0) {
    parts.push({ key: 'workouts', label: 'Workouts', pct: Math.min(1, s.workouts / goal) * 100, detail: `${s.workouts} of ${goal} goal days` });
  }
  if (s.ateN > 0) {
    parts.push({ key: 'eating', label: 'Eating well', pct: (s.ateWell / s.ateN) * 100, detail: `${s.ateWell} of ${plural(s.ateN, 'day')} logged` });
  }
  const shot = shotStatusOn(endKey);
  if (shot) {
    parts.push({ key: 'shots', label: 'Injection schedule', pct: Math.max(0, 100 - shot.overdue * 25), detail: shot.overdue ? `${plural(shot.overdue, 'day')} overdue` : 'On schedule' });
  }
  const wsum = parts.reduce((a, p) => a + SCORE_WEIGHTS[p.key], 0);
  for (const p of parts) {
    p.max = Math.round((100 * SCORE_WEIGHTS[p.key]) / wsum);
    p.points = Math.round((p.pct / 100) * p.max);
  }
  return { score: parts.reduce((a, p) => a + p.points, 0), parts };
}

/**
 * The line the home-screen widget reads, sent through the phone's share sheet. The widget parses
 * this exact shape ("Weekly score N/100", "7 days to YYYY-MM-DD", "Name points/max",
 * "Next shot YYYY-MM-DD" when a shot is logged, "Weeks a b - c" last), so change it only together with the widget. "Schedule" keeps the injection part vague on a home screen.
 */
const SHARE_NAMES = { feel: 'Feel', workouts: 'Workouts', eating: 'Eating', shots: 'Schedule' };
function scoreShareText() {
  const t = todayKey();
  const cur = weeklyScore(t);
  if (!cur) return null;
  const weeks = [7, 6, 5, 4, 3, 2, 1, 0].map((i) => weeklyScore(addDays(t, -7 * i))?.score ?? '-');
  const due = nextDue();
  return [
    `Weekly score ${cur.score}/100 (${scoreBand(cur.score)})`,
    `7 days to ${t}`,
    ...cur.parts.map((p) => `${SHARE_NAMES[p.key]} ${p.points}/${p.max}`),
    due ? `Next shot ${due.due}` : null,
    `Weeks ${weeks.join(' ')}`, // last: the widget reads the weeks up to the end of the line
  ].filter(Boolean).join(' · ');
}

async function shareScore() {
  const text = scoreShareText();
  if (!text) return;
  if (navigator.share) {
    try { await navigator.share({ text }); } catch (err) { if (err?.name !== 'AbortError') toast("Couldn't open sharing on this device.", true); }
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Score copied. Paste it into the widget.');
  } catch {
    toast("Couldn't copy the score.", true);
  }
}

const SCORE_ICONS = { feel: 'heart', workouts: 'dumbbell', eating: 'utensils', shots: 'syringe' };
const SCORE_LABELS = { feel: 'How you feel', workouts: 'Workouts', eating: 'Eating well', shots: 'Injection schedule' };
const scoreBand = (n) => (n >= 85 ? 'Excellent week' : n >= 70 ? 'Good week' : n >= 55 ? 'Mixed week' : 'Tough week');

function scoreRing(score) {
  const r = 42;
  const circ = 2 * Math.PI * r;
  const val = score == null ? '' : `<circle class="val" cx="50" cy="50" r="${r}" stroke-dasharray="${((score / 100) * circ).toFixed(1)} ${circ.toFixed(1)}"/>`;
  return `<div class="ring ${score == null ? 'off' : ''}" ${score == null ? 'aria-hidden="true"' : `role="img" aria-label="Weekly score ${score} out of 100"`}>
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="track" cx="50" cy="50" r="${r}"/>${val}</svg>
    <b>${score == null ? '–' : score}<small>/100</small></b>
  </div>`;
}

function scoreCard() {
  const t = todayKey();
  const cur = weeklyScore(t);
  const span = `${fmtDateShort(addDays(t, -6))} – ${fmtDateShort(t)}`;

  if (!cur) {
    const rated = summarize(keysBetween(addDays(t, -6), t)).feelN;
    const preview = Object.keys(SCORE_WEIGHTS).map((key) => `
      <div class="score-part">
        <div class="sp-head"><span class="sp-ic">${icon(SCORE_ICONS[key])}</span><span class="name">${esc(SCORE_LABELS[key])}</span><span class="pts">up to <b>${Math.round(SCORE_WEIGHTS[key] * 100)}</b> pts</span></div>
        <div class="meter"><span style="width:0"></span></div>
      </div>`).join('');
    return `<section class="card score-card" aria-labelledby="score-h">
      <div class="score-hero">
        <div class="score-main">
          ${scoreRing(null)}
          <div class="score-text">
            <p class="eyebrow" id="score-h">Weekly score · ${esc(span)}</p>
            <p class="score-band">Rate 2 days to unlock</p>
            <div class="unlock"><span class="steps">${[0, 1].map((i) => `<span class="${i < rated ? 'on' : ''}"></span>`).join('')}</span>${rated} of 2 feel ratings</div>
          </div>
          <p class="score-sum">Your 0–100 score comes from how you feel, your workouts, eating well and staying on your injection schedule. Start with today's check-in.</p>
        </div>
        <div class="score-parts preview">${preview}</div>
      </div>
    </section>`;
  }

  const prev = weeklyScore(addDays(t, -7));
  const delta = prev ? cur.score - prev.score : null;
  const helping = cur.parts.filter((p) => p.pct >= 80).sort((a, b) => b.pct - a.pct);
  const dragging = cur.parts.filter((p) => p.pct < 60).sort((a, b) => a.pct - b.pct);
  const names = (list) => list.map((p) => p.label.toLowerCase()).join(' and ');
  const summary = [
    helping.length ? `Helping most: ${names(helping)}.` : '',
    dragging.length ? `Holding it back: ${names(dragging)}.` : "Nothing's dragging it down this week.",
  ].filter(Boolean).join(' ');
  const deltaChip = delta == null
    ? '<span class="chip">First week with a score</span>'
    : delta === 0
      ? '<span class="chip">Same as last week</span>'
      : `<span class="chip ${delta > 0 ? 'ok' : 'warn'}">${icon(delta > 0 ? 'up' : 'down')}${Math.abs(delta)} ${delta > 0 ? 'up' : 'down'} from last week</span>`;

  const parts = cur.parts.map((p) => {
    const status = p.pct < 60
      ? `<span class="chip warn">${icon('down')}Holding back</span>`
      : p.pct >= 80 ? `<span class="chip ok">${icon('up')}Helping</span>` : '';
    return `
    <div class="score-part">
      <div class="sp-head"><span class="sp-ic">${icon(SCORE_ICONS[p.key])}</span><span class="name">${esc(p.label)}</span><span class="pts"><b>${p.points}</b>/${p.max}</span></div>
      <div class="meter" aria-hidden="true"><span style="width:${p.max ? Math.round((p.points / p.max) * 100) : 0}%"></span></div>
      <div class="sp-foot"><span class="detail">${esc(p.detail)}</span>${status}</div>
    </div>`;
  }).join('');

  return `<section class="card score-card" aria-labelledby="score-h">
    <div class="score-hero">
      <div class="score-main">
        ${scoreRing(cur.score)}
        <div class="score-text">
          <p class="eyebrow" id="score-h">Weekly score · ${esc(span)}</p>
          <p class="score-band">${scoreBand(cur.score)}</p>
          <div class="score-chips">${deltaChip}<a class="chip link" href="#history">${icon('chart')}See trend</a><button type="button" class="chip link" data-action="share-score">${icon('upload')}Send to widget</button></div>
        </div>
        <p class="score-sum">${esc(summary)}</p>
      </div>
      <div class="score-parts">${parts}</div>
    </div>
    <p class="footnote-left">From your own check-ins over the last 7 days. A personal wellness score, not a medical measure. Your workout goal is in Settings.</p>
  </section>`;
}

function backupNudge() {
  const count = Object.keys(state.daily).length + state.injections.length + state.labs.length;
  if (count < 7) return '';
  const last = state.settings.lastExport;
  if (last && diffDays(last, todayKey()) < 30) return '';
  return `<div class="nudge">${icon('shield')}
    <div><strong>Back up your data</strong><p>${last ? `Last backup was ${esc(fmtDateYear(last))}.` : 'Your log is saved only in this browser.'} Download a backup file now and then so you can't lose it.</p></div>
    <button class="btn small" data-action="export-json">${icon('download')}Download backup</button>
  </div>`;
}

/* ---------------------------- Injections ---------------------------- */
function viewTrt() {
  const inj = sortedInjections();
  const t = todayKey();
  const asc = [...inj].reverse();
  const gapById = {};
  const gaps = [];
  asc.forEach((x, i) => {
    if (i > 0) {
      const g = diffDays(asc[i - 1].date, x.date);
      gapById[x.id] = g;
      gaps.push(g);
    }
  });
  const recent = gaps.slice(-8);
  const avgGap = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
  const last = inj[0];
  const weekly = last && isNum(last.doseMg) ? (last.doseMg * 7) / state.settings.intervalDays : null;
  const in28 = inj.filter((i) => i.date > addDays(t, -28) && i.date <= t).length;

  return `
    <div class="page-head">
      <div><p class="eyebrow">TRT</p><h1>Injections</h1></div>
      <div class="btn-row">
        <button class="btn" data-action="import-labs">${icon('upload')}Import file</button>
        <button class="btn primary" data-action="add-injection">${icon('plus')}Log injection</button>
        <input type="file" id="lab-import-file" accept="application/json,.json" hidden>
      </div>
    </div>
    <div class="stack">
      ${trtDueCard(false)}
      ${inj.length ? `<div class="stats three tiles">
        ${stat(weekly == null ? '—' : fmtNum(weekly, 1), weekly == null ? '' : 'mg', 'Weekly dose on your schedule')}
        ${stat(avgGap == null ? '—' : fmtNum(avgGap, 1), avgGap == null ? '' : 'days', 'Avg time between shots')}
        ${stat(in28, in28 === 1 ? 'shot' : 'shots', 'In the last 4 weeks')}
      </div>` : ''}
      <section class="card">
        ${cardHead('syringe', 'Shot log', inj.length ? `<span class="muted small">${plural(inj.length, 'shot')}</span>` : '')}
        ${inj.length ? `<ul class="list">${inj.map((i) => injectionRow(i, gapById[i.id])).join('')}</ul>` : '<p class="empty">Nothing logged yet.</p>'}
      </section>
    </div>`;
}

function injectionRow(i, gap) {
  const [amount, other] = shotParts(i);
  const details = [i.compound, other, i.site].filter(Boolean).join(' · ');
  return `<li>
    ${dateBadge(i.date)}
    <div class="main">
      <div class="title">${esc(amount || 'Injection')} <span class="muted small">· ${esc(fmtDate(i.date))}${gap != null ? ` · ${plural(gap, 'day')} after the last one` : ''}</span></div>
      ${details ? `<div class="sub">${esc(details)}</div>` : ''}
      ${i.notes ? `<div class="note">${esc(i.notes)}</div>` : ''}
    </div>
    <button class="icon-btn ghost" data-action="edit-injection" data-id="${esc(i.id)}" aria-label="Edit injection on ${esc(fmtDate(i.date))}">${icon('edit')}</button>
  </li>`;
}

function injectionDialog(existing) {
  const last = lastInjection();
  const s = state.settings;
  const base = existing || {
    date: todayKey(),
    compound: last?.compound || s.compound,
    doseMg: last?.doseMg ?? s.doseMg,
    concentration: last?.concentration ?? s.concentration,
    site: nextSite(last?.site),
    notes: '',
  };
  const ml = inMl();
  const sites = [...s.sites];
  if (base.site && !sites.includes(base.site)) sites.push(base.site);
  const siteOptions = ['<option value="">—</option>', ...sites.map((x) => `<option ${x === base.site ? 'selected' : ''}>${esc(x)}</option>`)].join('');

  openDialog({
    title: existing ? 'Edit injection' : 'Log injection',
    body: `
      <div class="row2">
        <label class="f">Date<input type="date" name="date" value="${esc(base.date)}" max="${todayKey()}" required></label>
        <label class="f">Site<select name="site">${siteOptions}</select></label>
      </div>
      <label class="f">Compound<input type="text" name="compound" list="compounds" value="${esc(base.compound)}" placeholder="e.g. Testosterone cypionate"></label>
      <div class="row2">
        ${ml
          ? `<label class="f">Amount<span class="unit-input"><input type="number" name="volumeMl" min="0" step="any" inputmode="decimal" value="${shotMl(base) ?? ''}" placeholder="0.25" required><span class="unit">mL</span></span></label>`
          : `<label class="f">Dose<span class="unit-input"><input type="number" name="doseMg" min="0" step="any" inputmode="decimal" value="${base.doseMg ?? ''}" required><span class="unit">mg</span></span></label>`}
        <label class="f">Vial strength<span class="unit-input"><input type="number" name="concentration" min="0" step="any" inputmode="decimal" value="${base.concentration ?? ''}" ${ml ? 'required' : ''}><span class="unit">mg/mL</span></span></label>
      </div>
      <p class="volume-hint" id="volume-hint"></p>
      <label class="f">Notes<textarea name="notes" rows="2" placeholder="Anything worth remembering">${esc(base.notes)}</textarea></label>`,
    saveLabel: existing ? 'Save changes' : 'Save injection',
    onOpen(form) {
      const amount = ml ? form.volumeMl : form.doseMg;
      const update = () => {
        const n = numOrNull(amount.value);
        const conc = numOrNull(form.concentration.value);
        $('#volume-hint', form).textContent = n == null || !conc ? '' : ml ? `That's ${fmtNum(n * conc)} mg` : `Draw ${fmtNum(n / conc, 3)} mL`;
      };
      amount.addEventListener('input', update);
      form.concentration.addEventListener('input', update);
      update();
    },
    onSave(fd) {
      const conc = numOrNull(fd.get('concentration'));
      const vol = numOrNull(fd.get('volumeMl'));
      if (ml && vol != null && !(conc > 0)) { toast('Enter your vial strength to work out the mg.', true); return false; }
      const rec = {
        id: existing?.id || uid(),
        date: fd.get('date'),
        compound: String(fd.get('compound') || '').trim(),
        doseMg: ml ? (vol == null ? null : +(vol * conc).toFixed(2)) : numOrNull(fd.get('doseMg')),
        concentration: conc,
        site: String(fd.get('site') || ''),
        notes: String(fd.get('notes') || '').trim(),
        createdAt: existing?.createdAt || Date.now(),
      };
      if (!DATE_RE.test(rec.date)) { toast('Pick a date.', true); return false; }
      if (existing) state.injections = state.injections.map((x) => (x.id === existing.id ? rec : x));
      else state.injections.push(rec);
      save();
      render();
      toast(existing ? 'Injection updated' : 'Injection logged');
    },
    onDelete: existing
      ? () => {
          if (!confirm(`Delete the injection on ${fmtDate(existing.date)}?`)) return false;
          state.injections = state.injections.filter((x) => x.id !== existing.id);
          save();
          render();
          toast('Injection deleted');
        }
      : null,
  });
}

/* ---------------------------- Labs ---------------------------- */
function viewLabs() {
  const labs = sortedLabs();
  const head = `
    <div class="page-head">
      <div><p class="eyebrow">Blood work</p><h1>Lab results</h1></div>
      <div class="btn-row">
        <button class="btn" data-action="import-labs">${icon('upload')}Import file</button>
        <button class="btn primary" data-action="add-lab">${icon('plus')}Add results</button>
        <input type="file" id="lab-import-file" accept="application/json,.json" hidden>
      </div>
    </div>`;
  if (!labs.length) {
    return `${head}<section class="card"><p class="empty">No lab results yet. Choose <b>Add results</b>, then take a photo of your report (or pick a screenshot or PDF) to fill in the numbers, or type them in yourself.</p></section>`;
  }
  const withData = state.markers.filter((m) => labs.some((l) => isNum(l.values[m.id])));
  if (!withData.some((m) => m.id === ui.labMarker)) ui.labMarker = (withData.find((m) => m.id === 'totalT') || withData[0])?.id || null;
  const sel = withData.find((m) => m.id === ui.labMarker);
  const anyNotes = labs.some((l) => l.lab || l.notes);

  const headerCells = labs.map((l) => {
    const after = daysAfterShot(l.date);
    return `<th scope="col">
      <div>${esc(fmtDateYear(l.date))}</div>
      <div class="muted">${after == null ? '&nbsp;' : after === 0 ? 'Shot day' : `Day ${after} after shot`}</div>
      <button class="link-btn" data-action="edit-lab" data-id="${esc(l.id)}" aria-label="Edit results from ${esc(fmtDateYear(l.date))}">Edit</button>
    </th>`;
  }).join('');

  const rows = withData.map((m) => `<tr>
      <th scope="row"><div class="mname">${esc(m.name)}</div><div class="mmeta">${esc(m.unit)}${rangeText(m) ? ` · ${esc(rangeText(m))}` : ''}</div></th>
      ${labs.map((l) => {
        const v = l.values[m.id];
        return `<td>${isNum(v) ? `<span class="val">${esc(fmtNum(v, 2))}</span>${flagChip(m, v)}` : '<span class="muted">—</span>'}</td>`;
      }).join('')}
    </tr>`).join('');

  const notesRow = anyNotes
    ? `<tr><th scope="row"><div class="mname">Notes</div></th>${labs.map((l) => `<td class="notes-cell">${esc([l.lab, l.notes].filter(Boolean).join(' · '))}</td>`).join('')}</tr>`
    : '';

  return `${head}
    <div class="stack">
      ${sel ? `<section class="card">
        <div class="card-head">
          <h2 class="card-title"><span class="badge-i" aria-hidden="true">${icon('chart')}</span>Trend</h2>
          <select class="compact" data-action="lab-marker" aria-label="Marker to chart">
            ${withData.map((m) => `<option value="${esc(m.id)}" ${m.id === sel.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
        </div>
        <div class="chart" id="lab-chart"></div>
        <p class="chart-note">${rangeText(sel)
          ? `<span class="band-key"></span>Shaded = typical range, ${esc(rangeText(sel))} ${esc(sel.unit)}. Use the range on your own lab report (Settings).`
          : 'No reference range set for this marker. Add one in Settings.'}</p>
      </section>` : ''}
      <section class="card">
        ${cardHead('flask', 'All results', `<span class="muted small">${plural(labs.length, 'blood draw')}</span>`)}
        <div class="table-wrap">
          <table class="results">
            <thead><tr><th scope="col">Marker</th>${headerCells}</tr></thead>
            <tbody>${rows}${notesRow}</tbody>
          </table>
        </div>
      </section>
    </div>`;
}

function afterLabs() {
  const el = $('#lab-chart');
  const m = state.markers.find((x) => x.id === ui.labMarker);
  if (el && m) mountLabChart(el, m);
}

function labDialog(existing) {
  const base = existing || { date: todayKey(), lab: '', values: {}, notes: '' };
  const markers = state.markers;
  // Hidden markers stay in the form (collapsed) so a scanned report can still fill them in.
  const fields = markers.map((m) => `
    <label class="f" ${!m.hidden || isNum(base.values[m.id]) ? '' : 'hidden'}>
      <span>${esc(m.name)}${rangeText(m) ? ` <span class="hint">· typical ${esc(rangeText(m))}</span>` : ''}<span class="scan-tag" hidden>from report</span></span>
      <span class="unit-input">
        <input type="number" step="any" inputmode="decimal" name="m:${esc(m.id)}" value="${isNum(base.values[m.id]) ? base.values[m.id] : ''}">
        <span class="unit">${esc(m.unit)}</span>
      </span>
    </label>`).join('');

  const scanBox = window.LabReader
    ? `<div class="scan-box">
        <div class="scan-row">
          <div class="scan-copy">
            <strong>Read it from your report</strong>
            <p>Take a photo, or pick a screenshot or PDF. It's read on this device and the file isn't uploaded anywhere.</p>
          </div>
          <button type="button" class="btn" id="scan-btn">${icon('camera')}Photo or PDF</button>
          <input type="file" id="scan-file" accept="image/*,application/pdf,.pdf" hidden>
        </div>
        <div class="scan-status" id="scan-status" role="status" aria-live="polite" hidden>
          <p id="scan-msg"></p>
          <div class="scan-bar" id="scan-bar" hidden><span></span></div>
        </div>
        <details class="scan-text" id="scan-text" hidden><summary>Show the text it read</summary><pre></pre></details>
      </div>`
    : '';

  openDialog({
    title: existing ? 'Edit blood work' : 'Add blood work',
    body: `
      ${scanBox}
      <div class="row2">
        <label class="f">Date of blood draw<input type="date" name="date" value="${esc(base.date)}" max="${todayKey()}" required><span class="hint" id="draw-hint"></span></label>
        <label class="f"><span>Lab <span class="hint">(optional)</span></span><input type="text" name="lab" value="${esc(base.lab)}" placeholder="Quest, LabCorp…"></label>
      </div>
      <p class="muted small">Fill in what's on your report and leave the rest blank. Hide markers you never test in Settings.</p>
      <div class="marker-grid">${fields}</div>
      <label class="f">Notes<textarea name="notes" rows="2" placeholder="Fasting? Time of draw? Anything else">${esc(base.notes)}</textarea></label>`,
    saveLabel: existing ? 'Save changes' : 'Save results',
    onOpen(form) {
      const update = () => {
        const k = form.date.value;
        const after = DATE_RE.test(k) ? daysAfterShot(k) : null;
        $('#draw-hint', form).textContent = after == null ? '' : after === 0 ? 'Same day as a shot' : `${plural(after, 'day')} after your last shot`;
      };
      let dateTouched = !!existing;
      form.date.addEventListener('input', () => { dateTouched = true; update(); });
      update();
      // Editing a highlighted value means it's been checked: drop the highlight.
      form.addEventListener('input', (e) => {
        const label = e.target.closest('.from-scan');
        if (!label) return;
        label.classList.remove('from-scan');
        const tag = $('.scan-tag', label);
        if (tag) tag.hidden = true;
      });
      const scanBtn = $('#scan-btn', form);
      const fileInput = $('#scan-file', form);
      if (scanBtn && fileInput) {
        scanBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', () => {
          const file = fileInput.files[0];
          fileInput.value = '';
          if (file) scanReport(form, file, { setDate: !dateTouched, onDate: update });
        });
      }
    },
    onSave(fd) {
      const values = {};
      for (const m of markers) {
        const v = numOrNull(fd.get(`m:${m.id}`));
        if (v != null) values[m.id] = v;
      }
      const date = fd.get('date');
      if (!DATE_RE.test(date)) { toast('Pick a date.', true); return false; }
      if (!Object.keys(values).length) { toast('Enter at least one result.', true); return false; }
      const rec = {
        id: existing?.id || uid(),
        date,
        lab: String(fd.get('lab') || '').trim(),
        notes: String(fd.get('notes') || '').trim(),
        values,
        createdAt: existing?.createdAt || Date.now(),
      };
      if (existing) state.labs = state.labs.map((x) => (x.id === existing.id ? rec : x));
      else state.labs.push(rec);
      save();
      render();
      toast(existing ? 'Results updated' : 'Results saved');
    },
    onDelete: existing
      ? () => {
          if (!confirm(`Delete the blood work from ${fmtDateYear(existing.date)}?`)) return false;
          state.labs = state.labs.filter((x) => x.id !== existing.id);
          save();
          render();
          toast('Results deleted');
        }
      : null,
  });
}

/** Reads a lab report photo/PDF and fills the empty boxes of the open lab form. */
async function scanReport(form, file, { setDate, onDate }) {
  const status = $('#scan-status', form);
  const msg = $('#scan-msg', form);
  const bar = $('#scan-bar', form);
  const btn = $('#scan-btn', form);
  const details = $('#scan-text', form);
  const fill = bar.firstElementChild;
  const showProgress = ({ message, progress }) => {
    msg.textContent = message;
    bar.hidden = false;
    bar.classList.toggle('indeterminate', progress == null);
    fill.style.width = progress == null ? '' : `${Math.round(progress * 100)}%`;
  };
  status.hidden = false;
  status.className = 'scan-status';
  details.hidden = true;
  btn.disabled = true;
  showProgress({ message: 'Starting…', progress: null });

  try {
    const out = await window.LabReader.readLabReport(file, state.markers, showProgress);
    if (!form.isConnected) return;
    bar.hidden = true;
    const text = out.text.trim();
    details.hidden = !text;
    $('pre', details).textContent = text;

    let filled = 0;
    let kept = 0;
    const converted = [];
    for (const r of out.results) {
      const input = form.elements[`m:${r.id}`];
      if (!input) continue;
      if (input.value.trim() !== '') {
        if (numOrNull(input.value) !== r.value) kept++;
        continue;
      }
      input.value = r.value;
      const label = input.closest('label');
      label.hidden = false;
      label.classList.add('from-scan');
      $('.scan-tag', label).hidden = false;
      filled++;
      if (r.convertedFrom && r.convertedFrom !== 'fraction') {
        const m = state.markers.find((x) => x.id === r.id);
        converted.push(`${m ? m.name : r.id} (from ${r.convertedFrom})`);
      }
    }
    const extras = [];
    if (out.date && setDate && out.date !== form.date.value) {
      form.date.value = out.date;
      form.date.closest('label').classList.add('from-scan');
      onDate();
      extras.push('the draw date');
    }
    if (out.lab && !form.lab.value.trim()) {
      form.lab.value = out.lab;
      extras.push('the lab');
    }

    const parts = [];
    if (filled) {
      parts.push(`Found ${plural(filled, 'result')}${extras.length ? ` and ${extras.join(' and ')}` : ''}. Check each highlighted number against your report, then save.`);
      if (converted.length) parts.push(`Converted to this app's units: ${converted.join(', ')}.`);
      if (kept) parts.push(`Kept ${plural(kept, 'number')} you had already typed.`);
      status.className = 'scan-status ok';
    } else if (out.results.length) {
      parts.push('Everything it found was already filled in.');
      status.className = 'scan-status ok';
    } else {
      parts.push(text
        ? "Couldn't match any results in that file. Tap \"Show the text it read\" to see what came through. A flat, sharp, well-lit photo works best, or a screenshot or PDF from your patient portal. You can also type the numbers below."
        : "Couldn't read any text from that file. Try a sharper photo with the page flat and well lit, or a screenshot or PDF from your patient portal.");
      status.className = 'scan-status warn';
    }
    msg.textContent = parts.join(' ');
  } catch (err) {
    console.error(err);
    if (!form.isConnected) return;
    bar.hidden = true;
    msg.textContent = err && err.message ? err.message : "Something went wrong reading that file.";
    status.className = 'scan-status err';
  } finally {
    btn.disabled = false;
  }
}

/* ---------------------------- History ---------------------------- */
function viewHistory() {
  const t = todayKey();
  const r = ui.historyRange;
  let start;
  if (r === 'all') {
    const first = [...Object.keys(state.daily), ...state.injections.map((i) => i.date)].sort()[0];
    start = first && first < addDays(t, -6) ? first : addDays(t, -6);
  } else {
    start = addDays(t, -(r - 1));
  }
  ui.historyStart = start;
  // A weekly score needs a few weeks to show a trend, so its chart covers at least 8 weeks.
  const scoreStart = start < addDays(t, -55) ? start : addDays(t, -55);
  ui.scoreStart = scoreStart;
  const keys = keysBetween(start, t);
  const s = summarize(keys);
  const entries = keys.filter((k) => state.daily[k]).reverse();
  const shots = new Set(state.injections.map((i) => i.date));
  const ranges = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year'], ['all', 'All']];

  return `
    <div class="page-head">
      <div><p class="eyebrow">History</p><h1>Your log</h1></div>
      <div class="range-picker" role="group" aria-label="Time range">
        ${ranges.map(([v, label]) => `<button type="button" data-action="history-range" data-value="${v}" data-fid="range-${v}" aria-pressed="${r === v}">${label}</button>`).join('')}
      </div>
    </div>
    <div class="stack">
      <div class="stats tiles">
        ${stat(s.avgFeel == null ? '—' : fmtNum(s.avgFeel, 1), s.avgFeel == null ? '' : '/10', 'Avg feel')}
        ${stat(s.workouts, `of ${s.workoutN}`, 'Workout days')}
        ${stat(s.ateWell, `of ${s.ateN}`, 'Ate well')}
        ${stat(s.logged, `of ${keys.length}`, 'Days checked in')}
      </div>
      <section class="card">
        ${cardHead('pulse', 'Weekly score', `<span class="muted small">${esc(fmtDateYear(scoreStart))} – ${esc(fmtDateYear(t))}</span>`)}
        <div class="chart" id="score-chart"></div>
        <p class="chart-note"><span class="band-key"></span> 70 and up = a good week · each point is your score for the 7 days ending that day${scoreStart < start ? ' · shows at least 8 weeks' : ''}</p>
      </section>
      <section class="card">
        ${cardHead('heart', 'Feel score', `<span class="muted small">${esc(fmtDateYear(start))} – ${esc(fmtDateYear(t))}</span>`)}
        <div class="chart" id="feel-chart"></div>
        <p class="chart-note"><span class="tri"></span> injection day · dotted line = days without a check-in</p>
      </section>
      <section class="card">
        ${cardHead('edit', 'Check-ins', `<span class="muted small">${plural(entries.length, 'day')}</span>`)}
        ${entries.length ? `<ul class="list">${entries.map((k) => dayRow(k, shots.has(k))).join('')}</ul>` : '<p class="empty">No check-ins in this period.</p>'}
      </section>
    </div>`;
}

function afterHistory() {
  mountScoreChart($('#score-chart'), ui.scoreStart, todayKey());
  mountFeelChart($('#feel-chart'), ui.historyStart, todayKey());
}

function dayRow(k, hadShot) {
  const d = state.daily[k];
  const tags = [];
  if (isNum(d.feel)) tags.push(`<span class="tag">Feel <b>${d.feel}</b>/10</span>`);
  if (typeof d.workout === 'boolean') {
    tags.push(`<span class="tag ${d.workout ? 'yes' : ''}">${icon(d.workout ? 'check' : 'x')}<span class="tag-text">${d.workout ? 'Worked out' : 'No workout'}${d.workoutNote ? `: ${esc(d.workoutNote)}` : ''}</span></span>`);
  }
  if (typeof d.ate === 'boolean') {
    tags.push(`<span class="tag ${d.ate ? 'yes' : ''}">${icon(d.ate ? 'check' : 'x')}<span class="tag-text">${d.ate ? 'Ate well' : "Didn't eat well"}${d.foodNote ? `: ${esc(d.foodNote)}` : ''}</span></span>`);
  }
  if (hadShot) tags.push(`<span class="tag shot">${icon('syringe')}Shot</span>`);
  return `<li>
    ${dateBadge(k)}
    <div class="main">
      <div class="title">${esc(fmtDate(k))}</div>
      ${tags.length ? `<div class="tags">${tags.join('')}</div>` : ''}
      ${d.notes ? `<div class="note">${esc(d.notes)}</div>` : ''}
    </div>
    <button class="icon-btn ghost" data-action="pick-day" data-value="${k}" aria-label="Edit ${esc(fmtDate(k))}">${icon('edit')}</button>
  </li>`;
}

/* ---------------------------- Settings ---------------------------- */
function viewSettings() {
  const s = state.settings;
  return `
    <div class="page-head"><div><p class="eyebrow">Settings</p><h1>Settings & backup</h1></div></div>
    <div class="stack settings-grid">
      <section class="card">
        ${cardHead('pulse', 'Weekly score')}
        <label class="f" style="max-width:260px">Workout goal
          <span class="unit-input"><input type="number" min="1" max="7" step="1" value="${s.workoutGoal}" data-action="setting" data-key="workoutGoal" data-type="int"><span class="unit">days a week</span></span>
        </label>
        <p class="muted small" style="margin-top:10px">Your score on the Today screen gives full workout points when you hit this many workout days in a week.</p>
      </section>

      <section class="card">
        ${cardHead('syringe', 'Injection schedule')}
        <div class="row2">
          <label class="f">Inject every
            <span class="unit-input"><input type="number" min="1" max="60" step="1" value="${s.intervalDays}" data-action="setting" data-key="intervalDays" data-type="int"><span class="unit">days</span></span>
          </label>
          <label class="f">Log shots in
            <select data-action="setting" data-key="doseUnit">
              <option value="ml" ${inMl() ? 'selected' : ''}>mL (what you draw)</option>
              <option value="mg" ${inMl() ? '' : 'selected'}>mg</option>
            </select>
          </label>
          <label class="f">Usual dose
            ${inMl() && s.concentration > 0
              ? `<span class="unit-input"><input type="number" min="0" step="any" value="${isNum(s.doseMg) ? +(s.doseMg / s.concentration).toFixed(3) : ''}" data-action="setting" data-key="doseMg" data-type="ml"><span class="unit">mL</span></span>`
              : `<span class="unit-input"><input type="number" min="0" step="any" value="${s.doseMg ?? ''}" data-action="setting" data-key="doseMg" data-type="num"><span class="unit">mg</span></span>`}
          </label>
          <label class="f">Vial strength
            <span class="unit-input"><input type="number" min="0" step="any" value="${s.concentration ?? ''}" data-action="setting" data-key="concentration" data-type="num"><span class="unit">mg/mL</span></span>
          </label>
        </div>
        <label class="f" style="margin-top:14px">Usual compound
          <input type="text" list="compounds" value="${esc(s.compound)}" data-action="setting" data-key="compound">
        </label>
        <label class="f" style="margin-top:14px">Injection sites <span class="hint">One per line. New shots suggest the next site in this order.</span>
          <textarea rows="4" data-action="setting" data-key="sites" data-type="lines">${esc(s.sites.join('\n'))}</textarea>
        </label>
        <p class="muted small" style="margin-top:10px">New injections start with the dose and compound from your last shot; the usual values above are used for your first one.</p>
      </section>

      <section class="card span-all">
        <div class="card-head"><h2 class="card-title"><span class="badge-i" aria-hidden="true">${icon('flask')}</span>Lab markers</h2><button class="btn small" data-action="add-marker">${icon('plus')}Add marker</button></div>
        <p class="muted small card-sub" style="margin-top:0">Ranges are common adult-male reference ranges. Every lab is different, so enter the range printed on your own report. Untick a marker to hide it from the entry form.</p>
        <div class="marker-head"><span>Show</span><span>Marker</span><span>Unit</span><span>Low</span><span>High</span><span></span></div>
        ${state.markers.map(markerRow).join('')}
      </section>

      <section class="card">
        ${cardHead('shield', 'Backup & export')}
        <p class="muted small" style="margin-bottom:12px">Your log is stored only in this browser on this device. ${s.lastExport ? `Last backup: ${esc(fmtDateYear(s.lastExport))}.` : 'No backup yet.'} Clearing your browser data deletes it, so keep a backup file.</p>
        <div class="btn-row">
          <button class="btn primary" data-action="export-json">${icon('download')}Download backup</button>
          <button class="btn" data-action="import-json">${icon('upload')}Restore from backup</button>
          <input type="file" id="import-file" accept="application/json,.json" hidden>
        </div>
        <p class="label" style="margin:18px 0 8px">Spreadsheet files (CSV)</p>
        <div class="btn-row">
          <button class="btn" data-action="export-csv" data-value="daily">${icon('download')}Daily check-ins</button>
          <button class="btn" data-action="export-csv" data-value="injections">${icon('download')}Injections</button>
          <button class="btn" data-action="export-csv" data-value="labs">${icon('download')}Blood work</button>
        </div>
      </section>

      <section class="card">
        ${cardHead('trash', 'Delete all data')}
        <p class="muted small" style="margin-bottom:12px">Removes every check-in, injection, lab result and setting from this browser. Download a backup first if you might want it back.</p>
        <button class="btn danger" data-action="wipe">${icon('trash')}Delete everything</button>
      </section>

      <p class="footnote span-all">TRT Tracker is a personal log, not medical advice. Talk to your doctor about your dose and your lab results.</p>
    </div>`;
}

function markerRow(m) {
  const id = esc(m.id);
  const name = esc(m.name);
  return `<div class="marker-row">
    <input type="checkbox" ${m.hidden ? '' : 'checked'} data-action="marker-edit" data-id="${id}" data-prop="show" aria-label="Show ${name}">
    <input type="text" value="${name}" data-action="marker-edit" data-id="${id}" data-prop="name" data-fid="mname-${id}" aria-label="Marker name">
    <input type="text" value="${esc(m.unit)}" data-action="marker-edit" data-id="${id}" data-prop="unit" placeholder="unit" aria-label="${name} unit">
    <input type="number" step="any" value="${m.low ?? ''}" data-action="marker-edit" data-id="${id}" data-prop="low" placeholder="low" aria-label="${name} range low">
    <input type="number" step="any" value="${m.high ?? ''}" data-action="marker-edit" data-id="${id}" data-prop="high" placeholder="high" aria-label="${name} range high">
    ${m.custom ? `<button class="icon-btn ghost" data-action="delete-marker" data-id="${id}" aria-label="Delete ${name}">${icon('trash')}</button>` : '<span></span>'}
  </div>`;
}

/* =========================================================================
   Charts (hand-drawn SVG, single series, crosshair tooltip, keyboard support)
   ========================================================================= */
function niceScale(lo, hi, count = 5) {
  if (lo === hi) {
    lo = lo === 0 ? 0 : lo * 0.8;
    hi = hi === 0 ? 1 : hi * 1.2;
    if (lo > hi) [lo, hi] = [hi, lo];
  }
  const rough = (hi - lo) / (count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return { min, max, ticks };
}

/**
 * o = { start, end, points:[{k,y}], yDomain:[min,max], yTicks, band:{low,high}|null,
 *       markers:[k], snap:'day'|'points', maxGap, format(v), tooltip(k)->{title, rows:[{value,label}]}, ariaLabel }
 */
function mountLineChart(el, o) {
  const ctx = { idx: -1, w: 0 };
  el.tabIndex = 0;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', `${o.ariaLabel}. Use the left and right arrow keys to read values.`);

  function draw() {
    const W = Math.max(260, el.clientWidth);
    const H = o.height || 210;
    ctx.w = el.clientWidth;
    const m = { l: 40, r: 16, t: 16, b: 38 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const days = Math.max(1, diffDays(o.start, o.end));
    const X = (k) => m.l + (diffDays(o.start, k) / days) * iw;
    const [y0, y1] = o.yDomain;
    const Y = (v) => m.t + ih - ((v - y0) / (y1 - y0)) * ih;
    const P = o.points;
    const f = o.format || String;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">`;

    if (o.band && (o.band.low != null || o.band.high != null)) {
      const top = Y(Math.min(o.band.high ?? y1, y1));
      const bot = Y(Math.max(o.band.low ?? y0, y0));
      if (bot > top) {
        s += `<rect class="band" x="${m.l}" y="${top}" width="${iw}" height="${bot - top}"/>`;
        s += `<text class="band-label" x="${m.l + 6}" y="${top + 13}">${esc(o.band.label || 'Typical range')}</text>`;
      }
    }
    for (const t of o.yTicks) {
      const y = Y(t);
      s += `<line class="grid" x1="${m.l}" x2="${m.l + iw}" y1="${y}" y2="${y}"/>`;
      s += `<text class="tick" x="${m.l - 8}" y="${y}" dy="0.32em" text-anchor="end">${esc(f(t))}</text>`;
    }
    s += `<line class="axis" x1="${m.l}" x2="${m.l + iw}" y1="${m.t + ih}" y2="${m.t + ih}"/>`;

    // X ticks
    const nT = Math.max(2, Math.min(6, Math.floor(iw / 95)));
    const seen = new Set();
    for (let i = 0; i < nT; i++) {
      const k = addDays(o.start, Math.round((i * days) / (nT - 1)));
      if (seen.has(k)) continue;
      seen.add(k);
      const anchor = i === 0 ? 'start' : i === nT - 1 ? 'end' : 'middle';
      s += `<text class="tick" x="${X(k)}" y="${m.t + ih + 26}" text-anchor="${anchor}">${esc(days > 330 ? fmtMonthYear(k) : fmtDateShort(k))}</text>`;
    }

    // Injection markers along the baseline
    for (const k of o.markers || []) {
      const x = X(k);
      const yb = m.t + ih;
      s += `<path class="marker" d="M${x - 4},${yb + 10} L${x + 4},${yb + 10} L${x},${yb + 3} Z"/>`;
    }

    // Line: solid between consecutive days, dotted across gaps
    let solid = '';
    let dotted = '';
    P.forEach((p, i) => {
      const x = X(p.k);
      const y = Y(p.y);
      if (i === 0) { solid += `M${x},${y}`; return; }
      const prev = P[i - 1];
      if (o.maxGap && diffDays(prev.k, p.k) > o.maxGap) {
        dotted += `M${X(prev.k)},${Y(prev.y)}L${x},${y}`;
        solid += `M${x},${y}`;
      } else {
        solid += `L${x},${y}`;
      }
    });
    if (dotted) s += `<path class="line gap" d="${dotted}"/>`;
    s += `<path class="line" d="${solid}"/>`;

    // Dots (skipped when too dense to read, except isolated points)
    const dense = o.dots === false || (P.length > 1 && iw / Math.max(1, days) < 9);
    P.forEach((p, i) => {
      const isolated =
        (i === 0 || (o.maxGap && diffDays(P[i - 1].k, p.k) > o.maxGap)) &&
        (i === P.length - 1 || (o.maxGap && diffDays(p.k, P[i + 1].k) > o.maxGap));
      if (!dense || isolated) s += `<circle class="dot" cx="${X(p.k)}" cy="${Y(p.y)}" r="4"/>`;
    });

    // Direct label on the latest point
    if (P.length) {
      const p = P[P.length - 1];
      const x = X(p.k);
      const y = Y(p.y);
      const ly = y - 11 < m.t - 2 ? y + 19 : y - 11;
      const anchor = x > m.l + iw - 24 ? 'end' : x < m.l + 24 ? 'start' : 'middle';
      s += `<text class="direct" x="${x}" y="${ly}" text-anchor="${anchor}">${esc(f(p.y))}</text>`;
    }

    s += `<line class="crosshair" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" visibility="hidden"/>`;
    s += `<circle class="hover-dot" r="6" cx="0" cy="0" visibility="hidden"/>`;
    s += '</svg><div class="tooltip" hidden></div>';
    el.innerHTML = s;

    const svg = el.querySelector('svg');
    const ch = svg.querySelector('.crosshair');
    const hd = svg.querySelector('.hover-dot');
    const tip = el.querySelector('.tooltip');
    const snaps = o.snap === 'day' ? keysBetween(o.start, o.end) : P.map((p) => p.k);
    const pointByKey = new Map(P.map((p) => [p.k, p]));

    ctx.count = snaps.length;
    ctx.defaultIdx = P.length ? Math.max(0, snaps.lastIndexOf(P[P.length - 1].k)) : snaps.length - 1;
    ctx.nearest = (px) => {
      if (o.snap === 'day') return Math.max(0, Math.min(snaps.length - 1, Math.round(((px - m.l) / iw) * days)));
      let best = 0;
      let bd = Infinity;
      snaps.forEach((k, i) => {
        const d = Math.abs(X(k) - px);
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    };
    ctx.show = (i) => {
      if (!snaps.length) return;
      ctx.idx = i;
      const k = snaps[i];
      const x = X(k);
      ch.setAttribute('x1', x);
      ch.setAttribute('x2', x);
      ch.setAttribute('visibility', 'visible');
      const p = pointByKey.get(k);
      if (p) {
        hd.setAttribute('cx', x);
        hd.setAttribute('cy', Y(p.y));
        hd.setAttribute('visibility', 'visible');
      } else {
        hd.setAttribute('visibility', 'hidden');
      }
      const { title, rows } = o.tooltip(k);
      const t = document.createElement('div');
      t.className = 'tt-title';
      t.textContent = title;
      const kids = [t];
      for (const r of rows) {
        const row = document.createElement('div');
        row.className = 'tt-row';
        const v = document.createElement('strong');
        v.textContent = r.value;
        const l = document.createElement('span');
        l.textContent = r.label;
        row.append(v, l);
        kids.push(row);
      }
      tip.replaceChildren(...kids);
      tip.hidden = false;
      const tw = tip.offsetWidth;
      let left = x + 14;
      if (left + tw > W) left = x - 14 - tw;
      tip.style.left = `${Math.max(0, Math.min(W - tw, left))}px`;
      tip.style.top = `${m.t}px`;
    };
    ctx.hide = () => {
      ctx.idx = -1;
      ch.setAttribute('visibility', 'hidden');
      hd.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    };
  }

  const onMove = (e) => {
    const r = el.getBoundingClientRect();
    ctx.show(ctx.nearest(e.clientX - r.left));
  };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerdown', onMove);
  el.addEventListener('pointerleave', () => { if (document.activeElement !== el) ctx.hide(); });
  el.addEventListener('focus', () => ctx.show(ctx.idx >= 0 ? ctx.idx : ctx.defaultIdx));
  el.addEventListener('blur', () => ctx.hide());
  el.addEventListener('keydown', (e) => {
    if (!ctx.count) return;
    let i = ctx.idx < 0 ? ctx.defaultIdx : ctx.idx;
    if (e.key === 'ArrowLeft') i = Math.max(0, i - 1);
    else if (e.key === 'ArrowRight') i = Math.min(ctx.count - 1, i + 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = ctx.count - 1;
    else if (e.key === 'Escape') { ctx.hide(); return; }
    else return;
    e.preventDefault();
    ctx.show(i);
  });

  draw();
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => { if (el.clientWidth !== ctx.w) draw(); });
    ro.observe(el);
    cleanups.push(() => ro.disconnect());
  }
}

function mountFeelChart(el, start, end) {
  if (!el) return;
  const keys = keysBetween(start, end);
  const points = keys.filter((k) => isNum(state.daily[k]?.feel)).map((k) => ({ k, y: state.daily[k].feel }));
  const shots = state.injections.filter((i) => i.date >= start && i.date <= end);
  if (!points.length) {
    el.innerHTML = '<p class="empty">No feel scores in this period yet. Rate how you feel on the Today tab and your trend shows up here.</p>';
    el.removeAttribute('tabindex');
    return;
  }
  mountLineChart(el, {
    start,
    end,
    points,
    snap: 'day',
    maxGap: 1,
    yDomain: [0, 10],
    yTicks: [0, 2, 4, 6, 8, 10],
    markers: [...new Set(shots.map((i) => i.date))],
    ariaLabel: `Feel score, 1 to 10, from ${fmtDateYear(start)} to ${fmtDateYear(end)}`,
    tooltip(k) {
      const d = state.daily[k];
      const rows = [];
      if (d && isNum(d.feel)) rows.push({ value: `${d.feel}/10`, label: 'feel' });
      if (d && typeof d.workout === 'boolean') rows.push({ value: d.workout ? 'Yes' : 'No', label: 'worked out' });
      if (d && typeof d.ate === 'boolean') rows.push({ value: d.ate ? 'Yes' : 'No', label: 'ate well' });
      for (const i of shots.filter((x) => x.date === k)) rows.push({ value: shotAmount(i), label: 'injection' });
      if (!rows.length) rows.push({ value: '—', label: 'no check-in' });
      return { title: fmtDate(k), rows };
    },
  });
}

/** Rolling weekly score: each day's point is the score for the 7 days ending that day (what Today showed then). */
function mountScoreChart(el, start, end) {
  if (!el) return;
  const scores = new Map();
  for (const k of keysBetween(start, end)) {
    const w = weeklyScore(k);
    if (w) scores.set(k, w);
  }
  if (!scores.size) {
    el.innerHTML = '<p class="empty">Your weekly score shows up here once you\'ve rated how you feel on at least 2 days in a week.</p>';
    el.removeAttribute('tabindex');
    return;
  }
  const shots = state.injections.filter((i) => i.date >= start && i.date <= end);
  mountLineChart(el, {
    start,
    end,
    points: [...scores].map(([k, w]) => ({ k, y: w.score })),
    snap: 'day',
    maxGap: 1,
    yDomain: [0, 100],
    yTicks: [0, 25, 50, 75, 100],
    band: { low: 70, high: 100, label: 'Good week' },
    dots: false,
    markers: [...new Set(shots.map((i) => i.date))],
    ariaLabel: `Weekly score, 0 to 100, from ${fmtDateYear(start)} to ${fmtDateYear(end)}`,
    tooltip(k) {
      const w = scores.get(k);
      if (!w) return { title: `Week to ${fmtDate(k)}`, rows: [{ value: '—', label: 'fewer than 2 feel ratings' }] };
      return {
        title: `Week to ${fmtDate(k)}`,
        rows: [
          { value: `${w.score}/100`, label: scoreBand(w.score).toLowerCase() },
          ...w.parts.map((p) => ({ value: `${p.points}/${p.max}`, label: p.label.toLowerCase() })),
        ],
      };
    },
  });
}

function mountLabChart(el, marker) {
  const labs = [...state.labs].filter((l) => isNum(l.values[marker.id])).sort((a, b) => -byDateDesc(a, b));
  if (!labs.length) {
    el.innerHTML = `<p class="empty">No ${esc(marker.name)} results yet.</p>`;
    return;
  }
  const vals = labs.map((l) => l.values[marker.id]);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (marker.low != null) lo = Math.min(lo, marker.low);
  if (marker.high != null) hi = Math.max(hi, marker.high);
  const { min, max, ticks } = niceScale(lo, hi, 5);

  let start = labs[0].date;
  let end = labs[labs.length - 1].date;
  const span = diffDays(start, end);
  const padDays = span < 14 ? 15 : Math.max(3, Math.round(span * 0.05));
  start = addDays(start, -padDays);
  end = addDays(end, padDays);

  // One point per date (if two draws share a date, the latest entry wins).
  const byDate = new Map();
  labs.forEach((l) => byDate.set(l.date, l));
  const points = [...byDate.values()].map((l) => ({ k: l.date, y: l.values[marker.id] }));

  mountLineChart(el, {
    start,
    end,
    points,
    snap: 'points',
    yDomain: [min, max],
    yTicks: ticks,
    band: marker.low != null || marker.high != null ? { low: marker.low, high: marker.high } : null,
    format: (v) => fmtNum(v, 2),
    ariaLabel: `${marker.name} results over time`,
    tooltip(k) {
      const l = byDate.get(k);
      const v = l.values[marker.id];
      const f = flagOf(marker, v);
      const rows = [{ value: `${fmtNum(v, 2)} ${marker.unit}`.trim(), label: marker.name }];
      if (f) rows.push({ value: f === 'high' ? '▲ High' : f === 'low' ? '▼ Low' : '✓ In range', label: `typical ${rangeText(marker)}` });
      const after = daysAfterShot(k);
      if (after != null) rows.push({ value: after === 0 ? 'Shot day' : `Day ${after}`, label: 'after injection' });
      if (l.lab) rows.push({ value: l.lab, label: '' });
      return { title: fmtDateYear(k), rows };
    },
  });
}

/* =========================================================================
   Dialog, toast, files
   ========================================================================= */
function openDialog({ title, body, onSave, onDelete, saveLabel = 'Save', onOpen }) {
  dlg.innerHTML = `
    <form class="dlg">
      <div class="dlg-head">
        <h2 id="dlg-title">${esc(title)}</h2>
        <button type="button" class="icon-btn ghost" data-close aria-label="Close">${icon('x')}</button>
      </div>
      <div class="dlg-body">${body}</div>
      <div class="dlg-foot">
        ${onDelete ? `<button type="button" class="btn danger" data-delete>${icon('trash')}Delete</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-close>Cancel</button>
        <button type="submit" class="btn primary">${esc(saveLabel)}</button>
      </div>
    </form>`;
  dlg.setAttribute('aria-labelledby', 'dlg-title');
  const form = $('form', dlg);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (onSave(new FormData(form)) !== false) dlg.close();
  });
  $$('[data-close]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
  const del = $('[data-delete]', dlg);
  if (del) del.addEventListener('click', () => { if (onDelete() !== false) dlg.close(); });
  dlg.showModal();
  if (onOpen) onOpen(form);
}
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

let toastTimer;
function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show${isError ? ' err' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, isError ? 4000 : 2200);
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportJson() {
  state.settings.lastExport = todayKey();
  save();
  const payload = { app: 'trt-tracker', exportedAt: new Date().toISOString(), ...state };
  download(`trt-tracker-backup-${todayKey()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  toast('Backup downloaded');
  render();
}

/**
 * An import file ({kind: 'add' or 'labs', labs?, markers?, injections?}) adds to what's here
 * instead of replacing it.
 * Labs: markers match by id, then by name. A built-in marker still on its default range takes the
 * range printed by the lab. Values already entered for a draw date are kept.
 * Injections: {date, volumeMl} (or doseMg). The dose in mg is worked out from the strength in
 * Settings, and the compound comes from Settings too. A week that already has a shot within 3 days
 * of the date is skipped, so nothing is counted twice.
 */
function importAdditions(raw) {
  let inc;
  try { inc = normalize(raw); } catch { inc = null; }
  const shotsIn = (Array.isArray(raw.injections) ? raw.injections : []).filter((i) => isObj(i) && DATE_RE.test(i.date));
  if (!inc || (!inc.labs.length && !shotsIn.length)) { toast('That file has nothing to add.', true); return; }

  const fileIds = new Set((Array.isArray(raw.markers) ? raw.markers : []).map((m) => m && m.id));
  const idMap = {};
  const newMarkers = [];
  const ranged = [];
  for (const m of inc.markers.filter((x) => fileIds.has(x.id))) {
    const name = m.name.trim().toLowerCase();
    const have = state.markers.find((x) => x.id === m.id) || state.markers.find((x) => x.name.trim().toLowerCase() === name);
    if (!have) { newMarkers.push({ ...m, hidden: false, custom: true }); idMap[m.id] = m.id; continue; }
    idMap[m.id] = have.id;
    const def = DEFAULT_MARKERS.find((d) => d.id === have.id);
    if (def && have.low === def.low && have.high === def.high && (m.low !== def.low || m.high !== def.high)) ranged.push([have, m]);
  }
  for (const m of state.markers) if (!(m.id in idMap)) idMap[m.id] = m.id;

  const adds = [];
  for (const l of inc.labs) {
    const values = {};
    for (const [k, v] of Object.entries(l.values)) if (idMap[k]) values[idMap[k]] = v;
    const have = state.labs.find((x) => x.date === l.date);
    const fresh = Object.keys(values).filter((k) => !have || !isNum(have.values[k]));
    if (fresh.length) adds.push({ l, have, values, fresh });
  }

  const s = state.settings;
  const conc = isNum(s.concentration) && s.concentration > 0 ? s.concentration : null;
  const shots = [];
  let skipped = 0;
  for (const i of [...shotsIn].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if ([...state.injections, ...shots].some((x) => Math.abs(diffDays(x.date, i.date)) <= 3)) { skipped++; continue; }
    const ml = numOrNull(i.volumeMl);
    const doseMg = isNum(i.doseMg) ? i.doseMg : ml != null && conc ? +(ml * conc).toFixed(2) : null;
    shots.push({
      id: uid(), date: i.date, compound: str(i.compound) || s.compound, doseMg,
      concentration: isNum(i.concentration) ? i.concentration : conc, site: str(i.site),
      notes: str(i.notes) || (doseMg == null && ml != null ? `${fmtNum(ml, 2)} mL` : ''), createdAt: Date.now(),
    });
  }

  if (!adds.length && !shots.length) { toast('Everything in that file is already in the app.'); return; }

  const what = [];
  if (adds.length) what.push(`${plural(adds.reduce((n, a) => n + a.fresh.length, 0), 'lab result')} from ${plural(adds.length, 'blood draw')} (${adds.map((a) => fmtDateYear(a.l.date)).join(', ')})`);
  if (shots.length) what.push(`${plural(shots.length, 'injection')}, ${fmtDateYear(shots[0].date)} to ${fmtDateYear(shots[shots.length - 1].date)}`);
  let msg = `Add ${what.join(' and ')}?`;
  if (newMarkers.length && adds.length) msg += `\n\nNew markers: ${newMarkers.map((m) => m.name).join(', ')}.`;
  if (ranged.length && adds.length) msg += `\n\nUses your lab's ranges for ${ranged.map(([h]) => h.name).join(', ')}.`;
  if (shots.length) {
    const doses = new Map();
    for (const x of shots) {
      const ml = numOrNull(shotsIn.find((i) => i.date === x.date)?.volumeMl);
      const label = `${ml != null ? `${fmtNum(ml, 2)} mL` : ''}${ml != null && x.doseMg != null ? ' = ' : ''}${x.doseMg != null ? `${fmtNum(x.doseMg)} mg` : ''}` || 'no dose';
      doses.set(label, (doses.get(label) || 0) + 1);
    }
    msg += `\n\nShots: ${[...doses].map(([label, n]) => `${n} × ${label}`).join(', ')}`;
    msg += conc ? ` (mg worked out at ${fmtNum(conc)} mg/mL from Settings).` : '. Set your vial strength in Settings to see the dose in mg.';
  }
  if (skipped) msg += `\n\nSkips ${plural(skipped, 'week')} you already logged.`;
  msg += '\n\nNothing you already entered is changed.';
  if (!confirm(msg)) return;

  state.injections.push(...shots);
  state.markers.push(...(adds.length ? newMarkers : []));
  if (!adds.length) ranged.length = 0;
  for (const [have, m] of ranged) { have.low = m.low; have.high = m.high; }
  for (const a of adds) {
    if (a.have) {
      for (const k of a.fresh) a.have.values[k] = a.values[k];
      if (!a.have.lab && a.l.lab) a.have.lab = a.l.lab;
    } else {
      const values = {};
      for (const k of a.fresh) values[k] = a.values[k];
      state.labs.push({ id: uid(), date: a.l.date, lab: a.l.lab, notes: a.l.notes, values, createdAt: Date.now() });
    }
  }
  save();
  render();
  toast(`Added ${[adds.length ? plural(adds.length, 'blood draw') : '', shots.length ? plural(shots.length, 'injection') : ''].filter(Boolean).join(' and ')}`);
}

async function importJson(file) {
  if (!file) return;
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { raw = null; }
  if (isObj(raw) && (raw.kind === 'add' || raw.kind === 'labs')) { importAdditions(raw); return; }
  try {
    const data = normalize(raw);
    const summary = `${plural(Object.keys(data.daily).length, 'check-in')}, ${plural(data.injections.length, 'injection')} and ${plural(data.labs.length, 'blood draw')}`;
    if (!confirm(`Replace everything in this browser with this backup?\n\nThe backup has ${summary}.`)) return;
    state = data;
    save();
    render();
    toast('Backup restored');
  } catch (err) {
    console.error(err);
    toast("That file isn't a TRT Tracker backup.", true);
  }
}

function csvCell(v) {
  if (v == null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // keep spreadsheets from running it as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportCsv(kind) {
  const yn = (v) => (v === true ? 'yes' : v === false ? 'no' : '');
  const asc = (arr) => [...arr].sort((a, b) => -byDateDesc(a, b));
  let rows;
  if (kind === 'daily') {
    rows = [['date', 'feel_1_to_10', 'worked_out', 'workout_note', 'ate_well', 'food_note', 'notes']];
    for (const k of Object.keys(state.daily).sort()) {
      const d = state.daily[k];
      rows.push([k, d.feel ?? '', yn(d.workout), d.workoutNote ?? '', yn(d.ate), d.foodNote ?? '', d.notes ?? '']);
    }
  } else if (kind === 'injections') {
    rows = [['date', 'compound', 'dose_mg', 'concentration_mg_per_ml', 'volume_ml', 'site', 'notes']];
    for (const i of asc(state.injections)) {
      const vol = isNum(i.doseMg) && isNum(i.concentration) && i.concentration > 0 ? +(i.doseMg / i.concentration).toFixed(3) : '';
      rows.push([i.date, i.compound, i.doseMg ?? '', i.concentration ?? '', vol, i.site, i.notes]);
    }
  } else {
    const ms = state.markers.filter((m) => state.labs.some((l) => isNum(l.values[m.id])));
    rows = [['date', 'lab', 'days_after_injection', ...ms.map((m) => (m.unit ? `${m.name} (${m.unit})` : m.name)), 'notes']];
    for (const l of asc(state.labs)) rows.push([l.date, l.lab, daysAfterShot(l.date) ?? '', ...ms.map((m) => l.values[m.id] ?? ''), l.notes]);
  }
  const names = { daily: 'daily-checkins', injections: 'injections', labs: 'blood-work' };
  download(`trt-${names[kind] || kind}-${todayKey()}.csv`, `\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`, 'text/csv;charset=utf-8');
  toast('CSV downloaded');
}

/* =========================================================================
   Events
   ========================================================================= */
view.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || !view.contains(el) || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return;
  const a = el.dataset.action;
  switch (a) {
    case 'day-prev':
      ui.date = addDays(ui.date, -1);
      render();
      break;
    case 'day-next':
      if (ui.date < todayKey()) { ui.date = addDays(ui.date, 1); render(); }
      break;
    case 'pick-day':
      ui.date = el.dataset.value;
      if (ui.tab !== 'today') location.hash = '#today';
      else {
        render();
        // On a phone the check-in sits above the week tiles: bring it into view.
        const card = $('#checkin-h')?.closest('.card');
        if (card && card.getBoundingClientRect().top < 0) {
          card.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        }
      }
      break;
    case 'feel': {
      const n = Number(el.dataset.value);
      setDay(ui.date, { feel: getDay(ui.date).feel === n ? null : n });
      render();
      break;
    }
    case 'yn': {
      const f = el.dataset.field;
      const v = el.dataset.value === 'true';
      setDay(ui.date, { [f]: getDay(ui.date)[f] === v ? null : v });
      render();
      break;
    }
    case 'clear-day':
      if (confirm(`Clear everything logged for ${fmtDate(ui.date)}?`)) {
        delete state.daily[ui.date];
        save();
        render();
        toast('Day cleared');
      }
      break;
    case 'add-injection':
      injectionDialog();
      break;
    case 'edit-injection':
      injectionDialog(state.injections.find((i) => i.id === el.dataset.id));
      break;
    case 'add-lab':
      labDialog();
      break;
    case 'edit-lab':
      labDialog(state.labs.find((l) => l.id === el.dataset.id));
      break;
    case 'history-range':
      ui.historyRange = el.dataset.value === 'all' ? 'all' : Number(el.dataset.value);
      render();
      break;
    case 'export-json':
      exportJson();
      break;
    case 'import-json':
      $('#import-file').click();
      break;
    case 'import-labs':
      $('#lab-import-file').click();
      break;
    case 'share-score':
      shareScore();
      break;
    case 'export-csv':
      exportCsv(el.dataset.value);
      break;
    case 'add-marker': {
      const id = `c_${uid().replace(/-/g, '').slice(0, 10)}`;
      state.markers.push({ id, name: 'New marker', unit: '', low: null, high: null, hidden: false, custom: true });
      save();
      render();
      const input = view.querySelector(`[data-fid="mname-${CSS.escape(id)}"]`);
      if (input) { input.focus(); input.select(); }
      break;
    }
    case 'delete-marker': {
      const m = state.markers.find((x) => x.id === el.dataset.id);
      if (!m) break;
      const used = state.labs.filter((l) => isNum(l.values[m.id])).length;
      const msg = used
        ? `Delete "${m.name}"? Its value will also be removed from ${plural(used, 'blood draw')}.`
        : `Delete "${m.name}"?`;
      if (!confirm(msg)) break;
      state.markers = state.markers.filter((x) => x.id !== m.id);
      state.labs.forEach((l) => { delete l.values[m.id]; });
      save();
      render();
      toast('Marker deleted');
      break;
    }
    case 'wipe':
      if (confirm('Delete ALL check-ins, injections, lab results and settings from this browser?\n\nThis cannot be undone.')) {
        state = defaultState();
        save();
        ui.date = todayKey();
        render();
        toast('All data deleted');
      }
      break;
    default:
      break;
  }
});

// Free-text fields on the check-in save as you type (no re-render, so the cursor stays put).
view.addEventListener('input', (e) => {
  const el = e.target;
  if (ui.tab !== 'today' || !el.dataset.field || el.dataset.action) return;
  setDay(ui.date, { [el.dataset.field]: el.value });
  const badge = $('#save-state');
  if (badge) {
    const logged = !!state.daily[ui.date];
    badge.className = `save-state ${logged ? 'saved' : ''}`;
    badge.innerHTML = logged ? `${icon('check')}Saved` : 'Not logged yet';
  }
});

view.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'import-file' || el.id === 'lab-import-file') {
    importJson(el.files[0]).finally(() => { el.value = ''; });
    return;
  }
  const a = el.dataset.action;
  if (a === 'day-pick') {
    if (DATE_RE.test(el.value)) {
      ui.date = el.value > todayKey() ? todayKey() : el.value;
      render();
    }
  } else if (a === 'lab-marker') {
    ui.labMarker = el.value;
    render();
  } else if (a === 'setting') {
    const key = el.dataset.key;
    const type = el.dataset.type;
    let v = el.value;
    if (type === 'int') { v = clampInt(v, Number(el.min) || 1, Number(el.max) || 60, state.settings[key]); el.value = v; }
    else if (type === 'num') v = numOrNull(v);
    else if (type === 'ml') { const ml = numOrNull(v); v = ml == null ? null : +(ml * state.settings.concentration).toFixed(2); } // kept in mg
    else if (type === 'lines') v = v.split('\n').map((x) => x.trim()).filter(Boolean);
    else v = v.trim();
    state.settings[key] = v;
    save();
    if (key === 'doseUnit') render();
    toast('Saved');
  } else if (a === 'marker-edit') {
    const m = state.markers.find((x) => x.id === el.dataset.id);
    if (!m) return;
    const p = el.dataset.prop;
    if (p === 'show') m.hidden = !el.checked;
    else if (p === 'low' || p === 'high') m[p] = numOrNull(el.value);
    else if (p === 'name') { m.name = el.value.trim() || m.name; el.value = m.name; }
    else m[p] = el.value.trim();
    save();
    toast('Saved');
  }
});

window.addEventListener('hashchange', () => {
  route();
  window.scrollTo(0, 0);
});

// Another tab changed the data: reload it.
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) {
    state = load();
    render();
  }
});

// If the app stays open past midnight, move "today" along.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const t = todayKey();
  if (t !== lastSeenToday) {
    if (ui.date === lastSeenToday) ui.date = t;
    lastSeenToday = t;
    if (!dlg.open) render();
  }
});

/* =========================================================================
   Start
   ========================================================================= */
$$('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
$('#compounds').innerHTML = COMPOUNDS.map((c) => `<option value="${esc(c)}"></option>`).join('');
route();
if (loadProblem) toast("Couldn't read your saved data. A copy was kept in browser storage.", true);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
