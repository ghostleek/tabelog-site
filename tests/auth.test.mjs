import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { exportJWK, generateKeyPair, jwtDecrypt, SignJWT } from 'jose';
import { calculatePKCECodeChallenge } from 'oauth4webapi';
import { onRequest } from '../functions/auth/[[path]].js';

test('external relying party verifies the callback before opening a local session', async t => {
  const [{ privateKey, publicKey }, { privateKey: wrongKey }] = await Promise.all([
    generateKeyPair('RS256'), generateKeyPair('RS256'),
  ]);
  const key = randomBytes(32);
  const clientId = 'pilot';
  const clientSecret = 'test-client-secret';
  const appOrigin = 'https://tabelog.kahhow.com';
  const issuerOrigin = 'https://id.string.sg';
  const redirectUri = `${appOrigin}/auth/callback`;
  const subject = 'sample-account';
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  let authorization;
  let mode;
  const testUntil = Math.floor(Date.now() / 1000) + 120;
  let exchanges = 0;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, issuerOrigin);
    if (mode === 'outage') throw new TypeError('fetch failed');
    if (url.pathname === '/.well-known/openid-configuration') {
      return Response.json({
        issuer: issuerOrigin,
        authorization_endpoint: `${issuerOrigin}/oidc/authorize`,
        token_endpoint: `${issuerOrigin}/oidc/token`,
        jwks_uri: `${issuerOrigin}/oidc/jwks`,
      });
    }
    if (url.pathname === '/oidc/jwks') return Response.json({ keys: [jwk] });
    assert.equal(url.pathname, '/oidc/token');
    exchanges++;
    const grant = new URLSearchParams(init.body);
    const auth = new Headers(init.headers).get('authorization');
    assert.match(auth, /^Basic /);
    const [encodedId, encodedSecret] = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':');
    assert.equal(new URLSearchParams(`value=${encodedId}`).get('value'), clientId);
    assert.equal(new URLSearchParams(`value=${encodedSecret}`).get('value'), clientSecret);
    assert.equal(grant.get('code'), 'example-code');
    assert.equal(grant.get('redirect_uri'), redirectUri);
    assert.equal(await calculatePKCECodeChallenge(grant.get('code_verifier')), authorization.get('code_challenge'));
    const testToken = mode === 'test';
    const token = await new SignJWT({
      name: mode === 'missing-name' ? '' : '<Mei Tan>',
      moe_email_verified: mode !== 'unverified' && !testToken,
      ...(testToken ? { pilot_test_until: testUntil } : {}),
      nonce: mode === 'wrong-nonce' ? 'wrong' : authorization.get('nonce'),
    }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(mode === 'wrong-issuer' ? 'https://example.invalid' : issuerOrigin)
      .setAudience(mode === 'wrong-audience' ? 'other-app' : clientId)
      .setSubject(subject)
      .setIssuedAt()
      .setExpirationTime(mode === 'expired' ? Math.floor(Date.now() / 1000) - 60 : '5m')
      .sign(mode === 'wrong-signature' ? wrongKey : privateKey);
    return Response.json({ token_type: 'Bearer', access_token: 'test-access-token', id_token: token });
  });
  const env = {
    STRING_ID_CLIENT_ID: clientId,
    STRING_ID_CLIENT_SECRET: clientSecret,
    STRING_ID_SESSION_SECRET: key.toString('base64url'),
  };
  const send = (url, init) => onRequest({ request: new Request(url, init), env });

  async function start() {
    const response = await send(`${appOrigin}/auth/sign-in`, { method: 'POST', headers: { Origin: appOrigin } });
    assert.equal(response.status, 303);
    authorization = new URL(response.headers.get('location')).searchParams;
    assert.equal(authorization.get('scope'), 'openid');
    assert.equal(authorization.get('code_challenge_method'), 'S256');
    assert.equal(authorization.get('redirect_uri'), redirectUri);
    const [transaction] = response.headers.getSetCookie();
    assert.match(transaction, /^__Host-tabelog-transaction=.*; HttpOnly; SameSite=Lax; Max-Age=600; Secure$/);
    return transaction.split(';', 1)[0];
  }

  async function finish(transaction, params) {
    const url = new URL(redirectUri);
    url.search = new URLSearchParams({ state: authorization.get('state'), ...params });
    if (!params?.error) url.searchParams.set('code', 'example-code');
    return send(url, { headers: { Cookie: transaction } });
  }

  const signedOut = await send(appOrigin + '/auth');
  assert.match(await signedOut.text(), /Sign in with String ID/);
  const first = await finish(await start());
  assert.equal(first.status, 303);
  assert.equal(first.headers.get('location'), '/auth');
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const [cleared, session] = first.headers.getSetCookie();
  assert.match(cleared, /Max-Age=0/);
  assert.match(session, /^__Host-tabelog-session=.*; HttpOnly; SameSite=Lax; Max-Age=3600; Secure$/);
  const sessionCookie = session.split(';', 1)[0];
  const { payload } = await jwtDecrypt(sessionCookie.slice(sessionCookie.indexOf('=') + 1), key);
  assert.deepEqual(payload.account, [issuerOrigin, subject]);
  assert.equal('email' in payload, false);
  const signedIn = await send(appOrigin + '/auth', { headers: { Cookie: sessionCookie } });
  assert.match(await signedIn.text(), /Hello, &lt;Mei Tan&gt;/);
  assert.equal(exchanges, 1);

  const logout = await send(appOrigin + '/auth/sign-out', {
    method: 'POST', headers: { Origin: appOrigin, Cookie: sessionCookie },
  });
  assert.equal(logout.status, 303);
  assert.match(logout.headers.getSetCookie()[0], /Max-Age=0/);
  const tampered = await send(appOrigin + '/auth', { headers: { Cookie: sessionCookie + 'invalid' } });
  assert.match(await tampered.text(), /Sign in with String ID/);

  const missingCookie = await finish('');
  assert.equal(missingCookie.status, 403);
  const wrongState = await finish(await start(), { state: 'wrong-state' });
  assert.equal(wrongState.status, 403);
  const decline = await finish(await start(), { error: 'access_denied' });
  assert.equal(decline.status, 403);
  assert.equal(exchanges, 1);

  for (mode of ['unverified', 'missing-name', 'wrong-nonce', 'wrong-issuer', 'wrong-audience', 'expired', 'wrong-signature']) {
    const denied = await finish(await start());
    assert.equal(denied.status, 403, mode);
    assert.match(await denied.text(), /Sign-in did not complete/);
    assert.equal(denied.headers.getSetCookie().length, 1);
    assert.match(denied.headers.getSetCookie()[0], /Max-Age=0/);
  }
  assert.equal(exchanges, 8);

  mode = undefined;
  const beforeOutage = await start();
  mode = 'outage';
  const outage = await finish(beforeOutage);
  assert.equal(outage.status, 503);
  assert.match(await outage.text(), /temporarily unavailable/);
  assert.equal(outage.headers.has('set-cookie'), false);

  mode = 'test';
  assert.equal((await finish(await start())).status, 403);
  assert.equal((await send('https://tabelog.pages.dev/auth')).status, 503);
  assert.equal((await onRequest({ request: new Request(appOrigin + '/auth'), env: {} })).status, 503);
  for (const path of ['sign-in', 'sign-out']) {
    const result = await send(appOrigin + '/auth/' + path, {
      method: 'POST', headers: { Origin: 'https://other.example' },
    });
    assert.equal(result.status, 403);
    assert.equal(result.headers.has('set-cookie'), false);
  }
});
