import test from 'node:test';
import assert from 'node:assert/strict';

import { CREDENTIALS_ENDPOINT, CREDENTIALS_ENDPOINT_PLACEHOLDER } from '../src/config.js';
import { clearPassphrase, getSavedPassphrase, savePassphrase } from '../src/session.js';
import {
  buildCredentialsRequest,
  buildRtcConfig,
  isEndpointConfigured,
  normalizeIceServers,
  parseCredentialsResponse,
  requestTurnCredentials,
} from '../src/turnGate.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('CREDENTIALS_ENDPOINT: 実URLが設定され、発行所が有効になっている', () => {
  assert.notEqual(CREDENTIALS_ENDPOINT, CREDENTIALS_ENDPOINT_PLACEHOLDER);
  assert.equal(isEndpointConfigured(CREDENTIALS_ENDPOINT), true);
});

test('passphrase storage helpers: sessionStorage 相当で保存・取得・削除できる', () => {
  const storage = createMemoryStorage();
  assert.equal(getSavedPassphrase(storage), null);

  assert.equal(savePassphrase(storage, ''), false);
  assert.equal(getSavedPassphrase(storage), null);

  assert.equal(savePassphrase(storage, 'secret-kotoba'), true);
  assert.equal(getSavedPassphrase(storage), 'secret-kotoba');

  clearPassphrase(storage);
  assert.equal(getSavedPassphrase(storage), null);

  // 例外を投げるストレージでも落ちない
  const brokenStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(getSavedPassphrase(brokenStorage), null);
  assert.equal(savePassphrase(brokenStorage, 'abc'), false);
  assert.doesNotThrow(() => clearPassphrase(brokenStorage));
});

test('isEndpointConfigured: プレースホルダや不正 URL を拒否し https URL を許可する', () => {
  assert.equal(isEndpointConfigured(CREDENTIALS_ENDPOINT_PLACEHOLDER), false);
  assert.equal(isEndpointConfigured(''), false);
  assert.equal(isEndpointConfigured('not-a-url'), false);
  assert.equal(isEndpointConfigured('ftp://example.com/issue'), false);
  assert.equal(isEndpointConfigured('https://monst-turn.example.workers.dev/issue'), true);
});

test('buildCredentialsRequest: POST /issue 用のリクエスト引数と JSON ボディを組み立てる', () => {
  const req = buildCredentialsRequest('https://monst-turn.example.workers.dev/issue', 'kotoba-123');
  assert.equal(req.url, 'https://monst-turn.example.workers.dev/issue');
  assert.equal(req.init.method, 'POST');
  assert.deepEqual(req.init.headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(req.init.body), { passphrase: 'kotoba-123' });

  assert.throws(() => buildCredentialsRequest(CREDENTIALS_ENDPOINT_PLACEHOLDER, 'kotoba-123'));
  assert.throws(() => buildCredentialsRequest('https://monst-turn.example.workers.dev/issue', '   '));
});

test('normalizeIceServers & buildRtcConfig: 配列形式と Cloudflare 単一オブジェクト形式の両方を配列へ正規化する', () => {
  const singleEntry = {
    urls: ['stun:stun.cloudflare.com:3478', 'turn:turn.cloudflare.com:3478?transport=udp'],
    username: 'u-dummy',
    credential: 'c-dummy',
  };

  assert.deepEqual(normalizeIceServers(singleEntry), [singleEntry]);
  assert.deepEqual(normalizeIceServers([singleEntry]), [singleEntry]);
  assert.deepEqual(buildRtcConfig(singleEntry), { iceServers: [singleEntry] });

  assert.equal(normalizeIceServers(null), null);
  assert.equal(normalizeIceServers([]), null);
  assert.equal(normalizeIceServers({ username: 'u' }), null);
  assert.equal(normalizeIceServers({ urls: [] }), null);
  assert.throws(() => buildRtcConfig(null));
});

test('parseCredentialsResponse: 200 / 401 / 5xx / 不正ボディを仕様どおり解釈する', () => {
  const validIceServers = {
    urls: 'turn:turn.cloudflare.com:3478',
    username: 'u-dummy',
    credential: 'c-dummy',
  };

  const okRes = parseCredentialsResponse(200, { iceServers: validIceServers });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.iceServers, [validIceServers]);

  const badBodyRes = parseCredentialsResponse(200, { iceServers: null });
  assert.equal(badBodyRes.ok, false);
  assert.equal(badBodyRes.code, 'invalid_response');
  assert.ok(badBodyRes.reason.length > 0 && badBodyRes.retryHint.length > 0);

  const authFail = parseCredentialsResponse(401, { error: 'unauthorized' });
  assert.equal(authFail.ok, false);
  assert.equal(authFail.code, 'unauthorized');
  assert.ok(authFail.reason.includes('合言葉'));

  const serverFail = parseCredentialsResponse(502, { error: 'turn_issue_failed' });
  assert.equal(serverFail.ok, false);
  assert.equal(serverFail.code, 'server_error');
});

test('requestTurnCredentials: モック fetch で正常取得・401・通信失敗・未設定・タイムアウトを処理する', async () => {
  const endpoint = 'https://monst-turn.example.workers.dev/issue';
  const calls = [];

  const okFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(
      JSON.stringify({
        iceServers: [
          {
            urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
            username: 'temp-user',
            credential: 'temp-cred',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const okResult = await requestTurnCredentials({
    endpoint,
    passphrase: 'ok-pass',
    fetchImpl: okFetch,
  });
  assert.equal(okResult.ok, true);
  assert.equal(okResult.iceServers.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, endpoint);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { passphrase: 'ok-pass' });

  const unauthResult = await requestTurnCredentials({
    endpoint,
    passphrase: 'wrong',
    fetchImpl: async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
  });
  assert.equal(unauthResult.ok, false);
  assert.equal(unauthResult.code, 'unauthorized');

  const netErrResult = await requestTurnCredentials({
    endpoint,
    passphrase: 'ok-pass',
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.equal(netErrResult.ok, false);
  assert.equal(netErrResult.code, 'network_error');

  const timeoutResult = await requestTurnCredentials({
    endpoint,
    passphrase: 'ok-pass',
    fetchImpl: async (_url, init) => {
      assert.ok(init.signal);
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    },
  });
  assert.equal(timeoutResult.ok, false);
  assert.equal(timeoutResult.code, 'timeout');

  // プレースホルダや空文字では fetch を呼ばずに弾く
  let calledWhenUnconfigured = false;
  const unconfiguredResult = await requestTurnCredentials({
    endpoint: CREDENTIALS_ENDPOINT_PLACEHOLDER,
    passphrase: 'ok-pass',
    fetchImpl: async () => {
      calledWhenUnconfigured = true;
      return new Response('{}');
    },
  });
  assert.equal(calledWhenUnconfigured, false);
  assert.equal(unconfiguredResult.ok, false);
  assert.equal(unconfiguredResult.code, 'unconfigured');

  const emptyPassResult = await requestTurnCredentials({
    endpoint,
    passphrase: '  ',
    fetchImpl: async () => {
      calledWhenUnconfigured = true;
      return new Response('{}');
    },
  });
  assert.equal(calledWhenUnconfigured, false);
  assert.equal(emptyPassResult.ok, false);
  assert.equal(emptyPassResult.code, 'empty_passphrase');
});
