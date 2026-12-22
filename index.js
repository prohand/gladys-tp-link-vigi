// -----------------------------------------------------------------------------
// Entry point of the TP-Link VIGI integration for Gladys Assistant.
//
// The Gladys supervisor provides GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN
// and GLADYS_INTEGRATION_SELECTOR: `new GladysIntegration()` reads them. Every
// handler is registered by createApp (src/app.js) before connect(); on each
// (re)connection the SDK resynchronizes the config, and the app reads the
// cameras again.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { createApp } from './src/app.js';

const gladys = new GladysIntegration();
const app = createApp(gladys);

// SIGTERM/SIGINT: release the ONVIF subscriptions (the cameras only accept a
// few), stop the timers, then the SDK disconnects and exits.
gladys.handleShutdown(async (signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  await app.stop();
});

logger.info('Starting the TP-Link VIGI integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
