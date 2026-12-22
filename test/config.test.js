import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseHosts, DEFAULT_CONFIG } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  const config = normalizeConfig();
  for (const [key, value] of Object.entries(DEFAULT_CONFIG)) {
    assert.equal(config[key], value, key);
  }
  assert.deepEqual(config.hostList, []);
});

test('parseHosts splits on commas, spaces and new lines, and drops duplicates', () => {
  assert.deepEqual(parseHosts('192.168.1.20, 192.168.1.21;192.168.1.22\n192.168.1.20'), [
    '192.168.1.20',
    '192.168.1.21',
    '192.168.1.22',
  ]);
});

test('parseHosts keeps the address of a pasted URL', () => {
  assert.deepEqual(parseHosts('https://192.168.1.20/ http://cam.local:443/login'), [
    '192.168.1.20',
    'cam.local:443',
  ]);
});

test('normalizeConfig coerces the values of a form', () => {
  const config = normalizeConfig({
    hosts: '192.168.1.20',
    username: '',
    password: 'secret',
    onvif_events: 'false',
    snapshot_interval: '120',
    poll_frequency: '300',
  });
  assert.deepEqual(config.hostList, ['192.168.1.20']);
  assert.equal(config.username, 'admin', 'an empty user name falls back to admin');
  assert.equal(config.onvif_events, false);
  assert.equal(config.snapshot_interval, 120);
  assert.equal(config.poll_frequency, 300);
});

test('normalizeConfig keeps the intervals within what Gladys accepts', () => {
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 60);
  assert.equal(normalizeConfig({ snapshot_interval: 2 }).snapshot_interval, 10);
  assert.equal(normalizeConfig({ snapshot_interval: 0 }).snapshot_interval, 0);
  assert.equal(normalizeConfig({ snapshot_interval: '' }).snapshot_interval, 60);
});
