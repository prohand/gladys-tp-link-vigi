import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent, validateWidgetImage } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../src/app.js';
import { CAMERAS_WIDGET, WIDGET_ACTIONS } from '../src/widgets.js';
import {
  FRONT_HOST,
  GARDEN_HOST,
  JPEG_BASE64,
  fakeDeps,
  fixedCameraData,
  ptzCameraData,
} from './helpers.js';

async function connectedApp(
  config = { hosts: `${FRONT_HOST}, ${GARDEN_HOST}`, password: 'secret' },
) {
  const gladys = createFakeGladys({ config: { snapshot_interval: 0, ...config } });
  const fake = fakeDeps({ [FRONT_HOST]: ptzCameraData(), [GARDEN_HOST]: fixedCameraData() });
  const app = createApp(gladys, fake.deps);
  await gladys.connect();
  return { gladys, fake, app };
}

const content = async (gladys, settings = {}, language = 'en') =>
  (await gladys.fake.widgetGet(CAMERAS_WIDGET, { settings, language })).data.content;

test('the widget lists the cameras and offers the shortcuts, rendered as sent', async () => {
  const { gladys, app } = await connectedApp();
  const widget = await content(gladys);
  assert.deepEqual(validateWidgetContent(widget), []);
  const status = widget.components.find((component) => component.type === 'status');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['Front door', 'Online'],
      [`VIGI C340I (${GARDEN_HOST})`, 'Online'],
    ],
  );
  const buttons = widget.components.filter((component) => component.type === 'button');
  assert.deepEqual(
    buttons.map((button) => button.action.key),
    [WIDGET_ACTIONS.SNAPSHOT, WIDGET_ACTIONS.SIREN_START, WIDGET_ACTIONS.SIREN_STOP],
  );
  assert.equal(buttons[1].action.confirm, true, 'the siren asks before sounding');
  await app.stop();
});

test('a camera without siren only offers the image shortcut', async () => {
  const { gladys, app } = await connectedApp();
  const garden = gladys.fake.discoveredDevices[1].external_id;
  const widget = await content(gladys, { camera: garden });
  const buttons = widget.components.filter((component) => component.type === 'button');
  assert.deepEqual(
    buttons.map((button) => button.action.key),
    [WIDGET_ACTIONS.SNAPSHOT],
  );
  await app.stop();
});

test('the last image and detection show up, in the user language', async () => {
  const { gladys, fake, app } = await connectedApp();
  const front = gladys.fake.discoveredDevices[0].external_id;
  await gladys.fake.widgetAction(CAMERAS_WIDGET, WIDGET_ACTIONS.SNAPSHOT, { device: front });
  await fake.listeners[0].options.onDetection({
    key: 'k',
    type: 'person',
    active: true,
    initial: false,
  });
  await new Promise((resolve) => setImmediate(resolve));

  const widget = await content(gladys, {}, 'fr');
  assert.deepEqual(validateWidgetContent(widget), []);
  const image = widget.components.find((component) => component.type === 'image');
  assert.match(image.key, /^snap-aabbccddee01-/);
  const status = widget.components.find((component) => component.type === 'status');
  assert.match(status.items[0].value, /^Personne · /);

  const served = await gladys.fake.widgetGetImage(image.key);
  assert.equal(served.success, true);
  assert.equal(served.data.image, JPEG_BASE64, 'raw base64, without the data prefix');
  assert.deepEqual(validateWidgetImage(served.data.image), []);
  await app.stop();
});

test('an image key no longer served fails cleanly', async () => {
  const { gladys, app } = await connectedApp();
  const ack = await gladys.fake.widgetGetImage('snap-unknown-1');
  assert.equal(ack.success, false);
  await app.stop();
});

test('the widget buttons run on the camera and answer a toast', async () => {
  const { gladys, fake, app } = await connectedApp();
  const front = gladys.fake.discoveredDevices[0].external_id;
  const ack = await gladys.fake.widgetAction(CAMERAS_WIDGET, WIDGET_ACTIONS.SIREN_START, {
    device: front,
  });
  assert.equal(ack.success, true);
  assert.deepEqual(fake.cameras[FRONT_HOST].calls, [
    ['do', 'msg_alarm', { manual_msg_alarm: { action: 'start' } }],
  ]);
  const unknown = await gladys.fake.widgetAction(CAMERAS_WIDGET, 'nope', {});
  assert.equal(unknown.success, false);
  await app.stop();
});

test('an unreachable camera is shown as such, without shortcuts', async () => {
  const { gladys, fake, app } = await connectedApp({ hosts: FRONT_HOST, password: 'secret' });
  fake.cameras[FRONT_HOST].fail = true;
  await gladys.fake.poll(gladys.fake.discoveredDevices[0]);
  const widget = await content(gladys, {}, 'de');
  assert.deepEqual(validateWidgetContent(widget), []);
  const status = widget.components.find((component) => component.type === 'status');
  assert.equal(status.items[0].value, 'Nicht erreichbar');
  assert.equal(widget.components.filter((component) => component.type === 'button').length, 0);
  await app.stop();
});

test('without any camera the widget explains what to do', async () => {
  const { gladys, app } = await connectedApp({});
  const widget = await content(gladys);
  assert.deepEqual(validateWidgetContent(widget), []);
  assert.equal(widget.components[0].type, 'text');
  await app.stop();
});

test('a detection nudges the dashboards', async () => {
  const { gladys, fake, app } = await connectedApp();
  const before = gladys.fake.widgetRefreshes.length;
  await fake.listeners[0].options.onDetection({
    key: 'k',
    type: 'motion',
    active: true,
    initial: false,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(gladys.fake.widgetRefreshes.length > before);
  assert.equal(gladys.fake.widgetRefreshes.at(-1), CAMERAS_WIDGET);
  await app.stop();
});
