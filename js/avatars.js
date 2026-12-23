// 16 avatars (a1..a16): 8 shapes on 2 grounds, drawn as SVG. Shapes, not faces: easy to tell
// apart at 44 px. All markup here is constant; no server string is ever parsed as HTML.
import { svg } from './dom.js';

export const AVATAR_IDS = Array.from({ length: 16 }, (_, i) => `a${i + 1}`);

// [tag, attrs] lists per shape. "line" marks stroked-only parts.
const SHAPES = [
  [['circle', { cx: 24, cy: 24, r: 8 }], ['path', { d: 'M24 7v5M24 36v5M7 24h5M36 24h5M12 12l3.5 3.5M32.5 32.5 36 36M36 12l-3.5 3.5M15.5 32.5 12 36', line: 3 }]],
  [['path', { d: 'M29 10a14 14 0 1 0 9 22A12 12 0 0 1 29 10z' }]],
  [['path', { d: 'M12 36C12 20 22 11 37 11c0 15-9 25-25 25z' }], ['path', { d: 'M14 34 30 18', line: 2.5 }]],
  [['path', { d: 'm24 9 4.4 9.6 10.4 1.1-7.8 7 2.2 10.3L24 31.8 14.8 37l2.2-10.3-7.8-7 10.4-1.1z' }]],
  [['path', { d: 'M8 22c4-5 8-5 12 0s8 5 12 0 6-4 8-2M8 31c4-5 8-5 12 0s8 5 12 0 6-4 8-2', line: 3.5 }]],
  [['path', { d: 'M6 37 19 15l7 11 5-7 11 18z' }]],
  [['circle', { cx: 24, cy: 15, r: 7 }], ['circle', { cx: 33, cy: 24, r: 7 }], ['circle', { cx: 24, cy: 33, r: 7 }], ['circle', { cx: 15, cy: 24, r: 7 }]],
  [['path', { d: 'M24 8 38 24 24 40 10 24z' }]],
];
const GROUNDS = [['#2B3E68', '#E6C98A'], ['#5A2A2A', '#F2B7A8']];
const FG = ['#E6C98A', '#9FD0B5', '#F2B7A8', '#A9C6F0', '#E6C98A', '#9FD0B5', '#F2B7A8', '#A9C6F0'];

/** Avatar index 1..16 from an id like "a7"; anything else -> 1. */
export function avatarIndex(id) {
  const m = /^a(\d{1,2})$/.exec(String(id || ''));
  const n = m ? Number(m[1]) : 1;
  return n >= 1 && n <= 16 ? n : 1;
}

export function avatarSvg(id) {
  const i = avatarIndex(id);
  const s = (i - 1) % 8, g = i > 8 ? GROUNDS[1] : GROUNDS[0], fg = i > 8 ? g[1] : FG[s];
  const root = svg('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true', focusable: 'false' });
  root.append(svg('circle', { cx: 24, cy: 24, r: 24, fill: g[0] }));
  for (const [tag, a] of SHAPES[s]) {
    const { line, ...attrs } = a;
    const el = svg(tag, attrs);
    if (line) {
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', fg);
      el.setAttribute('stroke-width', String(line));
      el.setAttribute('stroke-linecap', 'round');
    } else el.setAttribute('fill', fg);
    root.append(el);
  }
  return root;
}

export function avatarEl(id, cls = 'av') {
  const span = document.createElement('span');
  span.className = cls;
  span.append(avatarSvg(id));
  return span;
}
