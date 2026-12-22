// -----------------------------------------------------------------------------
// Still image of a VIGI camera: one frame of its RTSP sub-stream, encoded to
// JPEG by ffmpeg (installed in the Docker image).
//
// The sub-stream (`stream2`, 640×360 or so) keeps the capture fast and light
// on the camera; the frame is re-encoded until it fits the SDK image budget
// (`image/jpg;base64,...`, 150 KB at most).
// -----------------------------------------------------------------------------

import { spawn as nodeSpawn } from 'node:child_process';

export const IMAGE_PREFIX = 'image/jpg;base64,';
// The whole `image/jpg;base64,...` string, as Gladys measures it.
export const MAX_IMAGE_LENGTH = 150 * 1024;

const CAPTURE_TIMEOUT_MS = 12_000;

// Successive encodings: the second one only when the first is too heavy.
const ENCODINGS = [
  { maxWidth: 1280, quality: 5 },
  { maxWidth: 640, quality: 12 },
];

export function rtspUrl({ host, username, password, port = 554, stream = 'stream2' }) {
  // Strip a port the user may have typed for the web interface (host:443).
  const address = host.replace(/:\d+$/, '');
  return `rtsp://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${address}:${port}/${stream}`;
}

export function toDataUri(jpeg) {
  return `${IMAGE_PREFIX}${jpeg.toString('base64')}`;
}

function runFfmpeg(spawn, url, { maxWidth, quality }, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-rtsp_transport',
        'tcp',
        '-i',
        url,
        '-frames:v',
        '1',
        '-vf',
        `scale='min(${maxWidth},iw)':-2`,
        '-q:v',
        String(quality),
        '-f',
        'image2',
        '-vcodec',
        'mjpeg',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const chunks = [];
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('the camera did not send an image in time'));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (err) => {
      clearTimeout(timer);
      // ENOENT: ffmpeg missing (development machine without it).
      reject(new Error(`ffmpeg could not run (${err.code ?? err.message})`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const jpeg = Buffer.concat(chunks);
      if (code === 0 && jpeg.length > 0) {
        resolve(jpeg);
      } else {
        // Never the ffmpeg output: it may contain the RTSP URL, password included.
        reject(new Error(`no image from the RTSP stream (ffmpeg exit code ${code})`));
      }
    });
  });
}

/**
 * Capture one frame and resolve it as an `image/jpg;base64,...` string.
 * @param {object} camera `{ host, username, password }`
 * @param {object} [options] `{ spawn, timeoutMs, stream }`, injectable for the tests
 */
export async function captureSnapshot(
  camera,
  { spawn = nodeSpawn, timeoutMs = CAPTURE_TIMEOUT_MS, stream } = {},
) {
  const url = rtspUrl({ ...camera, stream });
  for (const encoding of ENCODINGS) {
    const image = toDataUri(await runFfmpeg(spawn, url, encoding, timeoutMs));
    if (image.length <= MAX_IMAGE_LENGTH) {
      return image;
    }
  }
  throw new Error('the camera image stays over 150 KB');
}
