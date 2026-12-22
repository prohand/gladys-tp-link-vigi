// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys from the manifest `config_schema`; the SDK
// fetches it (`gladys.getConfig()`) and notifies every change
// (`gladys.onConfigUpdated()`). This module provides the defaults and
// normalizes the received object, so the rest of the code never deals with
// `undefined` or strings typed in a form.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (checked by test/manifest.test.js).
export const DEFAULT_CONFIG = {
  // Addresses of the cameras, separated by commas, spaces or new lines.
  hosts: '',
  // VIGI cameras have a single local account, `admin`.
  username: 'admin',
  password: '',
  // Real-time detections through ONVIF.
  onvif_events: true,
  // Seconds between two published images (0 = only on demand).
  snapshot_interval: 60,
  // Seconds between two reads of the camera settings (one minute minimum).
  poll_frequency: 60,
};

const MIN_POLL_FREQUENCY = 60;
// The core accepts 12 images a minute per camera: one every 5 s at most.
const MIN_SNAPSHOT_INTERVAL = 10;

/** "192.168.1.10, 192.168.1.11\n192.168.1.12" -> unique, trimmed addresses. */
export function parseHosts(value) {
  const hosts = String(value ?? '')
    .split(/[\s,;]+/)
    .map((host) =>
      host
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*$/, ''),
    )
    .filter(Boolean);
  return [...new Set(hosts)];
}

function toNumber(value, fallback) {
  const number = Number(value);
  return value === '' || value === null || !Number.isFinite(number) ? fallback : number;
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG, ...raw };
  const snapshotInterval = toNumber(raw.snapshot_interval, DEFAULT_CONFIG.snapshot_interval);
  return {
    ...config,
    hosts: String(config.hosts ?? ''),
    hostList: parseHosts(config.hosts),
    username: String(config.username || DEFAULT_CONFIG.username).trim(),
    password: String(config.password ?? ''),
    onvif_events: raw.onvif_events !== false && raw.onvif_events !== 'false',
    snapshot_interval:
      snapshotInterval <= 0 ? 0 : Math.max(MIN_SNAPSHOT_INTERVAL, Math.round(snapshotInterval)),
    poll_frequency: Math.max(
      MIN_POLL_FREQUENCY,
      toNumber(raw.poll_frequency, DEFAULT_CONFIG.poll_frequency),
    ),
  };
}
