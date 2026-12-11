import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../worker/worker.js';

const ALLOWED_ORIGIN = 'https://ishiemon.github.io';
const DUMMY_ENV = {
  GATE_PASSPHRASE: 'dummy-passphrase',
  TURN_TOKEN_ID: 'dummy-token-id',
  TURN_API_TOKEN: 'dummy-api-token',
};

test('worker GET /: ok を返し、許可 Origin のみ CORS ヘッダを付ける', async () => {
  const resAllowed = await worker.fetch(
    new Request('https://issuer.example.workers.dev/', {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }),
    DUMMY_ENV,
  );
  assert.equal(resAllowed.status, 200);
  assert.equal(await resAllowed.text(), 'ok');
  assert.equal(resAllowed.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);

  const resOther = await worker.fetch(
    new Request('https://issuer.example.workers.dev/', {
      method: 'GET',
      headers: { Origin: 'https://evil.example.com' },
    }),
    DUMMY_ENV,
  );
  assert.equal(resOther.status, 200);
  assert.equal(await resOther.text(), 'ok');
  assert.equal(resOther.headers.get('Access-Control-Allow-Origin'), null);
});

test('worker OPTIONS /issue: 許可 Origin に 204、非許可 Origin に 403 を返す', async () => {
  const preflightOk = await worker.fetch(
    new Request('https://issuer.example.workers.dev/issue', {
      method: 'OPTIONS',
      headers: {
        Origin: ALLOWED_ORIGIN,
        'Access-Control-Request-Method': 'POST',
      },
    }),
    DUMMY_ENV,
  );
  assert.equal(preflightOk.status, 204);
  assert.equal(preflightOk.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  assert.match(preflightOk.headers.get('Access-Control-Allow-Methods') || '', /POST/);

  const preflightDenied = await worker.fetch(
    new Request('https://issuer.example.workers.dev/issue', {
      method: 'OPTIONS',
      headers: { Origin: 'https://other.example.com' },
    }),
    DUMMY_ENV,
  );
  assert.equal(preflightDenied.status, 403);
  assert.equal(preflightDenied.headers.get('Access-Control-Allow-Origin'), null);
});

test('worker POST /issue: 合言葉不一致なら 401 を返し Cloudflare API を呼ばない', async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response('{}', { status: 200 });
  };

  try {
    const res = await worker.fetch(
      new Request('https://issuer.example.workers.dev/issue', {
        method: 'POST',
        headers: {
          Origin: ALLOWED_ORIGIN,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ passphrase: 'wrong-passphrase' }),
      }),
      DUMMY_ENV,
    );
    assert.equal(res.status, 401);
    assert.equal(upstreamCalled, false);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker POST /issue: 合言葉一致時に Cloudflare TURN API を叩き { iceServers } をそのまま返す', async () => {
  const originalFetch = globalThis.fetch;
  const upstreamCalls = [];
  const fakeIceServers = {
    urls: [
      'stun:stun.cloudflare.com:3478',
      'turn:turn.cloudflare.com:3478?transport=udp',
    ],
    username: 'dummy-turn-user',
    credential: 'dummy-turn-credential',
  };

  globalThis.fetch = async (url, init) => {
    upstreamCalls.push({ url, init });
    return new Response(JSON.stringify({ iceServers: fakeIceServers }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const res = await worker.fetch(
      new Request('https://issuer.example.workers.dev/issue', {
        method: 'POST',
        headers: {
          Origin: ALLOWED_ORIGIN,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ passphrase: DUMMY_ENV.GATE_PASSPHRASE }),
      }),
      DUMMY_ENV,
    );

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assert.deepEqual(await res.json(), { iceServers: fakeIceServers });

    assert.equal(upstreamCalls.length, 1);
    assert.equal(
      upstreamCalls[0].url,
      'https://rtc.live.cloudflare.com/v1/turn/keys/dummy-token-id/credentials/generate',
    );
    assert.equal(upstreamCalls[0].init.method, 'POST');
    assert.equal(
      upstreamCalls[0].init.headers.Authorization,
      `Bearer ${DUMMY_ENV.TURN_API_TOKEN}`,
    );
    assert.deepEqual(JSON.parse(upstreamCalls[0].init.body), { ttl: 14400 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('worker POST /issue: 非許可 Origin・設定欠落・不正 JSON・上流失敗を適切に拒否する', async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response(JSON.stringify({ error: 'upstream_error' }), { status: 500 });
  };

  try {
    const badOriginRes = await worker.fetch(
      new Request('https://issuer.example.workers.dev/issue', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ passphrase: DUMMY_ENV.GATE_PASSPHRASE }),
      }),
      DUMMY_ENV,
    );
    assert.equal(badOriginRes.status, 403);
    assert.equal(badOriginRes.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(upstreamCalled, false);

    const missingEnvRes = await worker.fetch(
      new Request('https://issuer.example.workers.dev/issue', {
        method: 'POST',
        headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: DUMMY_ENV.GATE_PASSPHRASE }),
      }),
      { GATE_PASSPHRASE: 'dummy-passphrase' },
    );
    assert.equal(missingEnvRes.status, 500);
    assert.equal(upstreamCalled, false);

    const badJsonRes = await worker.fetch(
      new Request('https://issuer.example.workers.dev/issue', {
        method: 'POST',
        headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
        body: '{invalid-json',
      }),
      DUMMY_ENV,
    );
    assert.equal(badJsonRes.status, 400);
    assert.equal(upstreamCalled, false);

    const upstreamFailRes = await worker.fetch(
      new Request('https://issuer.example.workers.dev/issue', {
        method: 'POST',
        headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: DUMMY_ENV.GATE_PASSPHRASE }),
      }),
      DUMMY_ENV,
    );
    assert.equal(upstreamFailRes.status, 502);
    assert.equal(upstreamCalled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
