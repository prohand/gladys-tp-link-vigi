// -----------------------------------------------------------------------------
// The fleet of VIGI cameras configured by the user.
//
// One entry per address of the `hosts` setting, each with its API client.
// A camera becomes a Gladys device once it answered at least once (its MAC
// is its identity); an unreachable one is retried every few minutes.
//
// The fleet is the only place talking to the cameras: index.js / src/app.js
// route the SDK handlers here, the scene actions (src/scenes.js) and the
// widget (src/widgets.js) call the same methods.
// -----------------------------------------------------------------------------

import {
  createLogger,
  DEVICE_POLL_FREQUENCIES,
  DEVICE_TRANSPORTS,
} from '@gladysassistant/integration-sdk';
import { VigiClient } from '../vigi/client.js';
import { OnvifEventListener } from '../vigi/onvif.js';
import { captureSnapshot } from '../vigi/snapshot.js';
import {
  DEVICE_TYPE,
  FEATURE,
  buildCameraDevice,
  cameraName,
  cleanModel,
  commandFor,
  featureKeyOf,
  platformIdOf,
  sirenCommand,
  statesFromPoll,
  supportedFeatures,
} from './camera.js';

const logger = createLogger({ name: 'cameras' });

// Scene trigger keys, as declared in the manifest `scene_triggers`. Keys are
// forever: scenes store them.
export const SCENE_TRIGGERS = {
  DETECTION: 'detection',
  CAMERA_OFFLINE: 'camera_offline',
  CAMERA_ONLINE: 'camera_online',
};

export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

// A detection whose end never arrives (lost ONVIF message) is cleared after this.
const DETECTION_CLEAR_MS = 30_000;
// The camera stops its manual alarm by itself after about 10 s.
const SIREN_DURATION_MS = 10_000;
// Unreachable cameras are looked for again at this pace.
const REDISCOVERY_INTERVAL_MS = 5 * 60_000;
// Re-send unchanged switch states so they stay recently dated in Gladys.
const STATE_HEARTBEAT_MS = 30 * 60_000;

/** The host name without the port the user may have typed (192.168.1.10:443). */
export function hostnameOf(host) {
  return host.replace(/:\d+$/, '');
}

export class VigiFleet {
  /**
   * @param {object} gladys SDK client
   * @param {object} [deps] injectable for the tests: createClient,
   *   createEventListener, capture, now
   */
  constructor(gladys, deps = {}) {
    this.gladys = gladys;
    this.createClient = deps.createClient ?? ((options) => new VigiClient(options));
    this.createEventListener =
      deps.createEventListener ?? ((options) => new OnvifEventListener(options));
    this.capture = deps.capture ?? captureSnapshot;
    this.now = deps.now ?? Date.now;
    // Called when something a dashboard shows changed (detection, connection).
    this.onChange = () => {};
    this.config = undefined;
    this.cameras = new Map();
    this.timers = new Set();
    this.listeners = [];
  }

  /** (Re)build the camera list from the configuration. Call stop() first. */
  configure(config) {
    this.config = config;
    this.cameras = new Map(
      config.hostList.map((host) => [
        host,
        {
          host,
          client: this.createClient({
            host,
            username: config.username,
            password: config.password,
          }),
          platformId: null,
          name: host,
          model: undefined,
          data: {},
          online: undefined,
          error: null,
          detections: new Map(),
          motion: 0,
          lastDetection: null,
          lastSnapshot: null,
        },
      ]),
    );
  }

  /** Every configured camera, reachable or not. */
  entries() {
    return [...this.cameras.values()];
  }

  /** The cameras known to Gladys (answered at least once), one per identity. */
  knownCameras() {
    const seen = new Set();
    return this.entries().filter((entry) => {
      if (!entry.platformId || seen.has(entry.platformId)) {
        return false;
      }
      seen.add(entry.platformId);
      return true;
    });
  }

  deviceExternalId(entry) {
    return this.gladys.externalIds(DEVICE_TYPE, entry.platformId).device;
  }

  featureExternalId(entry, key) {
    return this.gladys.externalIds(DEVICE_TYPE, entry.platformId).feature(key);
  }

  findByExternalId(externalId) {
    return this.knownCameras().find((entry) => this.deviceExternalId(entry) === externalId);
  }

  /** Same, but throws a readable error for an unknown device. */
  requireCamera(externalId) {
    const entry = this.findByExternalId(externalId);
    if (!entry) {
      throw new Error(`Unknown VIGI camera: ${externalId}`);
    }
    return entry;
  }

  hasFeature(entry, key) {
    return supportedFeatures(entry.data).includes(key);
  }

  /** Read every configured camera; resolves the number of reachable ones. */
  async discover() {
    const results = await Promise.all(this.entries().map((entry) => this.refresh(entry)));
    return results.filter(Boolean).length;
  }

  /** Read one camera; resolves whether it answered. */
  async refresh(entry) {
    try {
      const data = await entry.client.getMany();
      if (!entry.platformId) {
        entry.platformId = platformIdOf(data.device_info, entry.host);
        entry.name = cameraName(data.device_info, entry.host);
        logger.info(`Camera found at ${entry.host}: ${entry.name}`);
      }
      entry.model = cleanModel(data.device_info?.device_model) ?? entry.model;
      entry.data = data;
      entry.error = null;
      await this.setOnline(entry, true);
      return true;
    } catch (err) {
      if (entry.error !== err.message) {
        logger.warn(`Camera ${entry.host} unreachable: ${err.message}`);
      }
      entry.error = err.message;
      await this.setOnline(entry, false);
      return false;
    }
  }

  /** Record a reachability change, fire its scene trigger and badge. */
  async setOnline(entry, online) {
    const previous = entry.online;
    entry.online = online;
    // The first answer of a session is not a change: the badges of the
    // session are published with the devices.
    if (previous === online || previous === undefined || !entry.platformId) {
      return;
    }
    try {
      await this.gladys.publishTransports([this.transportEntry(entry)]);
      await this.gladys.publishSceneEvent(
        online ? SCENE_TRIGGERS.CAMERA_ONLINE : SCENE_TRIGGERS.CAMERA_OFFLINE,
        { device: this.deviceExternalId(entry), camera_name: entry.name },
      );
    } catch (err) {
      logger.error(`Could not report the connection of ${entry.name}`, err);
    }
    this.onChange();
  }

  transportEntry(entry) {
    return {
      external_id: this.deviceExternalId(entry),
      transport: entry.online ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE,
    };
  }

  transportEntries() {
    return this.knownCameras().map((entry) => this.transportEntry(entry));
  }

  buildDiscoveredDevices() {
    return this.knownCameras().map((entry) => buildCameraDevice(this.gladys, entry));
  }

  /** onPoll: read the camera and publish the switch states that changed. */
  async poll(externalId) {
    const entry = this.requireCamera(externalId);
    if (!(await this.refresh(entry))) {
      throw new Error(`${entry.name} is unreachable: ${entry.error}`);
    }
    await this.gladys.publishChangedStates(
      statesFromPoll(this.gladys, entry.platformId, entry.data),
      { heartbeat: STATE_HEARTBEAT_MS },
    );
  }

  async send(entry, [method, module, payload]) {
    await entry.client[method](module, payload);
  }

  /** onSetValue: run the command on the camera, then reflect it. */
  async setValue(device, feature, value) {
    const entry = this.requireCamera(device.external_id);
    const key = featureKeyOf(feature.external_id);
    if (key === FEATURE.SIREN) {
      await this.setSiren(entry, Number(value) === 1);
      return;
    }
    const command = commandFor(key, value);
    if (!command) {
      throw new Error(`The feature "${key}" cannot be controlled`);
    }
    await this.send(entry, command);
    if (key !== FEATURE.PRESET) {
      await this.gladys.publishState(feature.external_id, Number(value) === 1 ? 1 : 0);
    }
  }

  async setSiren(entry, start) {
    await this.send(entry, sirenCommand(start));
    if (!this.hasFeature(entry, FEATURE.SIREN)) {
      return;
    }
    const featureId = this.featureExternalId(entry, FEATURE.SIREN);
    clearTimeout(entry.sirenTimer);
    await this.gladys.publishState(featureId, start ? 1 : 0);
    if (start) {
      entry.sirenTimer = this.later(() => {
        this.gladys
          .publishState(featureId, 0)
          .catch((err) => logger.error('Siren state reset failed', err));
      }, SIREN_DURATION_MS);
    }
  }

  startSiren(externalId) {
    return this.setSiren(this.requireCamera(externalId), true);
  }

  stopSiren(externalId) {
    return this.setSiren(this.requireCamera(externalId), false);
  }

  async gotoPreset(externalId, presetId) {
    const entry = this.requireCamera(externalId);
    await this.send(entry, commandFor(FEATURE.PRESET, presetId));
  }

  /** onGetImage: a fresh capture of the camera. */
  async getImage(externalId) {
    const entry = this.requireCamera(externalId);
    const image = await this.capture({
      host: hostnameOf(entry.host),
      username: this.config.username,
      password: this.config.password,
    });
    entry.lastSnapshot = { image, at: this.now() };
    return image;
  }

  /** Capture and publish: the dashboard camera widget updates at once. */
  async takeSnapshot(externalId) {
    const image = await this.getImage(externalId);
    await this.gladys.publishCameraImage(externalId, image);
    this.onChange();
    return image;
  }

  /** An ONVIF detection of a camera (start or end). */
  async handleDetection(entry, detection) {
    if (!entry.platformId) {
      return;
    }
    const typeWasActive = [...entry.detections.values()].some(
      (active) => active.type === detection.type,
    );
    clearTimeout(entry.detections.get(detection.key)?.timer);
    if (detection.active) {
      entry.detections.set(detection.key, {
        type: detection.type,
        timer: this.later(
          () =>
            this.handleDetection(entry, { ...detection, active: false, initial: false }).catch(
              (err) => logger.error(`End of detection of ${entry.name} not published`, err),
            ),
          DETECTION_CLEAR_MS,
        ),
      });
    } else {
      entry.detections.delete(detection.key);
    }

    const motion = entry.detections.size > 0 ? 1 : 0;
    if (motion !== entry.motion) {
      entry.motion = motion;
      await this.gladys.publishState(this.featureExternalId(entry, FEATURE.MOTION), motion);
    }

    // One scene event per detection START, never on its end nor on the
    // state reported at subscription time.
    if (detection.active && !detection.initial && !typeWasActive) {
      entry.lastDetection = { type: detection.type, at: this.now() };
      await this.gladys.publishSceneEvent(SCENE_TRIGGERS.DETECTION, {
        device: this.deviceExternalId(entry),
        detection_type: detection.type,
        camera_name: entry.name,
      });
      this.onChange();
    }
  }

  /** Start the event subscriptions, the snapshot loop and the rediscovery. */
  start() {
    const { config } = this;
    if (config.onvif_events) {
      this.listeners = this.entries().map((entry) => {
        const listener = this.createEventListener({
          host: hostnameOf(entry.host),
          username: config.username,
          password: config.password,
          logger,
          onDetection: (detection) =>
            this.handleDetection(entry, detection).catch((err) =>
              logger.error(`Detection of ${entry.name} not published`, err),
            ),
        });
        listener.start();
        return listener;
      });
    }
    if (config.snapshot_interval > 0) {
      this.every(() => this.publishSnapshots(), config.snapshot_interval * 1000);
    }
    this.every(() => this.rediscover(), REDISCOVERY_INTERVAL_MS);
  }

  async publishSnapshots() {
    for (const entry of this.knownCameras().filter((camera) => camera.online)) {
      try {
        await this.takeSnapshot(this.deviceExternalId(entry));
      } catch (err) {
        logger.warn(`Snapshot of ${entry.name} failed: ${err.message}`);
      }
    }
  }

  /** Look again for the cameras that never answered; publish the new ones. */
  async rediscover() {
    const missing = this.entries().filter((entry) => !entry.platformId);
    if (missing.length === 0) {
      return;
    }
    const before = this.knownCameras().length;
    await Promise.all(missing.map((entry) => this.refresh(entry)));
    if (this.knownCameras().length > before) {
      await this.gladys.publishDiscoveredDevices(this.buildDiscoveredDevices());
      await this.gladys.publishTransports(this.transportEntries());
      this.onChange();
    }
  }

  later(fn, ms) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms);
    timer.unref?.();
    this.timers.add(timer);
    return timer;
  }

  every(fn, ms) {
    const timer = setInterval(() => {
      Promise.resolve()
        .then(fn)
        .catch((err) => logger.error('Periodic task failed', err));
    }, ms);
    timer.unref?.();
    this.timers.add(timer);
  }

  async stop() {
    for (const timer of this.timers) {
      clearTimeout(timer);
      clearInterval(timer);
    }
    this.timers.clear();
    for (const entry of this.entries()) {
      for (const active of entry.detections.values()) {
        clearTimeout(active.timer);
      }
      clearTimeout(entry.sirenTimer);
    }
    const listeners = this.listeners;
    this.listeners = [];
    await Promise.all(listeners.map((listener) => listener.stop()));
  }
}

// Gladys' poll ticks drift by a few milliseconds: a read due within the next
// half-minute runs now, so a 300 s interval does not slip to 360 s.
const POLL_TOLERANCE_MS = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2;

/**
 * Create the `onPoll` dispatcher, at the refresh interval the user chose
 * (`poll_frequency`, in seconds). Gladys polls at most once a minute: slower
 * intervals skip the polls in between. Resolves `true` when the camera was
 * read, `false` when the poll was skipped; a failed read is retried at the
 * next poll.
 */
export function createPoller(fleet) {
  const lastReads = new Map();
  return async function pollDevice(device, config) {
    if (!fleet.findByExternalId(device.external_id)) {
      return false;
    }
    const now = fleet.now();
    const lastRead = lastReads.get(device.external_id);
    if (
      lastRead !== undefined &&
      now - lastRead < config.poll_frequency * 1000 - POLL_TOLERANCE_MS
    ) {
      return false;
    }
    await fleet.poll(device.external_id);
    lastReads.set(device.external_id, now);
    return true;
  };
}
