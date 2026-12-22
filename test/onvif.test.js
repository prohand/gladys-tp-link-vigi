import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  OnvifEventListener,
  buildEnvelope,
  detectionTypeOfTopic,
  parseNotifications,
  passwordDigest,
  toDetection,
} from '../src/vigi/onvif.js';

const notification = ({ topic, operation = 'Changed', source = '', data }) => `
  <wsnt:NotificationMessage>
    <wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">${topic}</wsnt:Topic>
    <wsnt:Message>
      <tt:Message UtcTime="2026-12-22T09:00:00Z" PropertyOperation="${operation}">
        <tt:Source>${source}</tt:Source>
        <tt:Data>${data}</tt:Data>
      </tt:Message>
    </wsnt:Message>
  </wsnt:NotificationMessage>`;

const pullResponse = (...messages) =>
  `<?xml version="1.0"?><env:Envelope><env:Body><tev:PullMessagesResponse>
    <tev:CurrentTime>2026-12-22T09:00:00Z</tev:CurrentTime>
    ${messages.join('')}
  </tev:PullMessagesResponse></env:Body></env:Envelope>`;

const PERSON = notification({
  topic: 'tns1:RuleEngine/PeopleDetector/People',
  source:
    '<tt:SimpleItem Name="VideoSourceConfigurationToken" Value="vsconf"/><tt:SimpleItem Value="MyPeopleDetectorRule" Name="Rule"/>',
  data: '<tt:SimpleItem Name="IsPeople" Value="true"/>',
});

test('the WS-Security digest is base64(SHA1(nonce + created + password))', () => {
  const nonce = Buffer.from('0123456789abcdef');
  const expected = crypto
    .createHash('sha1')
    .update('0123456789abcdef2026-12-22T09:00:00Zsecret')
    .digest('base64');
  assert.equal(passwordDigest(nonce, '2026-12-22T09:00:00Z', 'secret'), expected);
});

test('the envelope carries the user, the digest, the action and escapes XML', () => {
  const xml = buildEnvelope({
    url: 'http://cam/onvif/service',
    action: 'urn:action',
    body: '<x/>',
    username: 'ad<min',
    password: 'secret',
    now: new Date('2026-12-22T09:00:00.123Z'),
    nonce: Buffer.from('0123456789abcdef'),
  });
  assert.match(xml, /<wsse:Username>ad&lt;min<\/wsse:Username>/);
  assert.match(xml, /<wsu:Created>2026-12-22T09:00:00Z<\/wsu:Created>/);
  assert.match(xml, /<wsa5:Action s:mustUnderstand="1">urn:action<\/wsa5:Action>/);
  assert.ok(!xml.includes('secret'), 'the password itself never travels');
});

test('parseNotifications reads the topic, the operation and the items in any attribute order', () => {
  const [event] = parseNotifications(pullResponse(PERSON));
  assert.equal(event.topic, 'tns1:RuleEngine/PeopleDetector/People');
  assert.equal(event.operation, 'Changed');
  assert.deepEqual(event.source, {
    VideoSourceConfigurationToken: 'vsconf',
    Rule: 'MyPeopleDetectorRule',
  });
  assert.deepEqual(event.data, { IsPeople: 'true' });
});

test('the VIGI topics map to the detection types', () => {
  const cases = {
    'tns1:RuleEngine/CellMotionDetector/Motion': 'motion',
    'tns1:RuleEngine/PeopleDetector/People': 'person',
    'tns1:RuleEngine/LineCrossDetector/LineCross': 'line_crossing',
    'tns1:RuleEngine/IntrusionDetector/Intrusion': 'intrusion',
    'tns1:RuleEngine/TamperDetector/Tamper': 'tamper',
    'tns1:VideoSource/MotionAlarm': 'motion',
    'tns1:RuleEngine/TPSmartEventDetector/TPSmartEvent': 'smart_event',
    'tns1:Device/Trigger/DigitalInput': undefined,
  };
  for (const [topic, type] of Object.entries(cases)) {
    assert.equal(detectionTypeOfTopic(topic), type, topic);
  }
});

test('toDetection names the smart event kind and reads the end of a detection', () => {
  const [vehicle, end, initial] = parseNotifications(
    pullResponse(
      notification({
        topic: 'tns1:RuleEngine/TPSmartEventDetector/TPSmartEvent',
        data: '<tt:SimpleItem Name="IsVehicle" Value="true"/>',
      }),
      notification({
        topic: 'tns1:RuleEngine/CellMotionDetector/Motion',
        data: '<tt:SimpleItem Name="IsMotion" Value="false"/>',
      }),
      notification({
        topic: 'tns1:RuleEngine/CellMotionDetector/Motion',
        operation: 'Initialized',
        data: '<tt:SimpleItem Name="IsMotion" Value="true"/>',
      }),
    ),
  ).map(toDetection);
  assert.equal(vehicle.type, 'vehicle');
  assert.equal(vehicle.active, true);
  assert.equal(end.active, false);
  assert.equal(initial.initial, true);
});

test('toDetection ignores unknown topics and messages without a state field', () => {
  const [unknown, noState] = parseNotifications(
    pullResponse(
      notification({
        topic: 'tns1:Device/HardwareFailure',
        data: '<tt:SimpleItem Name="Failed" Value="true"/>',
      }),
      notification({
        topic: 'tns1:RuleEngine/CellMotionDetector/Motion',
        data: '<tt:SimpleItem Name="Region" Value="1"/>',
      }),
    ),
  ).map(toDetection);
  assert.equal(unknown, undefined);
  assert.equal(noState, undefined);
});

test('the listener subscribes, pulls the detections, then releases the subscription', async () => {
  const actions = [];
  const detections = [];
  let listener;
  let pulls = 0;
  const post = async (url, body, { signal } = {}) => {
    const action = body.match(/<wsa5:Action[^>]*>([^<]+)</)?.[1] ?? 'probe';
    actions.push({ url, action: action.split('/').pop() });
    if (action === 'probe') {
      return '<GetSystemDateAndTimeResponse/>';
    }
    if (action.endsWith('CreatePullPointSubscription')) {
      return '<tev:CreatePullPointSubscriptionResponse><tev:SubscriptionReference><wsa5:Address>http://cam:1024/event-0</wsa5:Address></tev:SubscriptionReference><wsnt:TerminationTime>2099-01-01T00:00:00Z</wsnt:TerminationTime></tev:CreatePullPointSubscriptionResponse>';
    }
    if (action.endsWith('PullMessages')) {
      pulls += 1;
      if (pulls === 1) {
        return pullResponse(PERSON);
      }
      // The next pull is held open by the camera, until the listener stops.
      setImmediate(() => listener.stop());
      return new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    }
    return '<ok/>';
  };
  listener = new OnvifEventListener({
    host: 'cam',
    username: 'admin',
    password: 'secret',
    post,
    onDetection: (detection) => detections.push(detection),
  });
  listener.start();
  await listener.loop;
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(
    actions.map((entry) => entry.action),
    ['probe', 'CreatePullPointSubscription', 'PullMessages', 'PullMessages', 'UnsubscribeRequest'],
  );
  assert.equal(actions[0].url, 'http://cam:80/onvif/service');
  assert.equal(actions[2].url, 'http://cam:1024/event-0', 'pulls go to the subscription address');
  assert.equal(detections.length, 1);
  assert.equal(detections[0].type, 'person');
});

test('the listener falls back to port 2020 when port 80 does not answer', async () => {
  const urls = [];
  const listener = new OnvifEventListener({
    host: 'cam',
    username: 'admin',
    password: 'secret',
    onDetection: () => {},
    post: async (url) => {
      urls.push(url);
      if (url.includes(':80/')) {
        throw new Error('ECONNRESET');
      }
      return '<GetSystemDateAndTimeResponse/>';
    },
  });
  assert.equal(await listener.serviceUrl(), 'http://cam:2020/onvif/service');
});
