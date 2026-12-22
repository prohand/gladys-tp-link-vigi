import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
  DEVICE_TRANSPORTS,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { VigiFleet, createPoller, SCENE_TRIGGERS } from '../src/devices/index.js';
import {
  FEATURE,
  buildCameraDevice,
  cameraName,
  canonicalMac,
  commandFor,
  platformIdOf,
} from '../src/devices/camera.js';
import { normalizeConfig } from '../src/config.js';
import {
  FRONT_HOST,
  GARDEN_HOST,
  IMAGE,
  fakeDeps,
  fixedCameraData,
  ptzCameraData,
} from './helpers.js';

const config = normalizeConfig({
  hosts: `${FRONT_HOST}, ${GARDEN_HOST}`,
  password: 'secret',
});

/** A fleet over two cameras: a PTZ C540V and a fixed C340I. */
async function discoveredFleet(gladys = createFakeGladys()) {
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData(), [GARDEN_HOST]: fixedCameraData() });
  const fleet = new VigiFleet(gladys, fake.deps);
  fleet.configure(config);
  await fleet.discover();
  return { gladys, fleet, fake, front: fleet.entries()[0], garden: fleet.entries()[1] };
}

const featureKeys = (device) => device.features.map((f) => f.external_id.split(':').pop());

test('a camera is identified by its MAC address, whatever its format', () => {
  assert.equal(canonicalMac('AA-BB-CC-DD-EE-01'), 'aabbccddee01');
  assert.equal(canonicalMac('aa:bb:cc:dd:ee:01'), 'aabbccddee01');
  assert.equal(canonicalMac('AA%3ABB%3ACC%3ADD%3AEE%3A01'), 'aabbccddee01');
  assert.equal(canonicalMac('192.168.100.110'), undefined, 'an address is not a MAC');
  assert.equal(platformIdOf({}, '192.168.1.20'), '192.168.1.20', 'the address as a fallback');
});

test('the camera name is its alias, its model and address otherwise', () => {
  assert.equal(cameraName({ device_alias: 'Front%20door' }, FRONT_HOST), 'Front door');
  assert.equal(
    cameraName({ device_model: 'VIGI C340I 1.0' }, GARDEN_HOST),
    `VIGI C340I (${GARDEN_HOST})`,
  );
  assert.equal(cameraName({}, GARDEN_HOST), `VIGI ${GARDEN_HOST}`);
});

test('a PTZ camera publishes every feature, a fixed one only what it supports', async () => {
  const { fleet } = await discoveredFleet();
  const [ptz, fixed] = fleet.buildDiscoveredDevices();
  assert.equal(ptz.name, 'Front door');
  assert.equal(ptz.external_id, 'ext:test-integration:vigi-camera:aabbccddee01');
  assert.deepEqual(featureKeys(ptz), [
    FEATURE.IMAGE,
    FEATURE.MOTION,
    FEATURE.MOTION_DETECTION,
    FEATURE.ALARM,
    FEATURE.LED,
    FEATURE.PRIVACY,
    FEATURE.SIREN,
    FEATURE.PRESET,
  ]);
  assert.deepEqual(featureKeys(fixed), [
    FEATURE.IMAGE,
    FEATURE.MOTION,
    FEATURE.MOTION_DETECTION,
    FEATURE.LED,
  ]);
});

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks it like the host API: external_id prefix, known
  // category/type, poll_frequency, and the NOT NULL columns of every feature.
  const { gladys, fleet } = await discoveredFleet();
  await gladys.publishDiscoveredDevices(fleet.buildDiscoveredDevices());
  assert.equal(gladys.fake.discoveredDevices.length, 2);
});

test('every feature carries the columns Gladys needs to create it', async () => {
  const { fleet } = await discoveredFleet();
  for (const device of fleet.buildDiscoveredDevices()) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min`);
      assert.ok(Number.isFinite(feature.max), `${where}: max`);
      assert.ok(feature.min <= feature.max, `${where}: min <= max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('the camera features use the SDK categories and types', async () => {
  const { fleet } = await discoveredFleet();
  const [ptz] = fleet.buildDiscoveredDevices();
  const byKey = Object.fromEntries(ptz.features.map((f) => [f.external_id.split(':').pop(), f]));
  assert.equal(byKey.image.category, DEVICE_FEATURE_CATEGORIES.CAMERA);
  assert.equal(byKey.image.type, DEVICE_FEATURE_TYPES.CAMERA.IMAGE);
  assert.equal(byKey.motion.category, DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR);
  assert.equal(byKey.motion.read_only, true);
  assert.equal(byKey.siren.category, DEVICE_FEATURE_CATEGORIES.SIREN);
  assert.equal(byKey.preset.type, DEVICE_FEATURE_TYPES.CAMERA.PRESET);
  assert.deepEqual(byKey.preset.supported_options, [
    { value: 1, label: 'Gate', sort_order: 0 },
    { value: 2, label: 'Drive way', sort_order: 1 },
  ]);
  assert.equal(ptz.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(ptz.should_poll, true);
});

test('a camera reached at two addresses is published once', async () => {
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData(), [GARDEN_HOST]: ptzCameraData() });
  const fleet = new VigiFleet(createFakeGladys(), fake.deps);
  fleet.configure(config);
  await fleet.discover();
  assert.equal(fleet.buildDiscoveredDevices().length, 1);
});

test('the commands translate to the camera API requests', () => {
  assert.deepEqual(commandFor(FEATURE.LED, 0), ['set', 'led', { config: { enabled: 'off' } }]);
  assert.deepEqual(commandFor(FEATURE.PRIVACY, 1), [
    'set',
    'lens_mask',
    { lens_mask_info: { enabled: 'on' } },
  ]);
  assert.deepEqual(commandFor(FEATURE.PRESET, 2), [
    'do',
    'preset',
    { goto_preset: { channel: 0, id: '2' } },
  ]);
  assert.equal(commandFor(FEATURE.MOTION, 1), undefined, 'a sensor is read-only');
});

test('a poll publishes the switch states of the camera, then only what changed', async () => {
  const { gladys, fleet, fake, front } = await discoveredFleet();
  const device = fleet.deviceExternalId(front);
  await fleet.poll(device);
  assert.equal(gladys.fake.lastState(`${device}:motion_detection`), 1);
  assert.equal(gladys.fake.lastState(`${device}:alarm`), 0);
  assert.equal(gladys.fake.lastState(`${device}:led`), 1);
  assert.equal(gladys.fake.lastState(`${device}:privacy`), 0);
  const published = gladys.fake.states.length;

  fake.cameras[FRONT_HOST].data.led.enabled = 'off';
  await fleet.poll(device);
  assert.equal(gladys.fake.states.length, published + 1, 'only the LED changed');
  assert.equal(gladys.fake.lastState(`${device}:led`), 0);
});

test('a camera that stops answering fires camera_offline once, then camera_online', async () => {
  const { gladys, fleet, fake, front } = await discoveredFleet();
  const device = fleet.deviceExternalId(front);
  fake.cameras[FRONT_HOST].fail = true;
  await assert.rejects(fleet.poll(device), /unreachable/);
  await assert.rejects(fleet.poll(device), /unreachable/);
  fake.cameras[FRONT_HOST].fail = false;
  await fleet.poll(device);

  assert.deepEqual(
    gladys.fake.sceneEvents.map((event) => event.key),
    [SCENE_TRIGGERS.CAMERA_OFFLINE, SCENE_TRIGGERS.CAMERA_ONLINE],
  );
  assert.deepEqual(gladys.fake.sceneEvents[0].data, { device, camera_name: 'Front door' });
  assert.deepEqual(
    gladys.fake.transports.filter((t) => t.device_external_id === device).map((t) => t.transport),
    [DEVICE_TRANSPORTS.UNREACHABLE, DEVICE_TRANSPORTS.LOCAL],
  );
});

test('a switch command reaches the camera and is reflected in Gladys', async () => {
  const { gladys, fleet, fake, front } = await discoveredFleet();
  const device = { external_id: fleet.deviceExternalId(front) };
  const feature = { external_id: `${device.external_id}:${FEATURE.PRIVACY}` };
  await fleet.setValue(device, feature, 1);
  assert.deepEqual(fake.cameras[FRONT_HOST].calls, [
    ['set', 'lens_mask', { lens_mask_info: { enabled: 'on' } }],
  ]);
  assert.equal(gladys.fake.lastState(feature.external_id), 1);
});

test('the siren starts, then resets itself in Gladys after the camera stopped it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { gladys, fleet, fake, front } = await discoveredFleet();
  const device = fleet.deviceExternalId(front);
  await fleet.startSiren(device);
  assert.deepEqual(fake.cameras[FRONT_HOST].calls, [
    ['do', 'msg_alarm', { manual_msg_alarm: { action: 'start' } }],
  ]);
  assert.equal(gladys.fake.lastState(`${device}:siren`), 1);
  t.mock.timers.tick(10_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(gladys.fake.lastState(`${device}:siren`), 0);
  await fleet.stop();
});

test('an ONVIF detection sets the motion state and fires one detection event', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { gladys, fleet, front } = await discoveredFleet();
  const device = fleet.deviceExternalId(front);
  const person = { key: 'people|IsPeople|', type: 'person', active: true, initial: false };

  await fleet.handleDetection(front, person);
  await fleet.handleDetection(front, { ...person, key: 'people|IsPeople|zone2' });
  assert.equal(gladys.fake.lastState(`${device}:motion`), 1);
  assert.equal(
    gladys.fake.sceneEvents.length,
    1,
    'a second zone of the same type is not a new event',
  );
  assert.deepEqual(gladys.fake.sceneEvents[0], {
    key: SCENE_TRIGGERS.DETECTION,
    data: { device, detection_type: 'person', camera_name: 'Front door' },
  });

  await fleet.handleDetection(front, { ...person, active: false });
  assert.equal(gladys.fake.lastState(`${device}:motion`), 1, 'zone 2 is still active');
  // Zone 2 never sends its end: cleared after 30 s.
  t.mock.timers.tick(30_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(gladys.fake.lastState(`${device}:motion`), 0);
  assert.equal(gladys.fake.sceneEvents.length, 1, 'no event on the end of a detection');
  await fleet.stop();
});

test('the state reported at subscription time is not a new detection', async () => {
  const { gladys, fleet, front } = await discoveredFleet();
  await fleet.handleDetection(front, { key: 'm', type: 'motion', active: true, initial: true });
  assert.equal(gladys.fake.sceneEvents.length, 0);
  await fleet.stop();
});

test('a snapshot is captured from the camera and published on its device', async () => {
  const { gladys, fleet, fake, front } = await discoveredFleet();
  const device = fleet.deviceExternalId(front);
  assert.equal(await fleet.takeSnapshot(device), IMAGE);
  assert.deepEqual(fake.captures[0], { host: FRONT_HOST, username: 'admin', password: 'secret' });
  assert.deepEqual(gladys.fake.cameraImages, [{ device_external_id: device, image: IMAGE }]);
});

test('start subscribes to the ONVIF events of every camera, stop releases them', async () => {
  const { fleet, fake } = await discoveredFleet();
  fleet.start();
  assert.deepEqual(
    fake.listeners.map((listener) => [listener.options.host, listener.started]),
    [
      [FRONT_HOST, true],
      [GARDEN_HOST, true],
    ],
  );
  await fleet.stop();
  assert.ok(fake.listeners.every((listener) => listener.stopped));
});

test('a camera unreachable at startup is published once it answers', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const gladys = createFakeGladys();
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData(), [GARDEN_HOST]: fixedCameraData() });
  fake.cameras[GARDEN_HOST].fail = true;
  const fleet = new VigiFleet(gladys, fake.deps);
  fleet.configure(normalizeConfig({ ...config, onvif_events: false, snapshot_interval: 0 }));
  await fleet.discover();
  assert.equal(fleet.buildDiscoveredDevices().length, 1);

  fake.cameras[GARDEN_HOST].fail = false;
  fleet.start();
  t.mock.timers.tick(5 * 60_000);
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(gladys.fake.discoveredDevices.length, 2);
  await fleet.stop();
});

test('the poller reads a camera at the refresh interval of the config', async (t) => {
  const { fleet, front } = await discoveredFleet();
  let now = 0;
  fleet.now = () => now;
  const pollDevice = createPoller(fleet);
  const device = { external_id: fleet.deviceExternalId(front) };
  const everyFiveMinutes = normalizeConfig({ poll_frequency: 300 });
  assert.equal(await pollDevice(device, everyFiveMinutes), true, 'the first poll reads');
  now += 4 * 60_000;
  assert.equal(await pollDevice(device, everyFiveMinutes), false, 'skipped at 4 min');
  now += 60_000 - 50;
  assert.equal(await pollDevice(device, everyFiveMinutes), true, 'read again at 5 min');
  assert.equal(await pollDevice({ external_id: 'unknown' }, everyFiveMinutes), false);
  t.diagnostic('the poller skips unknown devices');
});

test('buildCameraDevice only depends on the camera identity and answers', () => {
  const gladys = createFakeGladys();
  const device = buildCameraDevice(gladys, {
    platformId: 'aabbccddee02',
    name: 'Garden',
    data: fixedCameraData(),
  });
  assert.equal(device.external_id, 'ext:test-integration:vigi-camera:aabbccddee02');
});
