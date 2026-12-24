// First screen of a device that was never unlocked (SPEC-v2.3 1): a slowly drifting wall of real
// posters behind a dark scrim, the logo and the two ways in. Static under reduced motion.
import { h } from '../dom.js';
import { logoSlot } from '../main.js';

const POSTERS = ['spring', 'sintel', 'wing-it', 'big-buck-bunny', 'coffee-run'];

/** Rows of the five shelf posters, each row twice over so its drift loops without a seam. */
export function posterWall(rows = 4) {
  return h('div', { class: 'wall', 'aria-hidden': 'true' },
    Array.from({ length: rows }, (_, r) => {
      const order = POSTERS.map((_, i) => POSTERS[(i + r * 2) % POSTERS.length]);
      const set = [...order, ...order, ...order];
      return h('div', { class: 'wall-row', style: { '--r': String(r) } },
        h('div', { class: 'wall-track' }, [...set, ...set].map((n) =>
          h('img', { src: `img/shelf-${n}.webp`, alt: '', width: '168', height: '238', decoding: 'async' }))));
    }));
}

export async function render(root) {
  document.title = 'FILMIX';
  const main = h('a', { class: 'btn btn-main btn-lg', href: '#/join', text: 'Маю запрошення' });
  root.append(h('div', { class: 'welcome-screen' },
    posterWall(),
    h('div', { class: 'wall-scrim', 'aria-hidden': 'true' }),
    h('div', { class: 'welcome-top' }, logoSlot({ height: 40, animate: true })),
    h('div', { class: 'welcome-body' },
      h('h1', { text: 'Кіно для всієї родини' }),
      h('p', { class: 'lead', text: 'Запрошення надсилає той, хто додав вас до FILMIX: посилання або код. Вводити його треба один раз на цьому пристрої.' }),
      h('div', { class: 'welcome-act' }, main, h('a', { class: 'btn btn-plain btn-lg', href: '#/login', text: 'Увійти з паролем' }))),
    h('p', { class: 'welcome-credit', text: 'Постери: відкриті фільми Blender Foundation, CC BY.' })));
  main.focus({ preventScroll: true });
}
