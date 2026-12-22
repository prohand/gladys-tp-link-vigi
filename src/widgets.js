// -----------------------------------------------------------------------------
// Dashboard widget (SDK v0.14+, Gladys 5.1+), declared in the manifest
// `widgets` and registered by src/app.js.
//
// `vigi_cameras`: the last image of a camera (the one chosen in the widget
// settings, the first one otherwise), the state of every camera with its last
// detection, and shortcuts: new image, siren on and off.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { IMAGE_PREFIX } from './vigi/snapshot.js';
import { DETECTION_LABELS, TEXTS, pick, relativeTime } from './i18n.js';
import { FEATURE } from './devices/camera.js';

const logger = createLogger({ name: 'widgets' });

export const CAMERAS_WIDGET = 'vigi_cameras';

// Keys of the `button` actions of the content.
export const WIDGET_ACTIONS = {
  SNAPSHOT: 'snapshot',
  SIREN_START: 'siren_start',
  SIREN_STOP: 'siren_stop',
};

const MAX_STATUS_ITEMS = 10;

/** Image key of the last snapshot of a camera: changes with every image. */
export function snapshotKey(entry) {
  if (!entry.lastSnapshot) {
    return undefined;
  }
  const id = entry.platformId.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `snap-${id}-${entry.lastSnapshot.at.toString(36)}`.slice(0, 64);
}

function cameraStatus(fleet, entry, language) {
  const label = entry.name.slice(0, 40);
  if (!entry.platformId) {
    return {
      label,
      icon: 'video-off',
      value: pick(TEXTS.pending, language),
      color: WIDGET_COLORS.NEUTRAL,
    };
  }
  if (!entry.online) {
    return {
      label,
      icon: 'video-off',
      value: pick(TEXTS.offline, language),
      color: WIDGET_COLORS.DANGER,
    };
  }
  if (entry.lastDetection) {
    const what = pick(DETECTION_LABELS[entry.lastDetection.type], language);
    const when = relativeTime(entry.lastDetection.at, fleet.now(), language);
    return {
      label,
      icon: 'eye',
      value: `${what} · ${when}`.slice(0, 40),
      color: entry.motion ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
    };
  }
  return {
    label,
    icon: 'video',
    value: pick(TEXTS.online, language),
    color: WIDGET_COLORS.SUCCESS,
  };
}

function selectedCamera(fleet, settings) {
  const known = fleet.knownCameras();
  return (settings?.camera && fleet.findByExternalId(settings.camera)) || known[0];
}

export const WIDGETS = {
  [CAMERAS_WIDGET]: {
    async get(fleet, { settings, language }) {
      logger.debug(`onWidgetGet <- ${CAMERAS_WIDGET}`);
      const entries = fleet.entries();
      if (entries.length === 0) {
        return {
          ttl_seconds: 300,
          components: [
            {
              type: 'text',
              variant: 'body',
              text: {
                en: 'No camera configured: add their addresses in the integration settings.',
                fr: "Aucune caméra configurée : ajoutez leurs adresses dans la configuration de l'intégration.",
                de: 'Keine Kamera eingerichtet: Tragen Sie ihre Adressen in der Konfiguration ein.',
                es: 'Ninguna cámara configurada: añada sus direcciones en la configuración.',
              },
            },
          ],
        };
      }

      const camera = selectedCamera(fleet, settings);
      const components = [];
      const key = camera && snapshotKey(camera);
      if (key) {
        components.push({ type: 'image', key, alt: camera.name, fit: 'contain' });
      }
      components.push({
        type: 'status',
        items: entries
          .slice(0, MAX_STATUS_ITEMS)
          .map((entry) => cameraStatus(fleet, entry, language)),
      });
      if (camera?.online) {
        const device = fleet.deviceExternalId(camera);
        components.push({
          type: 'button',
          label: { en: 'New image', fr: 'Nouvelle image', de: 'Neues Bild', es: 'Nueva imagen' },
          icon: 'camera',
          style: 'primary',
          action: { key: WIDGET_ACTIONS.SNAPSHOT, params: { device } },
        });
        if (fleet.hasFeature(camera, FEATURE.SIREN)) {
          components.push(
            {
              type: 'button',
              label: { en: 'Siren', fr: 'Sirène', de: 'Sirene', es: 'Sirena' },
              icon: 'bell',
              style: 'danger',
              action: { key: WIDGET_ACTIONS.SIREN_START, params: { device }, confirm: true },
            },
            {
              type: 'button',
              label: {
                en: 'Stop siren',
                fr: 'Arrêter la sirène',
                de: 'Sirene aus',
                es: 'Parar sirena',
              },
              icon: 'bell-off',
              style: 'secondary',
              action: { key: WIDGET_ACTIONS.SIREN_STOP, params: { device } },
            },
          );
        }
      }
      // Detections and connection changes nudge the widget (src/app.js): the
      // TTL only refreshes the relative times.
      return { ttl_seconds: 60, components };
    },

    // `params` are the ones declared in the content above, never user input.
    async action(fleet, { actionKey, params }) {
      logger.info(`onWidgetAction <- ${CAMERAS_WIDGET}.${actionKey}`);
      switch (actionKey) {
        case WIDGET_ACTIONS.SNAPSHOT:
          await fleet.takeSnapshot(params.device);
          return {
            en: 'New image taken',
            fr: 'Nouvelle image prise',
            de: 'Neues Bild aufgenommen',
            es: 'Nueva imagen tomada',
          };
        case WIDGET_ACTIONS.SIREN_START:
          await fleet.startSiren(params.device);
          return {
            en: 'Siren started',
            fr: 'Sirène déclenchée',
            de: 'Sirene ausgelöst',
            es: 'Sirena activada',
          };
        case WIDGET_ACTIONS.SIREN_STOP:
          await fleet.stopSiren(params.device);
          return {
            en: 'Siren stopped',
            fr: 'Sirène arrêtée',
            de: 'Sirene gestoppt',
            es: 'Sirena detenida',
          };
        default:
          throw new Error(`Unknown widget action: ${actionKey}`);
      }
    },
  },
};

/**
 * onWidgetGetImage: the RAW base64 (no prefix) of the image behind a key.
 * The core caches an image one hour by key: the key changes with the image.
 */
export function widgetImage(fleet, imageKey) {
  const entry = fleet.knownCameras().find((camera) => snapshotKey(camera) === imageKey);
  if (!entry) {
    throw new Error(`Image no longer available: ${imageKey}`);
  }
  return entry.lastSnapshot.image.slice(IMAGE_PREFIX.length);
}

/** Ask the core to re-pull every widget now (rate-limited core-side). */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
