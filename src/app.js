// -----------------------------------------------------------------------------
// SDK wiring: every handler of the integration, registered on the gladys
// client BEFORE connect(). index.js only builds the client and connects; the
// tests drive this same function against the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { VigiFleet, createPoller } from './devices/index.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS, refreshWidgets, widgetImage } from './widgets.js';
import { translate } from './i18n.js';

const logger = createLogger({ name: 'app' });

const STATUS_MESSAGES = {
  noHost: {
    en: 'Enter the addresses of your VIGI cameras.',
    fr: 'Saisissez les adresses de vos caméras VIGI.',
    de: 'Geben Sie die Adressen Ihrer VIGI-Kameras ein.',
    es: 'Introduzca las direcciones de sus cámaras VIGI.',
  },
  noPassword: {
    en: 'Enter the password of the camera admin account.',
    fr: 'Saisissez le mot de passe du compte admin des caméras.',
    de: 'Geben Sie das Passwort des Admin-Kontos der Kameras ein.',
    es: 'Introduzca la contraseña de la cuenta admin de las cámaras.',
  },
  unreachable: {
    en: 'No camera answered: check the addresses and the password.',
    fr: 'Aucune caméra ne répond : vérifiez les adresses et le mot de passe.',
    de: 'Keine Kamera antwortet: Prüfen Sie Adressen und Passwort.',
    es: 'Ninguna cámara responde: compruebe las direcciones y la contraseña.',
  },
  failed: {
    en: 'Initialization failed, check the integration logs.',
    fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
    de: 'Initialisierung fehlgeschlagen, prüfen Sie die Protokolle.',
    es: 'La inicialización falló, consulte los registros de la integración.',
  },
};

const RESULT_TEXTS = {
  none: {
    en: 'No camera address configured.',
    fr: 'Aucune adresse de caméra configurée.',
    de: 'Keine Kameraadresse eingerichtet.',
    es: 'Ninguna dirección de cámara configurada.',
  },
  reachable: { en: 'Reachable', fr: 'Joignables', de: 'Erreichbar', es: 'Accesibles' },
  unreachable: {
    en: 'Unreachable',
    fr: 'Injoignables',
    de: 'Nicht erreichbar',
    es: 'Inaccesibles',
  },
};

/** Message of the `test_connection` action: who answered, who did not. */
export function connectionReport(fleet) {
  const entries = fleet.entries();
  if (entries.length === 0) {
    return RESULT_TEXTS.none;
  }
  const reachable = entries
    .filter((entry) => entry.online)
    .map((entry) =>
      entry.model
        ? `${entry.name} (${entry.model}, ${entry.host})`
        : `${entry.name} (${entry.host})`,
    );
  const unreachable = entries
    .filter((entry) => !entry.online)
    .map((entry) => `${entry.host} (${entry.error})`);
  return translate((language) =>
    [
      reachable.length > 0 && `${RESULT_TEXTS.reachable[language]}: ${reachable.join(', ')}.`,
      unreachable.length > 0 && `${RESULT_TEXTS.unreachable[language]}: ${unreachable.join(', ')}.`,
    ]
      .filter(Boolean)
      .join(' '),
  );
}

/**
 * Register the handlers of the integration on `gladys`.
 * @param {object} gladys SDK client (real or fake)
 * @param {object} [deps] fleet dependencies, injectable for the tests
 */
export function createApp(gladys, deps = {}) {
  const fleet = new VigiFleet(gladys, deps);
  fleet.onChange = () => refreshWidgets(gladys);
  const pollDevice = createPoller(fleet);
  let config = normalizeConfig();
  // Initializations run one after the other (connection, config update).
  let queue = Promise.resolve();

  async function publishDevices() {
    await gladys.publishDiscoveredDevices(fleet.buildDiscoveredDevices());
    const transports = fleet.transportEntries();
    if (transports.length > 0) {
      await gladys.publishTransports(transports);
    }
  }

  async function initialize(rawConfig) {
    await fleet.stop();
    config = normalizeConfig(rawConfig ?? (await gladys.getConfig()));
    fleet.configure(config);
    if (config.hostList.length === 0) {
      await gladys.setConnectionStatus(false, STATUS_MESSAGES.noHost);
      refreshWidgets(gladys);
      return;
    }
    if (!config.password) {
      await gladys.setConnectionStatus(false, STATUS_MESSAGES.noPassword);
      refreshWidgets(gladys);
      return;
    }
    const reachable = await fleet.discover();
    await publishDevices();
    fleet.start();
    refreshWidgets(gladys);
    if (reachable > 0) {
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, STATUS_MESSAGES.unreachable);
    }
  }

  function reinitialize(rawConfig) {
    queue = queue
      .catch(() => {})
      .then(() => initialize(rawConfig))
      .catch(async (err) => {
        logger.error('Initialization failed', err);
        await gladys.setConnectionStatus(false, STATUS_MESSAGES.failed).catch(() => {});
      });
    return queue;
  }

  gladys.onScanRequest(async () => {
    await fleet.discover();
    await publishDevices();
  });

  gladys.onPoll(async (device) => {
    if (!(await pollDevice(device, config))) {
      logger.debug(`onPoll skipped (not due) for ${device.external_id}`);
    }
  });

  gladys.onSetValue((device, feature, value) => fleet.setValue(device, feature, value));

  gladys.onGetImage((device) => fleet.getImage(device.external_id));

  gladys.onAction('test_connection', async () => {
    await fleet.discover();
    await publishDevices();
    return connectionReport(fleet);
  });

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(fleet, { fields }));
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(fleet, request));
    gladys.onWidgetAction(key, (actionKey, params, { settings } = {}) =>
      widget.action(fleet, { actionKey, params, settings }),
    );
  }
  gladys.onWidgetGetImage(async (imageKey) => widgetImage(fleet, imageKey));

  gladys.onConfigUpdated((newConfig) => reinitialize(newConfig));

  gladys.on('connected', () => reinitialize());

  gladys.on('disconnected', () => {
    fleet.stop().catch((err) => logger.error('Stop failed', err));
  });

  return {
    fleet,
    get config() {
      return config;
    },
    initialize: reinitialize,
    stop: () => fleet.stop(),
  };
}
