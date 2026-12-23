// QR code as an SVG element, from the vendored uqr encoder (MIT, vendor/uqr.mjs).
import { encode } from '../vendor/uqr.mjs';
import { svg } from './dom.js';

export function qrSvg(text, label) {
  const qr = encode(text, { ecc: 'M', border: 2 });
  const n = qr.size;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (qr.data[y][x]) d += `M${x} ${y}h1v1h-1z`;
  }
  const s = svg('svg', { viewBox: `0 0 ${n} ${n}`, role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' });
  s.append(svg('rect', { width: n, height: n, fill: '#fff' }), svg('path', { d, fill: '#0F1A30' }));
  return s;
}
