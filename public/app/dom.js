// Tiny DOM helpers. Everything is built with createElement and text nodes,
// so model output and learner text can never be parsed as HTML.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
const PATHS = {
  close: 'M5 5l10 10M15 5L5 15',
  check: 'M4 10.5l4 4L16 6',
  miss: 'M5 10h10',
  arrow: 'M4 10h12M11 5l5 5-5 5',
};

export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  })) {
    svg.setAttribute(k, v);
  }
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

/** The brand mark, used as the streak icon. */
export function mark(size = 18) {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 48 48', 'aria-hidden': 'true' })) {
    svg.setAttribute(k, v);
  }
  const bowl = document.createElementNS(SVG, 'circle');
  const tail = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ cx: 23, cy: 19, r: 7 })) bowl.setAttribute(k, v);
  tail.setAttribute('d', 'M30 19v6c0 7-4.5 11-11 11');
  for (const el of [bowl, tail]) {
    for (const [k, v] of Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': 5, 'stroke-linecap': 'round' })) {
      el.setAttribute(k, v);
    }
  }
  svg.append(bowl, tail);
  return svg;
}

export function streakBadge(count) {
  if (!count) return null;
  return h(
    'div',
    { class: 'streak', role: 'img', 'aria-label': `${count} day streak` },
    mark(),
    h('span', { 'aria-hidden': 'true' }, String(count)),
  );
}
