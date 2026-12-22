import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  AUTH_RETRY_DELAY_MS,
  VigiApiError,
  VigiAuthError,
  VigiClient,
  encryptPassword,
  parsePresets,
} from '../src/vigi/client.js';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
// What the camera sends: a bare SPKI public key, base64 then URL-encoded.
const CAMERA_KEY = encodeURIComponent(
  publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
);

/** Decrypt a PKCS#1 v1.5 block by hand (NO_PADDING decryption is allowed everywhere). */
function decrypt(base64) {
  const block = crypto.privateDecrypt(
    { key: privateKey, padding: crypto.constants.RSA_NO_PADDING },
    Buffer.from(base64, 'base64'),
  );
  assert.equal(block[0], 0x00);
  assert.equal(block[1], 0x02, 'PKCS#1 v1.5 encryption block');
  return block.subarray(block.indexOf(0x00, 2) + 1).toString();
}

const expectedHash = (password) =>
  crypto.createHash('md5').update(`TPCQ75NF2Y:${password}`).digest('hex').toUpperCase();

/** A fake camera behind the client's `post` transport. */
function fakeCamera({ password = 'secret', replies = [] } = {}) {
  const requests = [];
  let session = 0;
  const post = async (url, body) => {
    requests.push({ url, body });
    if (body.user_management?.get_encrypt_info === null) {
      return { data: { nonce: 'z4ngBG5T', key: CAMERA_KEY }, error_code: -40401 };
    }
    if (body.login) {
      const [hash, nonce] = decrypt(body.login.password).split(':');
      if (hash !== expectedHash(password) || nonce !== 'z4ngBG5T') {
        return { error_code: -40411 };
      }
      session += 1;
      return { stok: `token${session}`, user_group: 'root', error_code: 0 };
    }
    return replies.length > 0 ? replies.shift() : { error_code: 0 };
  };
  return { post, requests };
}

test('encryptPassword encrypts MD5(salt + password) and the nonce with the camera key', () => {
  const field = encryptPassword('p@ss', 'abc', decodeURIComponent(CAMERA_KEY));
  assert.equal(decrypt(field), `${expectedHash('p@ss')}:abc`);
});

test('the client logs in, then calls the /stok=<token>/ds endpoint', async () => {
  const camera = fakeCamera();
  const client = new VigiClient({
    host: '192.168.1.20',
    username: 'admin',
    password: 'secret',
    post: camera.post,
  });
  await client.set('led', { config: { enabled: 'off' } });
  assert.equal(camera.requests[0].url, 'https://192.168.1.20/');
  assert.equal(camera.requests[1].body.login.username, 'admin');
  assert.equal(camera.requests[2].url, 'https://192.168.1.20/stok=token1/ds');
  assert.deepEqual(camera.requests[2].body, { method: 'set', led: { config: { enabled: 'off' } } });
});

test('an expired session is renewed once, transparently', async () => {
  const camera = fakeCamera({ replies: [{ error_code: -40401 }, { error_code: 0 }] });
  const client = new VigiClient({
    host: 'cam',
    username: 'admin',
    password: 'secret',
    post: camera.post,
  });
  await client.do('msg_alarm', { manual_msg_alarm: { action: 'start' } });
  const dsUrls = camera.requests.filter((r) => r.url.endsWith('/ds')).map((r) => r.url);
  assert.deepEqual(dsUrls, ['https://cam/stok=token1/ds', 'https://cam/stok=token2/ds']);
});

test('a refused request raises a VigiApiError carrying the camera code', async () => {
  const camera = fakeCamera({ replies: [{ error_code: -40106 }] });
  const client = new VigiClient({
    host: 'cam',
    username: 'admin',
    password: 'secret',
    post: camera.post,
  });
  await assert.rejects(
    client.do('preset', {}),
    (err) => err instanceof VigiApiError && err.code === -40106,
  );
});

test('a wrong password is not retried at every poll (account lockout)', async () => {
  let now = 1_000_000;
  const camera = fakeCamera({ password: 'right' });
  const client = new VigiClient({
    host: 'cam',
    username: 'admin',
    password: 'wrong',
    post: camera.post,
    now: () => now,
  });
  await assert.rejects(client.getMany(), VigiAuthError);
  const attempts = camera.requests.length;
  await assert.rejects(client.getMany(), /waiting before trying again/);
  assert.equal(camera.requests.length, attempts, 'no new login attempt during the back-off');
  now += AUTH_RETRY_DELAY_MS;
  await assert.rejects(client.getMany(), /check the user name and password/);
  assert.ok(camera.requests.length > attempts, 'tried again after the back-off');
});

test('getMany reads every module in one request and keeps only the answered ones', async () => {
  const camera = fakeCamera({
    replies: [
      {
        error_code: 0,
        device_info: { basic_info: { mac: 'AA-BB-CC-DD-EE-01' } },
        motion_detection: { motion_det: { enabled: 'on' } },
        msg_alarm: {},
        led: { config: { enabled: 'off' } },
        lens_mask: { lens_mask_info: {} },
        preset: { preset: { id: ['1', '2'], name: ['Gate', 'Drive%20way'] } },
      },
    ],
  });
  const client = new VigiClient({
    host: 'cam',
    username: 'admin',
    password: 'secret',
    post: camera.post,
  });
  const data = await client.getMany();
  const request = camera.requests.at(-1).body;
  assert.equal(request.method, 'get');
  assert.deepEqual(request.device_info, { name: 'basic_info' });
  assert.deepEqual(request.preset, { name: 'preset' });
  assert.deepEqual(Object.keys(data).sort(), ['device_info', 'led', 'motion', 'presets']);
  assert.deepEqual(data.presets, [
    { id: '1', name: 'Gate' },
    { id: '2', name: 'Drive way' },
  ]);
});

test('parsePresets accepts a single preset sent as bare strings', () => {
  assert.deepEqual(parsePresets({ id: '3', name: 'Porch' }), [{ id: '3', name: 'Porch' }]);
  assert.equal(parsePresets({}), undefined, 'no id: a failed read, not "no presets"');
});
