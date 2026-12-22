// End to end: the handlers of src/app.js against the SDK's fake Gladys, the
// cameras faked (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../src/app.js';
import {
  FRONT_HOST,
  GARDEN_HOST,
  IMAGE,
  fakeDeps,
  fixedCameraData,
  ptzCameraData,
} from './helpers.js';

const CONFIG = {
  hosts: `${FRONT_HOST}, ${GARDEN_HOST}`,
  password: 'secret',
  snapshot_interval: 0,
};

async function connectedApp(config = CONFIG) {
  const gladys = createFakeGladys({ config });
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData(), [GARDEN_HOST]: fixedCameraData() });
  const app = createApp(gladys, fake.deps);
  await gladys.connect();
  return { gladys, fake, app };
}

test('on connection the cameras are read, published and the status set', async () => {
  const { gladys, fake, app } = await connectedApp();
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Front door', `VIGI C340I (${GARDEN_HOST})`],
  );
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(gladys.fake.transports.length, 2);
  assert.equal(fake.listeners.length, 2, 'ONVIF events subscribed');
  await app.stop();
});

test('without an address or a password the status says what is missing', async () => {
  const empty = await connectedApp({});
  assert.equal(empty.gladys.fake.connectionStatus.connected, false);
  assert.match(empty.gladys.fake.connectionStatus.message.en, /addresses/);
  assert.ok(empty.gladys.fake.connectionStatus.message.de, 'the message is translated');

  const noPassword = await connectedApp({ hosts: FRONT_HOST });
  assert.match(noPassword.gladys.fake.connectionStatus.message.en, /password/);
  assert.equal(noPassword.fake.listeners.length, 0, 'nothing tried without a password');
});

test('when no camera answers the status is disconnected', async () => {
  const gladys = createFakeGladys({ config: CONFIG });
  const fake = fakeDeps({});
  createApp(gladys, fake.deps);
  await gladys.connect();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.fr, /Aucune caméra/);
});

test('Gladys polls, commands and asks for an image through the handlers', async () => {
  const { gladys, fake, app } = await connectedApp();
  const [front] = gladys.fake.discoveredDevices;
  const led = front.features.find((feature) => feature.external_id.endsWith(':led'));

  assert.deepEqual(await gladys.fake.poll(front), { success: true });
  assert.equal(gladys.fake.lastState(led.external_id), 1);

  assert.equal((await gladys.fake.setValue(front, led, 0)).success, true);
  assert.deepEqual(fake.cameras[FRONT_HOST].calls.at(-1), [
    'set',
    'led',
    { config: { enabled: 'off' } },
  ]);

  const image = await gladys.fake.getImage(front);
  assert.deepEqual(image, { success: true, data: { image: IMAGE } });
  await app.stop();
});

test('a command on an unknown device fails with a readable message', async () => {
  const { gladys, app } = await connectedApp();
  const ack = await gladys.fake.setValue(
    { external_id: 'ext:test-integration:vigi-camera:000000000000' },
    { external_id: 'ext:test-integration:vigi-camera:000000000000:led' },
    1,
  );
  assert.equal(ack.success, false);
  assert.match(ack.error, /Unknown VIGI camera/);
  await app.stop();
});

test('the test_connection action lists the reachable and unreachable cameras', async () => {
  const { gladys, fake, app } = await connectedApp();
  fake.cameras[GARDEN_HOST].fail = true;
  const ack = await gladys.fake.action('test_connection');
  assert.equal(ack.success, true);
  const { message } = ack.data;
  assert.match(message.en, /Reachable: Front door \(VIGI C540V, 192\.168\.1\.20\)/);
  assert.match(message.fr, /Injoignables: 192\.168\.1\.21 \(Request timed out\)/);
  assert.ok(message.de && message.es);
  await app.stop();
});

test('a config update re-reads the cameras with the new settings', async () => {
  const { gladys, fake, app } = await connectedApp();
  await gladys.fake.configUpdated({ ...CONFIG, hosts: FRONT_HOST, onvif_events: false });
  assert.equal(app.config.hostList.length, 1);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
  assert.ok(
    fake.listeners.every((listener) => listener.stopped),
    'the previous subscriptions are released',
  );
  await app.stop();
});

test('a scan request publishes the cameras again', async () => {
  const { gladys, app } = await connectedApp();
  await gladys.fake.scanRequest();
  assert.equal(gladys.fake.discoveredDevices.length, 2);
  await app.stop();
});
