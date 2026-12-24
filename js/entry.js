// Pure rules of the SPEC-v2.3 entry flow and the PIN keypad (tested in tests/entry.test.js).
import { cleanInviteCode, parseInviteHash } from './logic.js';

/** What the person typed or pasted into the code field: a bare code, or a whole invite link. */
export function codeFromInput(raw) {
  const s = String(raw ?? '').trim();
  const m = /#(?:join|k)=[^\s&#]*/.exec(s);
  return m ? parseInviteHash(m[0]) : cleanInviteCode(s);
}

/** Screens that open without a user session. */
export const ENTRY_ROUTES = new Set(['welcome', 'join', 'login', 'who']);

/**
 * Where a launch or a navigation must go, or null to stay.
 * - a user session: straight on (entry screens lead to Головна);
 * - an invite code waiting (from #join=): the join screen unlocks this device with it;
 * - an unlocked device: «Хто дивиться?» (or «Увійти з паролем» if asked for);
 * - nothing: the first screen («Маю запрошення» / «Увійти з паролем»).
 */
export function entryDecision({ route, token = false, device = false, joinCode = false }) {
  if (token) return ENTRY_ROUTES.has(route) ? '#/' : null;
  if (joinCode) return route === 'join' ? null : '#/join';
  if (device) return route === 'who' || route === 'login' ? null : '#/who';
  return route === 'welcome' || route === 'join' || route === 'login' ? null : '#/welcome';
}

/** An account needs a secret to enter: its PIN, or (an admin without a PIN yet) the password. */
export function enterNeeds(acc) {
  if (acc?.has_pin) return 'pin';
  if (acc?.is_admin) return 'password';
  return 'none';
}

export const PIN_LEN = 4;
export const isPin = (s) => typeof s === 'string' && /^\d{4}$/.test(s);

/**
 * Map a keyboard key to a keypad input: digits (top row and numpad give the same `key`),
 * Backspace/Delete. Anything else -> null (left to the browser).
 */
export function pinKey(key) {
  if (/^[0-9]$/.test(key)) return { digit: key };
  if (key === 'Backspace' || key === 'Delete') return { back: true };
  return null;
}

/**
 * Next PIN value after one input: {digit}, {back}, {clear} or {paste: text}.
 * Pasted text keeps only its digits; four or more replace the PIN, fewer are appended.
 * Never longer than PIN_LEN; `done` once it has PIN_LEN digits.
 */
export function pinStep(pin, input) {
  let p = String(pin || '').replace(/\D/g, '').slice(0, PIN_LEN);
  if (input?.clear) p = '';
  else if (input?.back) p = p.slice(0, -1);
  else if (typeof input?.digit === 'string' && /^[0-9]$/.test(input.digit)) { if (p.length < PIN_LEN) p += input.digit; }
  else if (typeof input?.paste === 'string') {
    const d = input.paste.replace(/\D/g, '');
    p = d.length >= PIN_LEN ? d.slice(0, PIN_LEN) : (p + d).slice(0, PIN_LEN);
  }
  return { pin: p, done: p.length === PIN_LEN };
}

/** The wait message for a 429 on PIN entry, from retry_after_s. */
export function pinWaitText(retryAfterS) {
  const s = Math.max(0, Math.round(Number(retryAfterS) || 0));
  if (s > 90) return `Забагато невдалих спроб. Спробуйте знову за ${Math.ceil(s / 60)} хв.`;
  if (s > 0) return `Забагато невдалих спроб. Спробуйте знову за ${s} с.`;
  return 'Забагато невдалих спроб. Зачекайте трохи.';
}

/**
 * Does saving a PIN from «Мій акаунт» need the current password first? The server refuses an
 * admin's FIRST PIN without it (403 password_required). Changing or removing an existing PIN
 * uses the current PIN instead (the password stays the fallback there).
 * @param {{is_admin?:boolean, has_pin?:boolean, has_password?:boolean}} user
 * @param {'set'|'change'|'remove'} mode
 */
export function pinNeedsPassword(user, mode) {
  return mode === 'set' && !!user?.is_admin && !user?.has_pin && user?.has_password !== false;
}
