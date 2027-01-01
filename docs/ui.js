// Kleine Helfer für Oberfläche, Dialoge und Kurven. Text kommt immer als Textknoten hinein, nie als HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'style') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c != null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
export function s(tag, props = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}
const PATHS = {
  Training: 'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12', Übungen: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  Eintragen: 'M12 5v14M5 12h14', Verlauf: 'M3 17l6-6 4 4 8-9', haken: 'M5 12.5l4.5 4.5L19 7.5', runter: 'M7 10l5 5 5-5',
  frei: 'M2 12h20M5 8v8M8.5 5.5v13M15.5 5.5v13M19 8v8', geraet: 'M5 3h14M12 3v6M7 9h10v4H7zM7 13h10v4H7zM7 17h10v4H7z', koerper: 'M3 4h18M7 4v5l5 3 5-3V4M12 7.5h.01M12 12v5l-2.5 4M12 17l2.5 4',
  waage: 'M4 5h16v15H4zM8.5 10a5 5 0 017 0M12 11l1.5-2', lauf: 'M13.5 4.5h.01M7 21l3-5M10 16l3 2v4M9 9l4-1 1 5-4 3M14 10l3 2h2', notiz: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  pokal: 'M8 4h8v6a4 4 0 01-8 0zM8 6H4.5c0 3 1.5 4.5 3.5 4.5M16 6h3.5c0 3-1.5 4.5-3.5 4.5M12 14v4M8.5 20h7', ton: 'M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11',
  glocke: 'M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 21h4', zurück: 'M15 5l-7 7 7 7', weiter: 'M9 5l7 7-7 7', hoch: 'M7 14l5-5 5 5', weg: 'M6 6l12 12M18 6L6 18',
};
export const icon = (name, size = 24) => s('svg', { 'aria-hidden': 'true', width: size, height: size, viewBox: '0 0 24 24', class: 'icon' }, s('path', { d: PATHS[name] }));

export const button = (text, onclick, cls = '', props = {}) => h('button', { type: 'button', class: cls, onclick, ...props }, text);
export const card = (...c) => h('section', { class: 'card' }, ...c);
export const field = (label, input) => h('label', { class: 'field' }, label, input);
export const input = (props) => h('input', { autocomplete: 'off', ...props });
export const decimal = (props) => input({ inputmode: 'decimal', onfocus: selectAll, ...props });
export function selectAll(e) { const el = e.target; setTimeout(() => { try { el.setSelectionRange(0, 99); } catch { /* egal */ } }, 0); }
export const select = (options, value, onchange, props = {}) => {
  const el = h('select', { onchange: (e) => onchange?.(e.target.value), ...props }, options.map(([v, t]) => h('option', { value: v }, t)));
  el.value = value ?? '';
  return el;
};
export const head = (title, sub, right) => h('header', { class: 'head' }, h('div', {}, sub && h('p', {}, sub), h('h1', {}, title)), right);
export const backHead = (title, sub, back) => h('header', { class: 'head back' },
  h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Zurück', onclick: back }, icon('zurück')),
  h('div', {}, h('h1', {}, title), sub && h('p', {}, sub)));
/** Listenzeile, bei der die ganze Zeile antippbar ist */
export const rowButton = (title, sub, onclick, right) => h('button', { type: 'button', class: 'row-button', onclick },
  h('span', { class: 'grow' }, h('strong', {}, title), sub && h('span', {}, sub)), right ?? icon('weiter', 20));
/** Zeile mit Symbolkachel davor */
export const tileRow = (name, ...args) => { const b = rowButton(...args); b.prepend(h('span', { class: 'tile' }, icon(name, 22))); return b; };
export const cardHead = (name, title) => h('div', { class: 'card-head' }, h('span', { class: 'tile' }, icon(name, 22)), h('h2', {}, title));
export const empty = (name, title, text) => h('section', { class: 'card empty-state' }, h('span', { class: 'tile big-tile' }, icon(name, 32)), h('h2', {}, title), h('p', {}, text));
export const stats = (items) => h('div', { class: 'stats' }, items.map(([value, label]) => h('div', { class: 'stat' }, h('strong', {}, value), h('span', {}, label))));
/** Skala eines Metronoms als Schmuck */
export function dial() {
  const svg = s('svg', { viewBox: '0 0 200 200', class: 'dial', 'aria-hidden': 'true' });
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * 2 * Math.PI, r = i % 5 ? 86 : 76;
    const at = (q) => [100 + Math.sin(a) * q, 100 - Math.cos(a) * q].map((v) => v.toFixed(1));
    const [x1, y1] = at(r), [x2, y2] = at(98);
    svg.append(s('line', { x1, y1, x2, y2 }));
  }
  return svg;
}
export const list = (rows, empty) => h('div', { class: 'list' }, rows.length ? rows : h('p', { class: 'empty' }, empty));

/** Zweimal tippen statt Rückfrage-Fenster */
export function sure(text, confirmText, action, cls = 'danger') {
  const b = button(text, () => {
    if (b.dataset.armed) return action();
    b.dataset.armed = '1'; b.textContent = confirmText;
    setTimeout(() => { delete b.dataset.armed; b.textContent = text; }, 4000);
  }, cls);
  return b;
}

/** Fenster von unten. "build" bekommt eine Funktion zum Schließen. */
export function sheet(title, build) {
  const dialog = h('dialog', { class: 'sheet', 'aria-label': title });
  const close = () => dialog.close();
  dialog.append(h('div', { class: 'sheet-head' }, h('h2', {}, title),
    h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Schließen', onclick: close }, icon('weg'))),
  h('div', { class: 'sheet-body' }, build(close)));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return close;
}

let toastTimer;
export function toast(text, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = text; el.className = kind; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

let gradients = 0;
/**
 * Eine Kurve, eine Farbe, eine Achse. points: [{x: Zeit in ms, y, label}], älteste zuerst.
 * Tippen oder Ziehen zeigt den nächstgelegenen Wert. dots: Einzelwerte neben einer geglätteten Kurve.
 */
export function chart(points, { unit, label, format, first, last, dots, zero }) {
  const W = 340, H = 180, L = 36, R = 330, T = 14, B = 148;
  const ys = [...points, ...(dots ?? [])].map((p) => p.y);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (zero) lo = 0;
  const step = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 500].find((v) => (hi - lo) / v <= 3) ?? 1000;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  if (hi === lo) { if (!zero) lo -= step; hi += step; }
  const x0 = points[0].x, x1 = points.at(-1).x;
  const X = (x) => (x1 === x0 ? (L + R) / 2 : L + 8 + ((x - x0) / (x1 - x0)) * (R - L - 16));
  const Y = (y) => B - ((y - lo) / (hi - lo)) * (B - T);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${label}, von ${format(points[0].y)} auf ${format(points.at(-1).y)} ${unit}` });
  for (let v = lo; v <= hi + 1e-9; v += step) {
    svg.append(s('line', { x1: L, x2: R, y1: Y(v), y2: Y(v), class: 'grid-line' }), s('text', { x: 0, y: Y(v) + 4 }, format(v)));
  }
  const grad = `verlauf${(gradients += 1)}`;
  svg.append(s('defs', {}, s('linearGradient', { id: grad, x1: 0, y1: 0, x2: 0, y2: 1 }, s('stop', { offset: 0, class: 'area-top' }), s('stop', { offset: 1, class: 'area-end' }))));
  if (points.length > 1) svg.append(s('polygon', { points: [`${X(x0)},${B}`, ...points.map((p) => `${X(p.x)},${Y(p.y)}`), `${X(x1)},${B}`].join(' '), fill: `url(#${grad})` }));
  (dots ?? []).forEach((p) => svg.append(s('circle', { cx: X(p.x), cy: Y(p.y), r: 2.5, class: 'dot' })));
  svg.append(s('polyline', { points: points.map((p) => `${X(p.x)},${Y(p.y)}`).join(' '), class: 'line' }));
  const cross = s('line', { y1: T, y2: B, class: 'cross', visibility: 'hidden' });
  const mark = s('circle', { r: 5, class: 'mark' });
  svg.append(cross, mark, s('text', { x: L, y: 172 }, first));
  if (points.length > 1) svg.append(s('text', { x: R, y: 172, 'text-anchor': 'end' }, last));
  const tip = h('p', { class: 'chart-value', 'aria-live': 'polite' });
  const pick = (p, touched) => {
    mark.setAttribute('cx', X(p.x)); mark.setAttribute('cy', Y(p.y));
    cross.setAttribute('x1', X(p.x)); cross.setAttribute('x2', X(p.x));
    cross.setAttribute('visibility', touched ? 'visible' : 'hidden');
    tip.replaceChildren(h('strong', {}, `${format(p.y)} ${unit}`), ` ${p.label}`);
  };
  const move = (e) => {
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    pick(points.reduce((a, b) => (Math.abs(X(b.x) - x) < Math.abs(X(a.x) - x) ? b : a)), true);
  };
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointermove', move);
  pick(points.at(-1), false);
  return h('div', {}, tip, svg);
}
