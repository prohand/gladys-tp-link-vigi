# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-12-22

### Added

- First version of the TP-Link VIGI integration, created from the Gladys JavaScript template.
- Local control of VIGI cameras through their HTTPS API (no cloud): one Gladys device per
  camera with its image, detection state, motion detection, alarm on detection, siren,
  status LED, privacy mode and PTZ presets, depending on what the camera supports.
- Real-time detections (motion, person, vehicle, line crossing, intrusion, tampering,
  loitering, abnormal sound) through an ONVIF pull-point subscription.
- Camera images grabbed from the RTSP sub-stream, on demand and at a configurable interval
  (ffmpeg added to the Docker image).
- Scene triggers `detection`, `camera_offline` and `camera_online`; scene actions
  `take_snapshot`, `start_siren`, `stop_siren` and `goto_preset`; the `vigi_cameras`
  dashboard widget; the `test_connection` action of the Configuration screen.
- Local/unreachable transport badge per camera, and a rediscovery every 5 minutes of the
  cameras unreachable at startup.
- Manifest texts and documentation in English, French, German and Spanish, and a cover image.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (0.16.1).

### Removed

- The demo devices and the Open-Meteo weather example of the template.

[Unreleased]: https://github.com/prohand/gladys-tp-link-vigi/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-tp-link-vigi/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-tp-link-vigi/releases/tag/v1.1.0
