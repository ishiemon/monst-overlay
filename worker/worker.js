const ALLOWED_ORIGIN = 'https://ishiemon.github.io';
const TURN_TTL_SECONDS = 14400;
const CLOUDFLARE_TURN_API_BASE = 'https://rtc.live.cloudflare.com/v1/turn/keys';

function buildCorsHeaders(origin) {
  const headers = {
    Vary: 'Origin',
  };
  if (origin === ALLOWED_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
  }
  return headers;
}

function jsonResponse(body, status, origin, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(origin),
      ...extraHeaders,
    },
  });
}

async function timingSafeStringEqual(a, b) {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const origin = request.headers.get('Origin');

    if (method === 'OPTIONS') {
      if (origin && origin !== ALLOWED_ORIGIN) {
        return new Response(null, {
          status: 403,
          headers: buildCorsHeaders(origin),
        });
      }
      return new Response(null, {
        status: 204,
        headers: {
          ...buildCorsHeaders(origin),
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (url.pathname === '/') {
      if (method !== 'GET') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, origin, {
          Allow: 'GET, OPTIONS',
        });
      }
      return new Response('ok', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          ...buildCorsHeaders(origin),
        },
      });
    }

    if (url.pathname === '/issue') {
      if (method !== 'POST') {
        return jsonResponse({ error: 'method_not_allowed' }, 405, origin, {
          Allow: 'POST, OPTIONS',
        });
      }

      if (origin && origin !== ALLOWED_ORIGIN) {
        return jsonResponse({ error: 'origin_not_allowed' }, 403, origin);
      }

      const expectedPassphrase = env?.GATE_PASSPHRASE;
      const turnTokenId = env?.TURN_TOKEN_ID;
      const turnApiToken = env?.TURN_API_TOKEN;

      if (
        !isNonEmptyString(expectedPassphrase) ||
        !isNonEmptyString(turnTokenId) ||
        !isNonEmptyString(turnApiToken)
      ) {
        return jsonResponse({ error: 'server_misconfigured' }, 500, origin);
      }

      let payload;
      try {
        payload = await request.json();
      } catch {
        return jsonResponse({ error: 'invalid_json' }, 400, origin);
      }

      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return jsonResponse({ error: 'invalid_json' }, 400, origin);
      }

      if (
        typeof payload.passphrase !== 'string' ||
        !(await timingSafeStringEqual(payload.passphrase, expectedPassphrase))
      ) {
        return jsonResponse({ error: 'unauthorized' }, 401, origin);
      }

      const cfEndpoint = `${CLOUDFLARE_TURN_API_BASE}/${encodeURIComponent(turnTokenId)}/credentials/generate`;

      let cfRes;
      let cfData;
      try {
        cfRes = await fetch(cfEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${turnApiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        });
        cfData = await cfRes.json();
      } catch {
        return jsonResponse({ error: 'turn_issue_failed' }, 502, origin);
      }

      if (!cfRes.ok || cfData?.iceServers == null) {
        return jsonResponse({ error: 'turn_issue_failed' }, 502, origin);
      }

      return jsonResponse({ iceServers: cfData.iceServers }, 200, origin);
    }

    return jsonResponse({ error: 'not_found' }, 404, origin);
  },
};
