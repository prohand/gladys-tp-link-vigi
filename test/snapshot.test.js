import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { MAX_IMAGE_LENGTH, captureSnapshot, rtspUrl } from '../src/vigi/snapshot.js';
import { JPEG_BASE64 } from './helpers.js';

const CAMERA = { host: '192.168.1.20', username: 'admin', password: 'p@ss:word' };

/** A fake `spawn`: each run writes the next output and exits with its code. */
function fakeSpawn(outputs) {
  const runs = [];
  const spawn = (command, args) => {
    runs.push({ command, args });
    const { bytes, code = 0 } = outputs[runs.length - 1];
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {};
    setImmediate(() => {
      child.stdout.end(bytes);
      child.stdout.on('end', () => child.emit('close', code));
      child.stdout.resume();
    });
    return child;
  };
  return { spawn, runs };
}

test('the RTSP URL of the sub-stream escapes the credentials and drops a web port', () => {
  assert.equal(
    rtspUrl({ ...CAMERA, host: '192.168.1.20:443' }),
    'rtsp://admin:p%40ss%3Aword@192.168.1.20:554/stream2',
  );
});

test('captureSnapshot resolves the ffmpeg frame as an image/jpg data string', async () => {
  const { spawn, runs } = fakeSpawn([{ bytes: Buffer.from(JPEG_BASE64, 'base64') }]);
  const image = await captureSnapshot(CAMERA, { spawn });
  assert.equal(image, `image/jpg;base64,${JPEG_BASE64}`);
  assert.equal(runs[0].command, 'ffmpeg');
  assert.ok(runs[0].args.includes('rtsp://admin:p%40ss%3Aword@192.168.1.20:554/stream2'));
});

test('a frame over the 150 KB budget is captured again, smaller', async () => {
  const { spawn, runs } = fakeSpawn([
    { bytes: Buffer.alloc(MAX_IMAGE_LENGTH) },
    { bytes: Buffer.alloc(1000) },
  ]);
  const image = await captureSnapshot(CAMERA, { spawn });
  assert.ok(image.length <= MAX_IMAGE_LENGTH);
  assert.equal(runs.length, 2);
  assert.ok(
    runs[1].args.some((arg) => arg.includes('640')),
    'the second run downscales',
  );
});

test('a failed capture never exposes the password', async () => {
  const { spawn } = fakeSpawn([{ bytes: Buffer.alloc(0), code: 1 }]);
  await assert.rejects(captureSnapshot(CAMERA, { spawn }), (err) => {
    assert.ok(!err.message.includes('p@ss'), err.message);
    assert.match(err.message, /no image/);
    return true;
  });
});
