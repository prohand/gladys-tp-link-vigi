// -----------------------------------------------------------------------------
// Client of the local HTTPS JSON API of a TP-Link VIGI camera (port 443).
//
// The same API the camera's own web interface uses, the one the Home Assistant
// "VIGICam" integration drives:
//   1. POST / {"method":"do","user_management":{"get_encrypt_info":null}}
//      -> a nonce and an RSA public key (the reply carries a non-zero
//         error_code on purpose: the payload is the point);
//   2. password field = base64(RSA_PKCS1_v1_5(MD5("TPCQ75NF2Y:" + password)
//      uppercase hex + ":" + nonce));
//   3. POST / {"method":"do","login":{...}} -> a session token, `stok`;
//   4. every later call: POST /stok=<stok>/ds {"method":"get"|"set"|"do", ...}.
//
// The camera's certificate is signed by a TP-Link internal CA: it cannot be
// verified, the traffic stays on the LAN.
// -----------------------------------------------------------------------------

import https from 'node:https';
import crypto from 'node:crypto';

// Fixed salt the firmware prepends to the password before hashing it.
const PASSWORD_SALT = 'TPCQ75NF2Y:';

// Session expired / invalid token: log in again and retry once.
const SESSION_EXPIRED_CODES = new Set([-40401, -40415]);

const REQUEST_TIMEOUT_MS = 10_000;

// A refused login must not be retried at every poll: the camera locks the
// account after a few failures in a row.
export const AUTH_RETRY_DELAY_MS = 5 * 60 * 1000;

export class VigiError extends Error {}

export class VigiAuthError extends VigiError {}

export class VigiApiError extends VigiError {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// What a poll reads, as result key -> [module, section]. The camera answers
// several modules in ONE "get"; a module it does not support comes back as an
// empty object, without failing the others.
export const POLL_READS = {
  device_info: ['device_info', 'basic_info'],
  motion: ['motion_detection', 'motion_det'],
  alarm: ['msg_alarm', 'chn1_msg_alarm_info'],
  led: ['led', 'config'],
  lens_mask: ['lens_mask', 'lens_mask_info'],
  presets: ['preset', 'preset'],
};

/**
 * The password field of the login request.
 * @param {string} password plaintext password of the camera account
 * @param {string} nonce nonce of the get_encrypt_info reply
 * @param {string} key RSA public key of the reply (base64 SPKI or PKCS#1, or PEM)
 */
export function encryptPassword(password, nonce, key) {
  const hash = crypto
    .createHash('md5')
    .update(PASSWORD_SALT + password)
    .digest('hex')
    .toUpperCase();
  return crypto
    .publicEncrypt(
      { key: loadPublicKey(key), padding: crypto.constants.RSA_PKCS1_PADDING },
      Buffer.from(`${hash}:${nonce}`),
    )
    .toString('base64');
}

function loadPublicKey(key) {
  if (key.includes('BEGIN')) {
    return crypto.createPublicKey(key);
  }
  const der = Buffer.from(key, 'base64');
  // The cameras send a bare SubjectPublicKeyInfo; accept a PKCS#1 body too.
  for (const type of ['spki', 'pkcs1']) {
    try {
      return crypto.createPublicKey({ key: der, format: 'der', type });
    } catch {
      // try the next encoding
    }
  }
  throw new VigiError('Unreadable login key sent by the camera');
}

/**
 * POST a JSON body over HTTPS, without certificate verification (the camera
 * uses a self-signed certificate), and resolve the parsed JSON reply.
 */
export function httpsPostJson(url, body, { timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body));
    const request = https.request(
      url,
      {
        method: 'POST',
        rejectUnauthorized: false,
        // One connection per request: some firmware closes it after each reply.
        agent: false,
        headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
        timeout: timeoutMs,
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(new VigiError(`Unreadable reply (HTTP ${response.statusCode})`));
          }
        });
        response.on('error', (err) => reject(new VigiError(err.message)));
      },
    );
    request.on('timeout', () => request.destroy(new VigiError('Request timed out')));
    request.on('error', (err) =>
      reject(err instanceof VigiError ? err : new VigiError(err.message)),
    );
    request.end(payload);
  });
}

/** `{ id: [...], name: [...] }` (names URL-encoded) -> `[{ id, name }]`. */
export function parsePresets(section) {
  if (!section || typeof section !== 'object' || section.id === undefined) {
    return undefined;
  }
  const ids = [].concat(section.id);
  const names = [].concat(section.name ?? []);
  return ids.map((id, index) => ({ id: String(id), name: safeDecode(names[index] ?? id) }));
}

export function safeDecode(value) {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export class VigiClient {
  /**
   * @param {object} options
   * @param {string} options.host camera IP address or host name (optionally host:port)
   * @param {string} options.username camera account (admin by default on VIGI)
   * @param {string} options.password camera account password
   * @param {(url: string, body: object) => Promise<object>} [options.post] HTTP transport
   * @param {() => number} [options.now] clock, for the login back-off
   */
  constructor({ host, username, password, post = httpsPostJson, now = Date.now }) {
    this.host = host;
    this.username = username;
    this.password = password;
    this.post = post;
    this.now = now;
    this.baseUrl = `https://${host}`;
    this.stok = null;
    this.authBlockedUntil = 0;
  }

  async login() {
    if (this.now() < this.authBlockedUntil) {
      throw new VigiAuthError('Login refused recently: waiting before trying again');
    }
    const info = await this.post(`${this.baseUrl}/`, {
      method: 'do',
      user_management: { get_encrypt_info: null },
    });
    const nonce = info?.data?.nonce;
    const key = info?.data?.key ?? info?.data?.key_2;
    if (!nonce || !key) {
      throw new VigiError('The camera did not send its login parameters');
    }
    const reply = await this.post(`${this.baseUrl}/`, {
      method: 'do',
      login: {
        username: this.username,
        password: encryptPassword(this.password, nonce, safeDecode(key)),
        passwdType: 'md5',
        encrypt_type: '2',
      },
    });
    // VIGI firmware answers the token at the top level, Tapo under `result`.
    const stok = reply?.stok ?? reply?.result?.stok;
    if (!stok) {
      this.authBlockedUntil = this.now() + AUTH_RETRY_DELAY_MS;
      throw new VigiAuthError(
        `Login refused by the camera (error ${reply?.error_code ?? 'unknown'}): check the user name and password`,
      );
    }
    this.stok = stok;
  }

  async request(body) {
    if (!this.stok) {
      await this.login();
    }
    let reply = await this.post(`${this.baseUrl}/stok=${this.stok}/ds`, body);
    if (SESSION_EXPIRED_CODES.has(reply?.error_code)) {
      this.stok = null;
      await this.login();
      reply = await this.post(`${this.baseUrl}/stok=${this.stok}/ds`, body);
    }
    const code = reply?.error_code ?? 0;
    if (code !== 0) {
      throw new VigiApiError(code, `The camera refused the request (error ${code})`);
    }
    return reply;
  }

  /**
   * Read several POLL_READS keys in one request. Resolves only the keys the
   * camera answered (`presets` parsed to `[{ id, name }]`).
   */
  async getMany(keys = Object.keys(POLL_READS)) {
    const body = { method: 'get' };
    for (const key of keys) {
      const [module, section] = POLL_READS[key];
      const names = body[module]?.name;
      body[module] = { name: names === undefined ? section : [].concat(names, section) };
    }
    const reply = await this.request(body);
    const out = {};
    for (const key of keys) {
      const [module, section] = POLL_READS[key];
      const data = reply[module]?.[section];
      if (key === 'presets') {
        const presets = parsePresets(data);
        if (presets) {
          out.presets = presets;
        }
      } else if (data && typeof data === 'object' && Object.keys(data).length > 0) {
        out[key] = data;
      }
    }
    return out;
  }

  set(module, fields) {
    return this.request({ method: 'set', [module]: fields });
  }

  do(module, action) {
    return this.request({ method: 'do', [module]: action });
  }
}
