import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../src/app.js';
import { DETECTION_TYPES } from '../src/vigi/onvif.js';
import { FRONT_HOST, IMAGE, fakeDeps, ptzCameraData } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);

async function connectedApp() {
  const gladys = createFakeGladys({
    config: { hosts: FRONT_HOST, password: 'secret', snapshot_interval: 0 },
  });
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData() });
  const app = createApp(gladys, fake.deps);
  await gladys.connect();
  const device = gladys.fake.discoveredDevices[0].external_id;
  return { gladys, fake, app, device };
}

test('take_snapshot publishes a fresh image on the camera and outputs captured', async () => {
  const { gladys, app, device } = await connectedApp();
  const ack = await gladys.fake.sceneAction('take_snapshot', { device });
  assert.deepEqual(ack, { success: true, data: { outputs: { captured: true } } });
  assert.deepEqual(gladys.fake.cameraImages, [{ device_external_id: device, image: IMAGE }]);
  await app.stop();
});

test('take_snapshot outputs captured: false when the camera sends no image', async () => {
  const gladys = createFakeGladys({ config: { hosts: FRONT_HOST, password: 'secret' } });
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData() });
  fake.deps.capture = async () => {
    throw new Error('no image from the RTSP stream');
  };
  const app = createApp(gladys, fake.deps);
  await gladys.connect();
  const device = gladys.fake.discoveredDevices[0].external_id;
  const ack = await gladys.fake.sceneAction('take_snapshot', { device });
  assert.deepEqual(ack.data.outputs, { captured: false });
  await app.stop();
});

test('start_siren and stop_siren drive the manual alarm of the camera', async () => {
  const { gladys, fake, app, device } = await connectedApp();
  assert.equal((await gladys.fake.sceneAction('start_siren', { device })).success, true);
  assert.equal((await gladys.fake.sceneAction('stop_siren', { device })).success, true);
  assert.deepEqual(fake.cameras[FRONT_HOST].calls, [
    ['do', 'msg_alarm', { manual_msg_alarm: { action: 'start' } }],
    ['do', 'msg_alarm', { manual_msg_alarm: { action: 'stop' } }],
  ]);
  assert.equal(gladys.fake.lastState(`${device}:siren`), 0);
  await app.stop();
});

test('goto_preset moves the camera to the saved position', async () => {
  const { gladys, fake, app, device } = await connectedApp();
  await gladys.fake.sceneAction('goto_preset', { device, preset: 2 });
  assert.deepEqual(fake.cameras[FRONT_HOST].calls, [
    ['do', 'preset', { goto_preset: { channel: 0, id: '2' } }],
  ]);
  await app.stop();
});

test('a scene action on an unknown camera fails that action only', async () => {
  const { gladys, app } = await connectedApp();
  const ack = await gladys.fake.sceneAction('start_siren', { device: 'ext:test-integration:nope' });
  assert.equal(ack.success, false);
  await app.stop();
});

test('a detection fires the detection trigger with its declared filters and variables', async () => {
  const { gladys, fake, app, device } = await connectedApp();
  await fake.listeners[0].options.onDetection({
    key: 'k',
    type: 'vehicle',
    active: true,
    initial: false,
  });
  await new Promise((resolve) => setImmediate(resolve));
  const [event] = gladys.fake.sceneEvents;
  assert.equal(event.key, 'detection');
  const declaration = declarationOf('scene_triggers', 'detection');
  const declaredKeys = [...declaration.fields, ...declaration.variables].map((entry) => entry.key);
  for (const key of Object.keys(event.data)) {
    assert.ok(declaredKeys.includes(key), `"${key}" is declared, or the core drops it`);
  }
  assert.equal(event.data.device, device);
  assert.equal(event.data.detection_type, 'vehicle');
  await app.stop();
});

test('the detection_type filter offers every type the integration fires', () => {
  const filter = declarationOf('scene_triggers', 'detection').fields.find(
    (field) => field.key === 'detection_type',
  );
  assert.deepEqual(
    filter.options.map((option) => option.value),
    DETECTION_TYPES,
  );
});

test('every scene action output is a declared one', async () => {
  const { gladys, app, device } = await connectedApp();
  const ack = await gladys.fake.sceneAction('take_snapshot', { device });
  const declared = declarationOf('scene_actions', 'take_snapshot').outputs.map((o) => o.key);
  assert.deepEqual(Object.keys(ack.data.outputs), declared);
  await app.stop();
});
