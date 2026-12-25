import { base64url, EncryptJWT, jwtDecrypt } from 'jose';
import * as oauth from 'oauth4webapi';

// Adapted from String ID's pilot/oidc-app/app.js at f398c38 for Pages Functions.

const transactionTtl = 600;
const sessionTtl = 3600;
const headers = {
  'Cache-Control': 'no-store',
  // Keep the form POST's Origin while withholding referrers across sites.
  'Referrer-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'",
};

function configuredOrigin(value) {
  const url = new URL(value);
  if (url.origin !== value || (url.protocol !== 'https:' && !(
    url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  ))) throw new Error('Invalid configured origin');
  return url;
}

function settings(request, env) {
  const origin = configuredOrigin(new URL(request.url).origin);
  const local = origin.protocol === 'http:';
  if (!local && origin.origin !== 'https://tabelog.kahhow.com') throw new Error('Unexpected host');
  const issuer = local ? configuredOrigin(env.LOCAL_STRING_ID_ISSUER) : new URL('https://id.string.sg');
  if (local && issuer.protocol !== 'http:') throw new Error('Expected a local issuer');
  const clientId = env.STRING_ID_CLIENT_ID;
  const clientSecret = env.STRING_ID_CLIENT_SECRET;
  const sessionSecret = env.STRING_ID_SESSION_SECRET ?? '';
  if (!clientId?.trim() || !clientSecret?.trim() || !/^[A-Za-z0-9_-]{43}$/.test(sessionSecret)) {
    throw new Error('Missing pilot credentials');
  }
  return {
    origin,
    issuer,
    clientId,
    clientSecret,
    key: base64url.decode(sessionSecret),
    secure: origin.protocol === 'https:',
    callback: new URL('/auth/callback', origin),
  };
}

async function discover(config) {
  const options = {
    [oauth.allowInsecureRequests]: config.issuer.protocol === 'http:',
    signal: AbortSignal.timeout(5000),
  };
  const response = await oauth.discoveryRequest(config.issuer, options);
  const server = await oauth.processDiscoveryResponse(config.issuer, response);
  for (const endpoint of [server.authorization_endpoint, server.token_endpoint, server.jwks_uri]) {
    const url = new URL(endpoint);
    if (url.origin !== config.issuer.origin || url.username || url.password || url.hash) {
      throw new Error('Invalid String ID endpoint');
    }
  }
  return server;
}

function cookieName(config, purpose) {
  const prefix = config.secure ? '__Host-' : '';
  return `${prefix}tabelog-${purpose}`;
}

function cookie(config, purpose, token, maxAge) {
  const secure = config.secure ? '; Secure' : '';
  return `${cookieName(config, purpose)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function seal(config, purpose, body, expiresAt) {
  return new EncryptJWT(body)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer(config.origin.origin)
    .setAudience(purpose)
    .setExpirationTime(expiresAt)
    .encrypt(config.key);
}

async function readCookie(request, config, purpose) {
  const name = `${cookieName(config, purpose)}=`;
  const matches = (request.headers.get('cookie') ?? '').split(';')
    .map(part => part.trim()).filter(part => part.startsWith(name));
  if (matches.length !== 1) return null;
  try {
    const { payload } = await jwtDecrypt(matches[0].slice(name.length), config.key, {
      issuer: config.origin.origin,
      audience: purpose,
      requiredClaims: ['exp'],
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    });
    return payload;
  } catch {
    return null;
  }
}

function escapeHtml(value) {
  const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, character => escaped[character]);
}

function page(body, status = 200, cookies = [], issuer = '') {
  const responseHeaders = new Headers({ ...headers, 'Content-Type': 'text/html; charset=utf-8' });
  // Browsers check the destination after the form redirects to the issuer.
  responseHeaders.append('Content-Security-Policy', `form-action 'self' ${issuer}`);
  for (const value of cookies) responseHeaders.append('Set-Cookie', value);
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>String ID · Tabelog</title>
  <style>
    body { margin: 0; background: #fafaf9; color: #292524; font: 1rem/1.55 system-ui, sans-serif }
    main { max-width: 30rem; margin: 10vh auto; padding: 1.25rem; overflow-wrap: anywhere }
    h1 { line-height: 1.2; font-size: 1.75rem }
    a { color: inherit; text-underline-offset: .2em }
    button { padding: .75rem 1rem; font: inherit; font-weight: 600; color: white;
      background: #292524; border: none; border-radius: .5rem; cursor: pointer }
    button:hover { background: #44403c }
    form { margin-top: 1.5rem }
  </style>
</head>
<body><main><a href="/">🍜 Tabelog</a>${body}</main></body>
</html>`, {
    status,
    headers: responseHeaders,
  });
}

function redirect(location, cookies = []) {
  const responseHeaders = new Headers({ ...headers, Location: location });
  for (const value of cookies) responseHeaders.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers: responseHeaders });
}

const signInForm = '<form method="post" action="/auth/sign-in"><button>Sign in with String ID</button></form>';

async function home(request, config) {
  const session = await readCookie(request, config, 'session');
  if (session) {
    return page(`<h1>Hello, ${escapeHtml(session.name)}</h1>
      <p>You’re signed in to Tabelog with String ID.</p>
      <form method="post" action="/auth/sign-out"><button>Sign out of Tabelog</button></form>`);
  }
  return page(`<h1>Sign in to Tabelog</h1>
    <p>Use a String ID account with a verified MOE email. Tabelog receives your name, account ID and verification status.</p>
    ${signInForm}`, 200, [], config.issuer.origin);
}

async function signIn(request, config) {
  if (await readCookie(request, config, 'session')) return redirect('/auth');
  const server = await discover(config);
  const verifier = oauth.generateRandomCodeVerifier();
  const state = oauth.generateRandomState();
  const nonce = oauth.generateRandomNonce();
  const authorization = new URL(server.authorization_endpoint);
  authorization.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.callback.href,
    scope: 'openid',
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    state,
    nonce,
  }).toString();
  const transaction = await seal(config, 'transaction', { verifier, state, nonce }, `${transactionTtl}s`);
  return redirect(authorization.href, [cookie(config, 'transaction', transaction, transactionTtl)]);
}

async function callback(request, config) {
  const clearTransaction = cookie(config, 'transaction', '', 0);
  const pending = await readCookie(request, config, 'transaction');
  // An unreachable issuer is an outage (503), not an ineligible account (403).
  const server = pending && await discover(config);
  try {
    if (!pending) throw new Error('Missing sign-in transaction');
    const client = {
      client_id: config.clientId,
      id_token_signed_response_alg: 'RS256',
      [oauth.clockTolerance]: 0,
    };
    const params = oauth.validateAuthResponse(server, client, new URL(request.url), pending.state);
    const options = {
      [oauth.allowInsecureRequests]: config.issuer.protocol === 'http:',
      signal: AbortSignal.timeout(5000),
    };
    const response = await oauth.authorizationCodeGrantRequest(
      server, client, oauth.ClientSecretBasic(config.clientSecret), params,
      config.callback.href, pending.verifier, options,
    );
    const tokens = await oauth.processAuthorizationCodeResponse(server, client, response, {
      expectedNonce: pending.nonce,
      requireIdToken: true,
    });
    await oauth.validateApplicationLevelSignature(server, response, options);
    const claims = oauth.getValidatedIdTokenClaims(tokens);
    if (claims?.moe_email_verified !== true || 'pilot_test_until' in claims ||
        typeof claims.name !== 'string' || !claims.name.trim() || !claims.sub) {
      throw new Error('Account is ineligible');
    }
    const session = { account: [claims.iss, claims.sub], name: claims.name.trim() };
    const expiresAt = Math.floor(Date.now() / 1000) + sessionTtl;
    const sessionToken = await seal(config, 'session', session, expiresAt);
    return redirect('/auth', [clearTransaction, cookie(config, 'session', sessionToken, sessionTtl)]);
  } catch {
    return page(`<h1>Sign-in did not complete</h1>
      <p>Start again with a String ID account that has a verified MOE email and a display name.</p>
      ${signInForm}`, 403, [clearTransaction], config.issuer.origin);
  }
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  const { method } = request;
  if (method === 'POST' && request.headers.get('Origin') !== url.origin) {
    return page('<h1>Request refused</h1>', 403);
  }
  try {
    const config = settings(request, env);
    if (method === 'GET' && path === '/auth') return await home(request, config);
    if (method === 'POST' && path === '/auth/sign-in') return await signIn(request, config);
    if (method === 'GET' && path === '/auth/callback') return await callback(request, config);
    if (method === 'POST' && path === '/auth/sign-out') {
      return redirect('/auth', [cookie(config, 'session', '', 0), cookie(config, 'transaction', '', 0)]);
    }
    return page('<h1>Page unavailable</h1>', 404);
  } catch {
    return page('<h1>Sign-in is temporarily unavailable</h1><p>You can still browse Tabelog.</p>', 503);
  }
}
