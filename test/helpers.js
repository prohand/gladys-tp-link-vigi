// -----------------------------------------------------------------------------
// Test doubles of the cameras: an API client, an ONVIF listener and an image
// capture that never touch the network. Shared by the test files.
// -----------------------------------------------------------------------------

// A tiny valid JPEG (1×1 pixel).
export const JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof' +
  'Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwh' +
  'MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAAR' +
  'CAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA' +
  'AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK' +
  'FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWG' +
  'h4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl' +
  '5ufo6erx8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCwooor8/P3E//Z';

export const IMAGE = `image/jpg;base64,${JPEG_BASE64}`;

export const FRONT_HOST = '192.168.1.20';
export const GARDEN_HOST = '192.168.1.21';

/** What a pan-tilt VIGI C540V answers to the poll request. */
export function ptzCameraData() {
  return {
    device_info: {
      device_alias: 'Front%20door',
      device_model: 'VIGI C540V 1.0',
      mac: 'AA-BB-CC-DD-EE-01',
      sw_version: '1.1.0 Build 240101',
    },
    motion: { enabled: 'on', digital_sensitivity: '50' },
    alarm: { enabled: 'off', light_alarm_enabled: 'on', sound_alarm_enabled: 'on' },
    led: { enabled: 'on' },
    lens_mask: { enabled: 'off' },
    presets: [
      { id: '1', name: 'Gate' },
      { id: '2', name: 'Drive way' },
    ],
  };
}

/** A fixed camera without siren nor presets. */
export function fixedCameraData() {
  return {
    device_info: { device_model: 'VIGI C340I 1.0', mac: 'aa:bb:cc:dd:ee:02' },
    motion: { enabled: 'off' },
    led: { enabled: 'off' },
  };
}

/**
 * Cameras the fake clients serve, keyed by host. Set `fail` on one to make
 * it unreachable. `calls` records every set/do request.
 */
export function createFakeCameras(cameras = { [FRONT_HOST]: ptzCameraData() }) {
  const state = Object.fromEntries(
    Object.entries(cameras).map(([host, data]) => [host, { data, fail: false, calls: [] }]),
  );
  const createClient = ({ host }) => ({
    host,
    async getMany() {
      const camera = state[host];
      if (!camera || camera.fail) {
        throw new Error('Request timed out');
      }
      return structuredClone(camera.data);
    },
    async set(module, payload) {
      state[host].calls.push(['set', module, payload]);
    },
    async do(module, payload) {
      state[host].calls.push(['do', module, payload]);
    },
  });
  return { state, createClient };
}

/** ONVIF listeners that record their options; call `onDetection` by hand. */
export function createFakeListeners() {
  const listeners = [];
  const createEventListener = (options) => {
    const listener = {
      options,
      started: false,
      stopped: false,
      start() {
        this.started = true;
      },
      async stop() {
        this.stopped = true;
      },
    };
    listeners.push(listener);
    return listener;
  };
  return { listeners, createEventListener };
}

/** Every dependency of the fleet, faked. */
export function fakeDeps(cameras) {
  const fakeCameras = createFakeCameras(cameras);
  const fakeListeners = createFakeListeners();
  const captures = [];
  return {
    cameras: fakeCameras.state,
    listeners: fakeListeners.listeners,
    captures,
    deps: {
      createClient: fakeCameras.createClient,
      createEventListener: fakeListeners.createEventListener,
      capture: async (camera) => {
        captures.push(camera);
        return IMAGE;
      },
    },
  };
}

export const flush = () => new Promise((resolve) => setImmediate(resolve));
