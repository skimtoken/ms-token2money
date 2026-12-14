// WebCrypto authentication helpers (Zero external crypto dependencies)
import { AuthClaims } from "../types";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function b64urlEncode(data: Uint8Array): string {
  let str = '';
  for (let i = 0; i < data.length; i++) {
    str += String.fromCharCode(data[i]);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str: string): Uint8Array {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    arr[i] = raw.charCodeAt(i);
  }
  return arr;
}

/**
 * Hash password using PBKDF2 with SHA-256 and 100,000 iterations.
 */
export async function hashPassword(password: string, customSalt?: string): Promise<{ hash: string; salt: string }> {
  let saltBytes: Uint8Array;
  if (customSalt) {
    saltBytes = b64urlDecode(customSalt);
  } else {
    saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );

  const derivedKey = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  const hash = b64urlEncode(new Uint8Array(derivedKey));
  const salt = b64urlEncode(saltBytes);
  return { hash, salt };
}

/**
 * Constant-time string comparison for fixed-format hashes and tokens.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  if (bytesA.length !== bytesB.length || bytesA.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/**
 * Constant-time comparison via SHA-256 digests so secret lengths are not leaked.
 */
export async function timingSafeEqualDigest(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/**
 * Verify a plain password against stored hash & salt.
 */
export async function verifyPassword(password: string, storedHash: string, storedSalt: string): Promise<boolean> {
  if (!storedHash || !storedSalt) return false;
  const { hash } = await hashPassword(password, storedSalt);
  return timingSafeEqual(hash, storedHash);
}

/**
 * Sign a JWT using HMAC-SHA256.
 */
export async function signJwt(payload: Record<string, unknown>, secretKey: string): Promise<string> {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = b64urlEncode(encoder.encode(JSON.stringify(header)));
  const encodedPayload = b64urlEncode(encoder.encode(JSON.stringify(payload)));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(dataToSign));
  const encodedSignature = b64urlEncode(new Uint8Array(signature));

  return `${dataToSign}.${encodedSignature}`;
}

/**
 * Verify a JWT using HMAC-SHA256.
 */
export async function verifyJwt(token: string, secretKey: string): Promise<AuthClaims | null> {
  try {
    if (!token || !secretKey) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;

    const [headerB64, payloadB64, signatureB64] = parts;
    const headerJson = decoder.decode(b64urlDecode(headerB64));
    const header = JSON.parse(headerJson) as { alg?: unknown; typ?: unknown };
    if (header.alg !== 'HS256') return null;

    const dataToSign = `${headerB64}.${payloadB64}`;

    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secretKey),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const signature = b64urlDecode(signatureB64);
    const isValid = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(dataToSign));
    if (!isValid) return null;

    const payloadJson = decoder.decode(b64urlDecode(payloadB64));
    const payload = JSON.parse(payloadJson) as AuthClaims;

    if (typeof payload.sub !== 'string' || !payload.sub) {
      return null;
    }

    // Require valid, unexpired numeric exp claim
    if (
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}
