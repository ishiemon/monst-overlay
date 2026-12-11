import { CREDENTIALS_ENDPOINT_PLACEHOLDER } from './config.js';

/**
 * 発行所 URL がプレースホルダのままではなく有効な http(s) URL か判定する。
 * @param {unknown} endpoint
 * @returns {boolean}
 */
export function isEndpointConfigured(endpoint) {
  if (typeof endpoint !== 'string') return false;
  const trimmed = endpoint.trim();
  if (
    trimmed.length === 0 ||
    trimmed === CREDENTIALS_ENDPOINT_PLACEHOLDER ||
    trimmed.includes('YOUR-WORKER-SUBDOMAIN')
  ) {
    return false;
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidIceServerEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return false;
  }
  const { urls, username, credential } = entry;
  const validUrls =
    (typeof urls === 'string' && urls.trim().length > 0) ||
    (Array.isArray(urls) &&
      urls.length > 0 &&
      urls.every((u) => typeof u === 'string' && u.trim().length > 0));
  if (!validUrls) return false;
  if (username !== undefined && typeof username !== 'string') return false;
  if (credential !== undefined && typeof credential !== 'string') return false;
  return true;
}

/**
 * 発行所の iceServers 応答（単一オブジェクトまたは配列）を RTCPeerConnection / Trystero 用の配列に正規化する。
 * 不正または空の場合は null を返す。
 * @param {unknown} rawIceServers
 * @returns {RTCIceServer[] | null}
 */
export function normalizeIceServers(rawIceServers) {
  if (rawIceServers == null) return null;
  const list = Array.isArray(rawIceServers) ? rawIceServers : [rawIceServers];
  if (list.length === 0) return null;
  if (!list.every(isValidIceServerEntry)) return null;
  return list.map((entry) => ({ ...entry }));
}

/**
 * 正規化済み iceServers から Trystero の joinRoom 用 rtcConfig を組み立てる。
 * @param {unknown} iceServers
 * @returns {{ iceServers: RTCIceServer[] }}
 */
export function buildRtcConfig(iceServers) {
  const normalized = normalizeIceServers(iceServers);
  if (!normalized) {
    throw new Error('有効な iceServers がありません');
  }
  return { iceServers: normalized };
}

/**
 * 発行所 POST /issue への fetch 引数を組み立てる。
 * @param {string} endpoint
 * @param {string} passphrase
 * @returns {{ url: string, init: RequestInit }}
 */
export function buildCredentialsRequest(endpoint, passphrase) {
  if (!isEndpointConfigured(endpoint)) {
    throw new Error('発行所の URL が設定されていません');
  }
  if (typeof passphrase !== 'string' || passphrase.trim().length === 0) {
    throw new Error('合言葉が空です');
  }
  return {
    url: endpoint.trim(),
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ passphrase }),
    },
  };
}

/**
 * 発行所からの HTTP ステータスと JSON 応答を解釈し、成功時は iceServers、失敗時は理由と再試行案内を返す。
 * @param {number} status
 * @param {unknown} body
 * @returns {{ ok: true, iceServers: RTCIceServer[] } | { ok: false, code: string, reason: string, retryHint: string }}
 */
export function parseCredentialsResponse(status, body) {
  if (status === 401) {
    return {
      ok: false,
      code: 'unauthorized',
      reason: '合言葉が違います。',
      retryHint: '合言葉を確認して、もう一度入力してください。',
    };
  }
  if (status >= 400 && status < 500) {
    return {
      ok: false,
      code: 'client_error',
      reason: '入室リクエストが受け付けられませんでした。',
      retryHint: 'ページを再読み込みして、もう一度お試しください。',
    };
  }
  if (status >= 500) {
    return {
      ok: false,
      code: 'server_error',
      reason: '中継情報の発行所でエラーが発生しました。',
      retryHint: '少し待ってから、もう一度「入室する」を押してください。',
    };
  }
  if (status >= 200 && status < 300) {
    const iceServers = normalizeIceServers(
      body && typeof body === 'object' ? body.iceServers : null,
    );
    if (iceServers) {
      return { ok: true, iceServers };
    }
    return {
      ok: false,
      code: 'invalid_response',
      reason: '発行所から有効な中継情報（iceServers）を取得できませんでした。',
      retryHint: '少し待ってから再試行してください。解決しない場合は管理者に連絡してください。',
    };
  }
  return {
    ok: false,
    code: 'unknown_error',
    reason: '中継情報の取得に失敗しました。',
    retryHint: 'もう一度「入室する」を押してください。',
  };
}

/**
 * 発行所へ合言葉を送り、TURN 用 iceServers を取得する。
 * @param {object} options
 * @param {string} options.endpoint
 * @param {string} options.passphrase
 * @param {typeof fetch} [options.fetchImpl]
 * @param {number} [options.timeoutMs]
 */
export async function requestTurnCredentials({
  endpoint,
  passphrase,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
}) {
  if (!isEndpointConfigured(endpoint)) {
    return {
      ok: false,
      code: 'unconfigured',
      reason: '発行所の URL が未設定です。',
      retryHint: 'src/config.js の CREDENTIALS_ENDPOINT をデプロイ済みの URL へ差し替えてから再試行してください。',
    };
  }

  if (typeof passphrase !== 'string' || passphrase.trim().length === 0) {
    return {
      ok: false,
      code: 'empty_passphrase',
      reason: '合言葉を入力してください。',
      retryHint: '合言葉を入力して「入室する」を押してください。',
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      code: 'network_error',
      reason: '通信機能（fetch）が利用できません。',
      retryHint: '対応ブラウザで開き直してください。',
    };
  }

  const { url, init } = buildCredentialsRequest(endpoint, passphrase);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        code: 'timeout',
        reason: '発行所からの応答がタイムアウトしました。',
        retryHint: '通信状態を確認して、もう一度「入室する」を押してください。',
      };
    }
    return {
      ok: false,
      code: 'network_error',
      reason: '発行所に接続できませんでした。',
      retryHint: '通信状態や発行所の稼働を確認して、もう一度「入室する」を押してください。',
    };
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  return parseCredentialsResponse(res.status, body);
}
