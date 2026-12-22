// -----------------------------------------------------------------------------
// Scene actions (SDK v0.14+, Gladys 5.1+), declared in the manifest
// `scene_actions` and registered by src/app.js with `gladys.onSceneAction`.
//
//   - `fields` arrive RESOLVED (scene variables substituted, defaults applied,
//     validated by the core); a `"source": "devices"` field is the chosen
//     camera external_id;
//   - resolve the declared `outputs` (scalars only), or `undefined`;
//   - throwing fails THIS action only, the scene continues;
//   - never fire a scene event as a consequence of an action (loop risk).
//
// The scene TRIGGERS are fired by the fleet (src/devices/index.js).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

export const SCENE_ACTIONS = {
  // Capture an image and publish it on the camera device: the core's "send a
  // camera image" action of the same scene then sends this fresh one.
  async take_snapshot(fleet, { fields }) {
    logger.info(`Scene action take_snapshot <- ${fields.device}`);
    try {
      await fleet.takeSnapshot(fields.device);
      return { captured: true };
    } catch (err) {
      // An output, not a failure: the scene author can gate on it.
      logger.warn(`Snapshot for a scene failed: ${err.message}`);
      return { captured: false };
    }
  },

  async start_siren(fleet, { fields }) {
    logger.info(`Scene action start_siren <- ${fields.device}`);
    await fleet.startSiren(fields.device);
  },

  async stop_siren(fleet, { fields }) {
    logger.info(`Scene action stop_siren <- ${fields.device}`);
    await fleet.stopSiren(fields.device);
  },

  async goto_preset(fleet, { fields }) {
    logger.info(`Scene action goto_preset <- ${fields.device} #${fields.preset}`);
    await fleet.gotoPreset(fields.device, fields.preset);
  },
};
