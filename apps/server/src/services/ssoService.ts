import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import { Client } from 'ldapts';
import type { AppConfig } from '../config.js';
import type { Database, UsersTable } from '../db/types.js';
import { resolveMasterKey } from './cryptoService.js';
import { ServiceHttpError } from './repositoryService.js';

export function isOidcEnabled(config: AppConfig): boolean {
  return Boolean(
    config.OIDC_ISSUER_URL.trim() &&
      config.OIDC_CLIENT_ID.trim() &&
      config.OIDC_REDIRECT_URI.trim(),
  );
}

export function isLdapEnabled(config: AppConfig): boolean {
  return Boolean(config.LDAP_URL.trim() && config.LDAP_BASE_DN.trim());
}

export function escapeLdapFilterValue(input: string): string {
  let out = '';
  for (const ch of input) {
    if (ch === '\\') out += '\\5c';
    else if (ch === '*') out += '\\2a';
    else if (ch === '(') out += '\\28';
    else if (ch === ')') out += '\\29';
    else if (ch === '\0') out += '\\00';
    else out += ch;
  }
  return out;
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
}

export async function discoverOidc(
  issuerUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<OidcDiscoveryDocument> {
  const base = issuerUrl.trim().replace(/\/+$/, '');
  const res = await fetchFn(`${base}/.well-known/openid-configuration`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new ServiceHttpError(502, `OIDC discovery failed (${res.status})`);
  }
  const doc = (await res.json()) as Partial<OidcDiscoveryDocument>;
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new ServiceHttpError(502, 'OIDC discovery document is incomplete');
  }
  return {
    issuer: doc.issuer || base,
    authorization_endpoint: doc.authorization_endpoint,
    token_endpoint: doc.token_endpoint,
    jwks_uri: doc.jwks_uri,
    userinfo_endpoint: doc.userinfo_endpoint,
  };
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export interface OidcTxPayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  exp: number;
}

export function getSsoSigningSecret(config: AppConfig): Buffer {
  return resolveMasterKey(config);
}

export function signOidcTx(payload: OidcTxPayload, secret: Buffer): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOidcTx(token: string, secret: Buffer): OidcTxPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];
  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OidcTxPayload;
    if (!parsed.state || !parsed.nonce || !parsed.codeVerifier || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface JwkKey {
  kid?: string;
  kty: string;
  use?: string;
  alg?: string;
  [key: string]: unknown;
}

export interface IdTokenClaims {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  exp?: number;
  nonce?: string;
  email?: string;
  name?: string;
  preferred_username?: string;
}

export async function verifyIdTokenJwt(
  idToken: string,
  opts: {
    jwksUri: string;
    expectedIssuer: string;
    expectedAudience: string;
    expectedNonce: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<IdTokenClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new ServiceHttpError(401, 'Invalid OIDC id_token format');
  }
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const claims = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8'),
  ) as IdTokenClaims;

  const jwksRes = await fetchFn(opts.jwksUri, { headers: { Accept: 'application/json' } });
  if (!jwksRes.ok) {
    throw new ServiceHttpError(502, `Failed to fetch OIDC JWKS (${jwksRes.status})`);
  }
  const jwks = (await jwksRes.json()) as { keys?: JwkKey[] };
  const keys = jwks.keys ?? [];
  const matchingKey =
    (header.kid ? keys.find((k) => k.kid === header.kid) : undefined) ??
    (keys.length === 1 ? keys[0] : keys.find((k) => !k.use || k.use === 'sig'));

  if (!matchingKey) {
    throw new ServiceHttpError(401, 'No matching JWK found for id_token');
  }

  const publicKey = crypto.createPublicKey({
    key: matchingKey as crypto.webcrypto.JsonWebKey,
    format: 'jwk',
  });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');

  let valid = false;
  if (header.alg === 'RS256') {
    valid = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  } else if (header.alg === 'PS256') {
    valid = crypto.verify(
      'RSA-SHA256',
      signingInput,
      { key: publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
      signature,
    );
  } else if (header.alg === 'ES256') {
    valid = crypto.verify(
      'sha256',
      signingInput,
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      signature,
    );
  } else {
    throw new ServiceHttpError(401, `Unsupported OIDC id_token alg: ${header.alg ?? 'none'}`);
  }

  if (!valid) {
    throw new ServiceHttpError(401, 'Invalid OIDC id_token signature');
  }

  const normExpectedIss = opts.expectedIssuer.replace(/\/+$/, '');
  const normActualIss = (claims.iss ?? '').replace(/\/+$/, '');
  if (!claims.iss || normActualIss !== normExpectedIss) {
    throw new ServiceHttpError(401, 'OIDC id_token issuer mismatch');
  }

  const audList = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
  if (!audList.includes(opts.expectedAudience)) {
    throw new ServiceHttpError(401, 'OIDC id_token audience mismatch');
  }

  if (!claims.exp || claims.exp * 1000 <= Date.now() - 60_000) {
    throw new ServiceHttpError(401, 'OIDC id_token is expired');
  }

  if (claims.nonce !== opts.expectedNonce) {
    throw new ServiceHttpError(401, 'OIDC id_token nonce mismatch');
  }

  if (!claims.sub) {
    throw new ServiceHttpError(401, 'OIDC id_token missing sub claim');
  }

  return claims;
}

export async function exchangeOidcCode(
  config: AppConfig,
  discovery: OidcDiscoveryDocument,
  code: string,
  codeVerifier: string,
  expectedNonce: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ subject: string; email: string; displayName: string }> {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.OIDC_REDIRECT_URI,
    client_id: config.OIDC_CLIENT_ID,
    code_verifier: codeVerifier,
  });
  if (config.OIDC_CLIENT_SECRET) {
    form.set('client_secret', config.OIDC_CLIENT_SECRET);
  }

  const tokenRes = await fetchFn(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });
  if (!tokenRes.ok) {
    throw new ServiceHttpError(401, `OIDC token exchange failed (${tokenRes.status})`);
  }

  const tokenData = (await tokenRes.json()) as {
    id_token?: string;
    access_token?: string;
  };
  if (!tokenData.id_token) {
    throw new ServiceHttpError(401, 'OIDC token response missing id_token');
  }

  const claims = await verifyIdTokenJwt(
    tokenData.id_token,
    {
      jwksUri: discovery.jwks_uri,
      expectedIssuer: discovery.issuer,
      expectedAudience: config.OIDC_CLIENT_ID,
      expectedNonce,
    },
    fetchFn,
  );

  let email = claims.email;
  let displayName = claims.name || claims.preferred_username;

  if ((!email || !displayName) && tokenData.access_token && discovery.userinfo_endpoint) {
    const uiRes = await fetchFn(discovery.userinfo_endpoint, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json',
      },
    });
    if (uiRes.ok) {
      const ui = (await uiRes.json()) as {
        email?: string;
        name?: string;
        preferred_username?: string;
      };
      email = email || ui.email;
      displayName = displayName || ui.name || ui.preferred_username;
    }
  }

  if (!email) {
    throw new ServiceHttpError(401, 'OIDC profile missing email claim');
  }

  return {
    subject: claims.sub!,
    email: email.toLowerCase(),
    displayName: displayName || email.split('@')[0] || 'SSO User',
  };
}

export type LdapAuthenticator = (
  config: AppConfig,
  username: string,
  password: string,
) => Promise<{ dn: string; email: string; displayName: string } | null>;

function pickLdapAttr(entry: Record<string, unknown>, attr: string): string {
  const val = entry[attr];
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

export const defaultLdapAuthenticate: LdapAuthenticator = async (config, username, password) => {
  const client = new Client({
    url: config.LDAP_URL,
    tlsOptions: {
      rejectUnauthorized: config.LDAP_TLS_REJECT_UNAUTHORIZED,
    },
  });

  try {
    if (config.LDAP_BIND_DN) {
      await client.bind(config.LDAP_BIND_DN, config.LDAP_BIND_PASSWORD);
    }
    const safeUser = escapeLdapFilterValue(username);
    const filter = config.LDAP_USER_FILTER.replaceAll('{{username}}', safeUser);
    const { searchEntries } = await client.search(config.LDAP_BASE_DN, {
      scope: 'sub',
      filter,
      attributes: [config.LDAP_EMAIL_ATTR, config.LDAP_NAME_ATTR, 'dn'],
    });
    const entry = searchEntries[0] as Record<string, unknown> | undefined;
    if (!entry || typeof entry.dn !== 'string') {
      return null;
    }

    await client.bind(entry.dn, password);

    const emailAttr = pickLdapAttr(entry, config.LDAP_EMAIL_ATTR);
    const email = (emailAttr || (username.includes('@') ? username : `${username}@ldap.local`)).toLowerCase();
    const displayName = pickLdapAttr(entry, config.LDAP_NAME_ATTR) || username;

    return { dn: entry.dn, email, displayName };
  } catch {
    return null;
  } finally {
    try {
      await client.unbind();
    } catch {
      // ignore unbind error
    }
  }
};

export async function provisionOrFindSsoUser(
  db: Kysely<Database>,
  config: AppConfig,
  params: {
    provider: 'oidc' | 'ldap';
    subject: string;
    email: string;
    displayName: string;
  },
): Promise<UsersTable> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const now = new Date().toISOString();

  let existing = await db
    .selectFrom('users')
    .selectAll()
    .where('auth_provider', '=', params.provider)
    .where('external_subject', '=', params.subject)
    .executeTakeFirst();

  if (!existing) {
    existing = await db
      .selectFrom('users')
      .selectAll()
      .where('email', '=', normalizedEmail)
      .executeTakeFirst();
  }

  if (existing) {
    if (existing.is_active !== 1) {
      throw new ServiceHttpError(403, 'Account is disabled');
    }
    await db
      .updateTable('users')
      .set({
        display_name: params.displayName,
        external_subject: existing.external_subject ?? params.subject,
        updated_at: now,
      })
      .where('id', '=', existing.id)
      .execute();

    return {
      ...existing,
      display_name: params.displayName,
      external_subject: existing.external_subject ?? params.subject,
      updated_at: now,
    };
  }

  const newUser: UsersTable = {
    id: crypto.randomUUID(),
    email: normalizedEmail,
    password_hash: null,
    display_name: params.displayName,
    role: config.SSO_DEFAULT_ROLE,
    auth_provider: params.provider,
    external_subject: params.subject,
    is_active: 1,
    created_at: now,
    updated_at: now,
  };

  await db.insertInto('users').values(newUser).execute();
  return newUser;
}
