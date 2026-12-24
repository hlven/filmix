// Devices and the account picker (SPEC-v2.3 1). A device is unlocked once (invite code or a
// password sign-in) and keeps fx_device; device calls carry it in X-Filmix-Device.
import { api, setToken, setDevice, clearDevice, hasDevice, clearToken, ApiError } from './api.js';
import { resetStore, setUser } from './store.js';

export function deviceName() {
  const ua = navigator.userAgent;
  if (window.FilmixApp) return 'Android (застосунок)';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone / iPad';
  return 'Комп’ютер';
}

let accountsCache = null; // the list /unlock returned, so the picker does not ask again at once

// Answers about the account, not the device: a wrong secret, or a picker list that is out of
// date (the account got a PIN after the list loaded).
const ACCOUNT_CODES = new Set(['bad_pin', 'bad_password', 'pin_required', 'password_required']);

/** A device token the server no longer knows: forget it here too. */
export function deviceGone(e) {
  if (e instanceof ApiError && (e.status === 401 || e.status === 403) && !ACCOUNT_CODES.has(e.code)) {
    clearDevice();
    accountsCache = null;
    return true;
  }
  return false;
}

/** Unlock this device with the family invite code. */
export async function unlock(code) {
  const r = await api('/api/device/unlock', { method: 'POST', auth: false, quiet: true, body: { code, label: deviceName() } });
  setDevice(r.device_token);
  accountsCache = r.accounts || null;
  return r;
}

/** After a password sign-in on a device that was never unlocked: keep it unlocked. Best effort. */
export async function deviceFromSession() {
  if (hasDevice()) return;
  try {
    const r = await api('/api/device/from-session', { method: 'POST', quiet: true });
    setDevice(r?.device_token);
  } catch { /* an older server: the session still works */ }
}

/** PickerAccount list, most recently used first. Throws {gone: true} when the device was signed out. */
export async function pickerAccounts() {
  if (accountsCache) { const a = accountsCache; accountsCache = null; return a; }
  try {
    return (await api('/api/device/accounts', { auth: false, device: true, quiet: true })).accounts || [];
  } catch (e) {
    if (deviceGone(e)) e.gone = true;
    throw e;
  }
}

function signedIn(r) {
  setToken(r.token);
  resetStore();
  setUser(r.user);
  return r.user;
}

/** Enter an account on this device: {pin} or {password} when the account needs one. */
export async function enterAccount(userId, secret = {}) {
  try {
    return signedIn(await api('/api/device/enter', { method: 'POST', auth: false, device: true, quiet: true, body: { user_id: userId, ...secret } }));
  } catch (e) {
    if (deviceGone(e)) e.gone = true;
    throw e;
  }
}

/** «Додати себе»: a new account with name + avatar (+ PIN), no password. */
export async function addSelf({ name, avatar, pin }) {
  try {
    const body = { name, avatar };
    if (pin) body.pin = pin;
    return signedIn(await api('/api/device/accounts', { method: 'POST', auth: false, device: true, quiet: true, body }));
  } catch (e) {
    if (deviceGone(e)) e.gone = true;
    throw e;
  }
}

/** «Змінити акаунт»: end this user's session; the device stays unlocked. */
export async function switchAccount() {
  try { await api('/api/logout', { method: 'POST', quiet: true }); } catch { /* ignore */ }
  clearToken();
  resetStore();
}

/** «Забути цей пристрій»: the device and every session made on it are deleted. */
export async function forgetDevice() {
  try { await api('/api/device/forget', { method: 'POST', device: true, quiet: true }); } finally {
    clearDevice();
    clearToken();
    resetStore();
    accountsCache = null;
  }
}

/** PUT /api/me/pin: {pin: 'dddd'|null, current_pin?, current_password?}. */
export function savePin(body) {
  return api('/api/me/pin', { method: 'PUT', body, quiet: true });
}
