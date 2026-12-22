# TP-Link VIGI

Local control of TP-Link VIGI professional cameras from Gladys: images, real-time detections (motion, person, vehicle, line crossing…), siren, privacy mode, status LED and PTZ presets. No cloud: the integration talks to the cameras on the local network (HTTPS API, ONVIF events, RTSP images).

_Caméras TP-Link VIGI en local dans Gladys : images, détections, sirène et réglages._

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

Protocol reference: the Home Assistant custom integration [VIGICam](https://github.com/steveAbratt/VIGICam). Follow the progress in the [issues](https://github.com/prohand/gladys-tp-link-vigi/issues).

## Install

From Gladys: **Integrations** → external integrations store → **TP-Link VIGI** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-tp-link-vigi · Open in a codespace: https://codespaces.new/prohand/gladys-tp-link-vigi

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-tp-link-vigi:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
