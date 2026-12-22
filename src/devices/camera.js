// -----------------------------------------------------------------------------
// Device type: VIGI CAMERA.
//
// One Gladys device per camera, keyed on its MAC address (the address only
// when the camera does not report one). Its features follow what THIS camera
// answered: a fixed camera has no PTZ presets, a model without a siren no
// siren switch.
//
//   image              camera/image      still image (RTSP sub-stream)
//   motion             motion-sensor     any detection in progress (ONVIF events)
//   motion_detection   switch/binary     motion detection enabled
//   alarm              switch/binary     sound/light alarm on detection enabled
//   siren              siren/binary      manual alarm (the camera stops it by itself)
//   led                switch/binary     status LED
//   privacy            switch/binary     privacy mode (lens masked)
//   preset             camera/preset     PTZ preset recall (PTZ models)
//
// Feature keys are forever: Gladys keys the features, their history, scenes
// and dashboards on them.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { safeDecode } from '../vigi/client.js';

export const DEVICE_TYPE = 'vigi-camera';

export const FEATURE = {
  IMAGE: 'image',
  MOTION: 'motion',
  MOTION_DETECTION: 'motion_detection',
  ALARM: 'alarm',
  SIREN: 'siren',
  LED: 'led',
  PRIVACY: 'privacy',
  PRESET: 'preset',
};

const on = (value) => (value === 'on' ? 1 : 0);
const onOff = (value) => (value ? 'on' : 'off');

/**
 * Switches mirrored from the camera configuration: how to read them from a
 * poll, and the request that sets them.
 */
const SWITCHES = {
  [FEATURE.MOTION_DETECTION]: {
    name: 'Motion detection',
    read: (data) => data.motion?.enabled,
    write: (value) => ['set', 'motion_detection', { motion_det: { enabled: onOff(value) } }],
  },
  [FEATURE.ALARM]: {
    name: 'Alarm on detection',
    read: (data) => data.alarm?.enabled,
    write: (value) => ['set', 'msg_alarm', { chn1_msg_alarm_info: { enabled: onOff(value) } }],
  },
  [FEATURE.LED]: {
    name: 'Status LED',
    read: (data) => data.led?.enabled,
    write: (value) => ['set', 'led', { config: { enabled: onOff(value) } }],
  },
  [FEATURE.PRIVACY]: {
    name: 'Privacy mode',
    read: (data) => data.lens_mask?.enabled,
    write: (value) => ['set', 'lens_mask', { lens_mask_info: { enabled: onOff(value) } }],
  },
};

/** 12 lowercase hex digits for a MAC-shaped value, otherwise undefined. */
export function canonicalMac(value) {
  const text = String(safeDecode(value ?? ''))
    .trim()
    .toLowerCase();
  const match = text.match(/^[0-9a-f]{2}([-:]?)[0-9a-f]{2}(?:\1[0-9a-f]{2}){4}$/);
  return match ? text.replace(/[-:]/g, '') : undefined;
}

/** The unique, stable id of a camera: its MAC, the address as a fallback. */
export function platformIdOf(info, host) {
  return canonicalMac(info?.mac) ?? host.toLowerCase();
}

/** "VIGI C540V 1.0" -> "VIGI C540V". */
export function cleanModel(model) {
  const text = safeDecode(model);
  return typeof text === 'string' ? text.replace(/\s+\d+\.\d+$/, '').trim() : undefined;
}

export function cameraName(info, host) {
  for (const key of ['device_alias', 'dev_name', 'alias']) {
    const name = safeDecode(info?.[key]);
    if (typeof name === 'string' && name.trim()) {
      return name.trim();
    }
  }
  const model = cleanModel(info?.device_model);
  return model ? `${model} (${host})` : `VIGI ${host}`;
}

/** Feature keys this camera supports, from a poll of it. */
export function supportedFeatures(data) {
  const keys = [FEATURE.IMAGE, FEATURE.MOTION];
  for (const [key, definition] of Object.entries(SWITCHES)) {
    if (definition.read(data) !== undefined) {
      keys.push(key);
    }
  }
  if (data.alarm) {
    keys.push(FEATURE.SIREN);
  }
  if (Array.isArray(data.presets) && data.presets.length > 0) {
    keys.push(FEATURE.PRESET);
  }
  return keys;
}

function binary(ids, key, name, category, type, { readOnly }) {
  return {
    name,
    external_id: ids.feature(key),
    category,
    type,
    min: 0,
    max: 1,
    read_only: readOnly,
    has_feedback: !readOnly,
    keep_history: true,
  };
}

function buildFeature(ids, key, data) {
  const { CAMERA, MOTION_SENSOR, SWITCH, SIREN } = DEVICE_FEATURE_CATEGORIES;
  const TYPES = DEVICE_FEATURE_TYPES;
  switch (key) {
    case FEATURE.IMAGE:
      return {
        name: 'Image',
        external_id: ids.feature(key),
        category: CAMERA,
        type: TYPES.CAMERA.IMAGE,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      };
    case FEATURE.MOTION:
      return binary(ids, key, 'Detection', MOTION_SENSOR, TYPES.SENSOR.BINARY, { readOnly: true });
    case FEATURE.SIREN:
      // No feedback: the camera stops its manual alarm by itself.
      return {
        ...binary(ids, key, 'Siren', SIREN, TYPES.SIREN.BINARY, { readOnly: false }),
        has_feedback: false,
        keep_history: false,
      };
    case FEATURE.PRESET: {
      const values = data.presets.map((preset) => Number(preset.id)).filter(Number.isInteger);
      return {
        name: 'Preset',
        external_id: ids.feature(key),
        category: CAMERA,
        type: TYPES.CAMERA.PRESET,
        min: Math.min(0, ...values),
        max: Math.max(0, ...values),
        read_only: false,
        has_feedback: false,
        keep_history: false,
        supported_options: data.presets
          .filter((preset) => Number.isInteger(Number(preset.id)))
          .map((preset, index) => ({
            value: Number(preset.id),
            label: preset.name,
            sort_order: index,
          })),
      };
    }
    default:
      return binary(ids, key, SWITCHES[key].name, SWITCH, TYPES.SWITCH.BINARY, {
        readOnly: false,
      });
  }
}

/**
 * The discovery payload of one camera.
 * @param {object} gladys SDK client
 * @param {{ platformId: string, name: string, data: object }} camera
 */
export function buildCameraDevice(gladys, camera) {
  const ids = gladys.externalIds(DEVICE_TYPE, camera.platformId);
  return {
    name: camera.name,
    external_id: ids.device,
    // The switches mirror the camera configuration, which can change from the
    // VIGI app: Gladys polls once a minute, the user's interval is applied by
    // skipping polls (see createPoller).
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: supportedFeatures(camera.data).map((key) => buildFeature(ids, key, camera.data)),
  };
}

/** The states of the switches read in a poll, in the publishStates format. */
export function statesFromPoll(gladys, platformId, data) {
  const ids = gladys.externalIds(DEVICE_TYPE, platformId);
  const states = [];
  for (const [key, definition] of Object.entries(SWITCHES)) {
    const value = definition.read(data);
    if (value !== undefined) {
      states.push({ device_feature_external_id: ids.feature(key), state: on(value) });
    }
  }
  return states;
}

/** Feature key of a feature external_id (`<device>:<key>`). */
export function featureKeyOf(featureExternalId) {
  return featureExternalId.slice(featureExternalId.lastIndexOf(':') + 1);
}

/**
 * The API request a command on a feature translates to, as
 * `[method, module, payload]`, or undefined for a read-only feature.
 */
export function commandFor(featureKey, value) {
  if (SWITCHES[featureKey]) {
    return SWITCHES[featureKey].write(Number(value) === 1);
  }
  if (featureKey === FEATURE.SIREN) {
    return sirenCommand(Number(value) === 1);
  }
  if (featureKey === FEATURE.PRESET) {
    return ['do', 'preset', { goto_preset: { channel: 0, id: String(value) } }];
  }
  return undefined;
}

export function sirenCommand(start) {
  return ['do', 'msg_alarm', { manual_msg_alarm: { action: start ? 'start' : 'stop' } }];
}
