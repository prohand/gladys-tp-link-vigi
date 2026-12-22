// -----------------------------------------------------------------------------
// Real-time detections of a VIGI camera, through an ONVIF pull-point
// subscription (the path the Home Assistant "VIGICam" integration uses).
//
//   CreatePullPointSubscription on http://<ip>:<80|2020>/onvif/service
//   -> a subscription address (often on port 1024);
//   PullMessages on that address, in a loop (the camera holds each request
//   open until an event arrives or the timeout expires);
//   Renew before the termination time, Unsubscribe on stop: the cameras only
//   accept a handful of subscriptions, an abandoned one is kept for an hour.
//
// Authentication: WS-Security UsernameToken, PasswordDigest =
// base64(SHA1(nonce + created + password)).
// -----------------------------------------------------------------------------

import http from 'node:http';
import crypto from 'node:crypto';

// Most firmware answers ONVIF on port 80, older firmware on 2020.
export const ONVIF_PORTS = [80, 2020];

const PULL_TIMEOUT_S = 8;
const SUBSCRIPTION_DURATION = 'PT1H';
const RENEW_MARGIN_MS = 5 * 60 * 1000;
const RESUBSCRIBE_DELAY_MS = 15_000;
// Consecutive unanswered pulls before the subscription is rebuilt.
const TIMEOUT_TOLERANCE = 3;

const ACTIONS = {
  create: 'http://www.onvif.org/ver10/events/wsdl/EventPortType/CreatePullPointSubscription',
  pull: 'http://www.onvif.org/ver10/events/wsdl/PullPointSubscription/PullMessages',
  renew: 'http://docs.oasis-open.org/wsn/bw-2/SubscriptionManager/RenewRequest',
  unsubscribe: 'http://docs.oasis-open.org/wsn/bw-2/SubscriptionManager/UnsubscribeRequest',
};

// Detection types, the values of the `detection_type` filter of the
// `detection` scene trigger. Keys are forever: scenes store them.
export const DETECTION_TYPES = [
  'motion',
  'person',
  'vehicle',
  'line_crossing',
  'intrusion',
  'tamper',
  'loitering',
  'audio_anomaly',
  'smart_event',
];

// Substrings of the ONVIF topics -> detection type, first match wins.
// Topics seen on VIGI cameras (GetEventProperties):
//   tns1:RuleEngine/CellMotionDetector/Motion, .../PeopleDetector/People,
//   .../LineCrossDetector/LineCross, .../IntrusionDetector/Intrusion,
//   .../TamperDetector/Tamper, .../TPSmartEventDetector/TPSmartEvent.
const TOPIC_TYPES = [
  ['tpsmartevent', 'smart_event'],
  ['cellmotion', 'motion'],
  ['linecross', 'line_crossing'],
  ['intrusion', 'intrusion'],
  ['people', 'person'],
  ['human', 'person'],
  ['vehicle', 'vehicle'],
  ['tamper', 'tamper'],
  ['motion', 'motion'],
];

// A TPSmartEvent names its kind in its one Is* field.
const SMART_EVENT_KINDS = {
  IsVehicle: 'vehicle',
  IsLoiteringPeople: 'loitering',
  IsAudioAbnormal: 'audio_anomaly',
};

export function detectionTypeOfTopic(topic) {
  const lower = topic.toLowerCase();
  return TOPIC_TYPES.find(([keyword]) => lower.includes(keyword))?.[1];
}

function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function xmlUnescape(value) {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** WS-Security PasswordDigest = base64(SHA1(nonce + created + password)). */
export function passwordDigest(nonce, created, password) {
  return crypto
    .createHash('sha1')
    .update(Buffer.concat([nonce, Buffer.from(created), Buffer.from(password)]))
    .digest('base64');
}

export function buildEnvelope({
  url,
  action,
  body,
  username,
  password,
  now = new Date(),
  nonce = crypto.randomBytes(16),
}) {
  const created = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"' +
    ' xmlns:wsa5="http://www.w3.org/2005/08/addressing"' +
    ' xmlns:tev="http://www.onvif.org/ver10/events/wsdl"' +
    ' xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2"' +
    ' xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"' +
    ' xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">' +
    '<s:Header>' +
    '<wsse:Security s:mustUnderstand="1"><wsse:UsernameToken>' +
    `<wsse:Username>${xmlEscape(username)}</wsse:Username>` +
    '<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">' +
    `${passwordDigest(nonce, created, password)}</wsse:Password>` +
    '<wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">' +
    `${nonce.toString('base64')}</wsse:Nonce>` +
    `<wsu:Created>${created}</wsu:Created>` +
    '</wsse:UsernameToken></wsse:Security>' +
    `<wsa5:Action s:mustUnderstand="1">${action}</wsa5:Action>` +
    `<wsa5:To s:mustUnderstand="1">${xmlEscape(url)}</wsa5:To>` +
    '</s:Header>' +
    `<s:Body>${body}</s:Body>` +
    '</s:Envelope>'
  );
}

const NOTIFICATION = /<(?:\w+:)?NotificationMessage\b[\s\S]*?<\/(?:\w+:)?NotificationMessage>/g;
const TOPIC = /<(?:\w+:)?Topic\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Topic>/;
const OPERATION = /PropertyOperation\s*=\s*["'](\w+)/;
const SECTION = /<(?:\w+:)?(Source|Data)\b[^>]*>([\s\S]*?)<\/(?:\w+:)?\1>/g;
const SIMPLE_ITEM = /<(?:\w+:)?SimpleItem\b([^>]*)>/g;
const ATTRIBUTE = /\b(Name|Value)\s*=\s*(["'])([\s\S]*?)\2/g;

function simpleItems(block = '') {
  const items = {};
  for (const [, attributes] of block.matchAll(SIMPLE_ITEM)) {
    // Some firmware sends Value before Name: no order is assumed.
    const found = {};
    for (const [, name, , value] of attributes.matchAll(ATTRIBUTE)) {
      found[name] = xmlUnescape(value);
    }
    if (found.Name !== undefined) {
      items[found.Name] = found.Value ?? '';
    }
  }
  return items;
}

/** Topic, operation, Source and Data items of each NotificationMessage. */
export function parseNotifications(xml) {
  const events = [];
  for (const [message] of xml.matchAll(NOTIFICATION)) {
    const topic = message.match(TOPIC);
    if (!topic) {
      continue;
    }
    const sections = {};
    for (const [, name, content] of message.matchAll(SECTION)) {
      sections[name] = content;
    }
    events.push({
      topic: topic[1].replace(/\s+/g, ''),
      operation: message.match(OPERATION)?.[1] ?? null,
      source: simpleItems(sections.Source),
      data: simpleItems(sections.Data),
    });
  }
  return events;
}

/**
 * Turn a parsed notification into a detection `{ key, type, active, initial }`,
 * or `undefined` when it is not one. `key` tells apart two rules (zones) of
 * the same topic, so the end of one does not end the other.
 */
export function toDetection(event) {
  let type = detectionTypeOfTopic(event.topic);
  if (!type || event.operation === 'Deleted') {
    return undefined;
  }
  const entry = Object.entries(event.data).find(
    ([name]) => name.startsWith('Is') || name === 'State' || name === 'Value',
  );
  if (!entry && Object.keys(event.data).length > 0) {
    return undefined;
  }
  const [field, flag] = entry ?? [null, null];
  if (type === 'smart_event' && SMART_EVENT_KINDS[field]) {
    type = SMART_EVENT_KINDS[field];
  }
  const source = Object.entries(event.source)
    .map(([name, value]) => `${name}=${value}`)
    .sort()
    .join('&');
  return {
    key: `${event.topic}|${field}|${source}`,
    type,
    active: flag === null || ['true', '1', 'yes'].includes(String(flag).toLowerCase()),
    // "Initialized" reports the state at subscription time, not a new event.
    initial: event.operation === 'Initialized',
  };
}

function parseTerminationTime(xml) {
  const match = xml.match(/<(?:\w+:)?TerminationTime>([^<]+)<\/(?:\w+:)?TerminationTime>/);
  const time = match ? Date.parse(match[1]) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

function isFault(xml) {
  return /<(?:\w+:)?Fault\b/.test(xml);
}

/** POST a SOAP envelope over plain HTTP; resolve the reply body (any status). */
export function httpPostText(url, body, { timeoutMs = 10_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(body);
    const request = http.request(
      url,
      {
        method: 'POST',
        agent: false,
        signal,
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/soap+xml; charset=utf-8',
          'Content-Length': payload.length,
        },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        response.on('error', reject);
      },
    );
    request.on('timeout', () => {
      const error = new Error('ONVIF request timed out');
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });
    request.on('error', reject);
    request.end(payload);
  });
}

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

export class OnvifEventListener {
  /**
   * @param {object} options
   * @param {string} options.host camera IP address or host name
   * @param {string} options.username camera account
   * @param {string} options.password camera account password
   * @param {(detection: {type: string, active: boolean, initial: boolean}) => void} options.onDetection
   * @param {(url: string, body: string, opts: object) => Promise<string>} [options.post] transport
   * @param {object} [options.logger]
   */
  constructor({ host, username, password, onDetection, post = httpPostText, logger, ports }) {
    this.host = host;
    this.username = username;
    this.password = password;
    this.onDetection = onDetection;
    this.post = post;
    this.logger = logger;
    this.ports = ports ?? ONVIF_PORTS;
    this.address = null;
    this.expiresAt = undefined;
    this.controller = null;
    this.loop = null;
  }

  soap(url, action, body, timeoutMs = 10_000) {
    const envelope = buildEnvelope({
      url,
      action,
      body,
      username: this.username,
      password: this.password,
    });
    return this.post(url, envelope, { timeoutMs, signal: this.controller?.signal });
  }

  /** The service URL: port 80 when it answers at all, 2020 otherwise. */
  async serviceUrl() {
    const probe =
      '<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">' +
      '<s:Body><GetSystemDateAndTime xmlns="http://www.onvif.org/ver10/device/wsdl"/></s:Body></s:Envelope>';
    for (const port of this.ports) {
      const url = `http://${this.host}:${port}/onvif/service`;
      try {
        await this.post(url, probe, { timeoutMs: 3000, signal: this.controller?.signal });
        return url;
      } catch {
        // try the next port
      }
    }
    return `http://${this.host}:${this.ports[0]}/onvif/service`;
  }

  async subscribe() {
    const url = await this.serviceUrl();
    const reply = await this.soap(
      url,
      ACTIONS.create,
      '<tev:CreatePullPointSubscription>' +
        `<tev:InitialTerminationTime>${SUBSCRIPTION_DURATION}</tev:InitialTerminationTime>` +
        '</tev:CreatePullPointSubscription>',
    );
    const address = reply.match(/<(?:\w+:)?Address>([^<]+)<\/(?:\w+:)?Address>/);
    if (!address) {
      throw new Error(
        isFault(reply) ? 'subscription refused (check the credentials)' : 'no subscription address',
      );
    }
    this.address = xmlUnescape(address[1].trim());
    this.expiresAt = parseTerminationTime(reply);
  }

  async renew() {
    const reply = await this.soap(
      this.address,
      ACTIONS.renew,
      `<wsnt:Renew><wsnt:TerminationTime>${SUBSCRIPTION_DURATION}</wsnt:TerminationTime></wsnt:Renew>`,
    );
    if (isFault(reply)) {
      throw new Error('renew refused');
    }
    this.expiresAt = parseTerminationTime(reply) ?? Date.now() + 60 * 60 * 1000;
  }

  async pull() {
    const reply = await this.soap(
      this.address,
      ACTIONS.pull,
      `<tev:PullMessages><tev:Timeout>PT${PULL_TIMEOUT_S}S</tev:Timeout>` +
        '<tev:MessageLimit>100</tev:MessageLimit></tev:PullMessages>',
      (PULL_TIMEOUT_S + 5) * 1000,
    );
    if (isFault(reply)) {
      throw new Error('pull refused');
    }
    return parseNotifications(reply);
  }

  /** Release the subscription on the camera, best effort. */
  async unsubscribe() {
    const address = this.address;
    this.address = null;
    this.expiresAt = undefined;
    if (!address) {
      return;
    }
    try {
      const envelope = buildEnvelope({
        url: address,
        action: ACTIONS.unsubscribe,
        body: '<wsnt:Unsubscribe/>',
        username: this.username,
        password: this.password,
      });
      // Not bound to the abort signal: it runs precisely while stopping.
      await this.post(address, envelope, { timeoutMs: 5000 });
    } catch {
      // The camera drops it on its own at the termination time.
    }
  }

  start() {
    if (this.loop) {
      return;
    }
    this.controller = new AbortController();
    this.loop = this.run(this.controller.signal);
  }

  async stop() {
    if (!this.loop) {
      return;
    }
    this.controller.abort();
    await this.loop;
    this.loop = null;
    await this.unsubscribe();
  }

  async run(signal) {
    let timeouts = 0;
    while (!signal.aborted) {
      try {
        if (!this.address) {
          await this.subscribe();
          timeouts = 0;
          this.logger?.info(`ONVIF events subscribed for ${this.host}`);
        }
        if (this.expiresAt !== undefined && this.expiresAt - Date.now() < RENEW_MARGIN_MS) {
          await this.renew();
        }
        let events;
        try {
          events = await this.pull();
          timeouts = 0;
        } catch (err) {
          if (signal.aborted) {
            return;
          }
          // A slow or hung-up pull does not mean the subscription is gone.
          if (err.code === 'ETIMEDOUT' || err.code === 'ECONNRESET') {
            timeouts += 1;
            if (timeouts < TIMEOUT_TOLERANCE) {
              continue;
            }
          }
          throw err;
        }
        for (const event of events) {
          const detection = toDetection(event);
          if (detection) {
            this.onDetection(detection);
          }
        }
      } catch (err) {
        if (signal.aborted) {
          return;
        }
        this.logger?.warn(
          `ONVIF events of ${this.host} interrupted (${err.message}), retrying in ${RESUBSCRIBE_DELAY_MS / 1000} s`,
        );
        await this.unsubscribe();
        await sleep(RESUBSCRIBE_DELAY_MS, signal);
      }
    }
  }
}
