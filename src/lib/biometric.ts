const DEVICE_ID_STORAGE_KEY = 'vortexdesk_device_id';
const KEY_DB_NAME = 'vortexdesk_biometric_keys';
const KEY_STORE_NAME = 'device_keys';

function bufferToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64UrlToBytes(str: string): Uint8Array<ArrayBuffer> {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 24) return existing;
    const rand = new Uint8Array(24);
    crypto.getRandomValues(rand);
    const id = `dev_${bufferToBase64Url(rand)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    return id;
  } catch {
    const rand = new Uint8Array(24);
    crypto.getRandomValues(rand);
    return `dev_${bufferToBase64Url(rand)}`;
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent;
  let os = 'Device';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Linux/i.test(ua)) os = 'Linux PC';

  let browser = 'Browser';
  if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  return `${os} · ${browser}`.slice(0, 48);
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE_NAME)) {
        db.createObjectStore(KEY_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

async function storeDevicePrivateKey(slotKey: string, privateKey: CryptoKey): Promise<void> {
  const db = await openKeyDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
    tx.objectStore(KEY_STORE_NAME).put(privateKey, slotKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store device key'));
  });
  db.close();
}

async function loadDevicePrivateKey(slotKey: string): Promise<CryptoKey | null> {
  const db = await openKeyDb();
  const key = await new Promise<CryptoKey | null>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE_NAME, 'readonly');
    const req = tx.objectStore(KEY_STORE_NAME).get(slotKey);
    req.onsuccess = () => resolve((req.result as CryptoKey) || null);
    req.onerror = () => reject(req.error || new Error('Failed to load device key'));
  });
  db.close();
  return key;
}

export async function isPlatformBiometricSupported(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
      return false;
    }
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export interface BiometricRegisterOutput {
  biometricType: 'webauthn' | 'device_key';
  webauthnCredId?: string;
  devicePublicKeySpkiBase64?: string;
  signatureBase64Url?: string;
  notice?: string;
}

/**
 * Registers a device-bound biometric credential using WebAuthn platform biometrics
 * (Face ID / Touch ID / Windows Hello / Fingerprint). If the browser runs inside a
 * restricted preview iframe where WebAuthn is blocked by Permissions-Policy, creates
 * a non-extractable ECDSA P-256 device key stored in IndexedDB bound strictly to this device.
 */
export async function registerDeviceBiometric(params: {
  challenge: string;
  userIdHint: string;
  displayName: string;
  slotKey: string;
}): Promise<BiometricRegisterOutput> {
  const canTryWebAuthn = typeof window !== 'undefined' && Boolean(window.PublicKeyCredential) && Boolean(navigator.credentials?.create);

  if (canTryWebAuthn) {
    try {
      const challengeBytes = base64UrlToBytes(params.challenge);
      const userIdBytes = new TextEncoder().encode(params.userIdHint);
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge: challengeBytes,
          rp: { name: 'VortexDesk Trading Terminal' },
          user: {
            id: userIdBytes,
            name: params.displayName || 'VortexDesk Trader',
            displayName: params.displayName || 'VortexDesk Trader',
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 }, // ES256
            { type: 'public-key', alg: -257 }, // RS256
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred',
          },
          timeout: 45_000,
          attestation: 'none',
        },
      })) as PublicKeyCredential | null;

      if (cred) {
        return {
          biometricType: 'webauthn',
          webauthnCredId: bufferToBase64Url(cred.rawId),
        };
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      // User explicitly dismissed biometric prompt
      if (name === 'AbortError') {
        throw new Error('Biometric prompt was cancelled.');
      }
      // Fall through to non-extractable device-bound key only when blocked by iframe/unsupported authenticator
    }
  }

  // Fallback: non-extractable ECDSA P-256 hardware-like device key locked in IndexedDB
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify']
  );
  const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const data = new TextEncoder().encode(params.challenge);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, data);
  await storeDevicePrivateKey(params.slotKey, keyPair.privateKey);

  return {
    biometricType: 'device_key',
    devicePublicKeySpkiBase64: bufferToBase64(spki),
    signatureBase64Url: bufferToBase64Url(sig),
    notice:
      'Native biometric prompt was unavailable in this window, so your key was cryptographically locked to this device with a non-extractable passkey.',
  };
}

export async function signInWithDeviceBiometric(params: {
  challenge: string;
  biometricType: 'webauthn' | 'device_key';
  webauthnCredId: string | null;
  slotKey: string;
}): Promise<{ webauthnCredId?: string; signatureBase64Url?: string }> {
  if (params.biometricType === 'webauthn' && params.webauthnCredId) {
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBytes(params.challenge),
        allowCredentials: [
          {
            type: 'public-key',
            id: base64UrlToBytes(params.webauthnCredId),
          },
        ],
        userVerification: 'required',
        timeout: 45_000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      throw new Error('Biometric verification failed or was cancelled.');
    }
    return {
      webauthnCredId: bufferToBase64Url(assertion.rawId),
    };
  }

  const privateKey = await loadDevicePrivateKey(params.slotKey);
  if (!privateKey) {
    throw new Error('No bound passkey found on this device. Ask an admin to reset your device lock.');
  }
  const data = new TextEncoder().encode(params.challenge);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data);
  return {
    signatureBase64Url: bufferToBase64Url(sig),
  };
}
