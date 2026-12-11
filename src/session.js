import { USER_ID_STORAGE_KEY } from './config.js';

const ALPHANUM = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * 指定長・接頭辞付きのランダム ID を生成する。
 * @param {string} [prefix]
 * @param {number} [length]
 * @returns {string}
 */
export function generateRandomId(prefix = '', length = 8) {
  let body = '';
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      body += ALPHANUM[bytes[i] % ALPHANUM.length];
    }
  } else {
    while (body.length < length) {
      body += Math.random().toString(36).slice(2);
    }
    body = body.slice(0, length);
  }
  return prefix + body;
}

/**
 * sessionStorage 等から userId を取得し、無ければ生成して保存する。
 * @param {{ getItem: (k: string) => string | null, setItem: (k: string, v: string) => void }} storage
 * @param {string} [storageKey]
 * @returns {string}
 */
export function getOrCreateUserId(storage, storageKey = USER_ID_STORAGE_KEY) {
  const existing = storage?.getItem(storageKey);
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }
  const created = generateRandomId('u', 8);
  storage?.setItem(storageKey, created);
  return created;
}

/**
 * URL クエリ文字列から room パラメータを解決する。無ければ生成する。
 * @param {string} searchString
 * @returns {{ roomId: string, created: boolean }}
 */
export function resolveRoomId(searchString) {
  const params = new URLSearchParams(searchString);
  const existing = params.get('room');
  if (existing && existing.trim().length > 0) {
    return { roomId: existing.trim(), created: false };
  }
  return { roomId: generateRandomId('', 8), created: true };
}
