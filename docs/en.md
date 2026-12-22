# TP-Link VIGI

Control your **TP-Link VIGI** professional cameras from Gladys, **locally**: images, real-time detections (motion, person, vehicle, line crossing…), siren, privacy mode, LED and the positions of pan-tilt cameras. No cloud account is needed: the integration talks directly to the cameras on your network.

## Before you start

- **VIGI** cameras (C range, for example C340, C540V, C450) or InSight, on the same network as Gladys.
- A **fixed IP address** for each camera (a DHCP reservation in your router).
- The **password of the camera `admin` account**, the one of its local web page (`https://<camera-ip>`). Use the same password on all your cameras.
- For the detections: **ONVIF** enabled on the camera (on by default) and the wanted detection (motion, person, vehicle…) enabled in the camera settings.
- For the images: the **RTSP** stream enabled (port 554, on by default).

## Install

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **TP-Link VIGI** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

In the **Configuration** tab of the integration:

| Field                        | Purpose                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------- |
| Camera addresses             | IP addresses of the cameras, separated by commas (`192.168.1.20, 192.168.1.21`). |
| User name                    | Local account of the cameras, `admin` on VIGI cameras.                           |
| Password                     | Password of this account.                                                        |
| Real-time detections (ONVIF) | Receives the motion, person, vehicle… detections as they happen.                 |
| Image refresh (s)            | Interval between two images sent to Gladys (60 s by default, 0 = on demand).     |
| Settings refresh (s)         | How often the camera switches are read (one minute minimum).                     |

Save, then click **Test the cameras**: the message lists the reachable cameras (name, model) and why the others failed. After several refused passwords the camera locks its account for a few minutes: the integration then waits 5 minutes before trying again.

Then open the **Discovery** tab and add the cameras found.

## Devices

Each camera becomes a Gladys device, with the features it supports:

- **Image**: the camera picture, shown by the dashboard camera widget and sendable in a message.
- **Detection**: 1 while a detection is in progress (motion, person, vehicle…).
- **Motion detection**: turns the camera detection on or off.
- **Alarm on detection**: turns on or off the sound and light alarm a detection triggers.
- **Siren**: sounds the camera alarm by hand (the camera stops it after a few seconds).
- **Status LED** and **Privacy mode** (lens masked).
- **Preset** (pan-tilt cameras): moves to a position saved in the VIGI app.

When a camera stops answering, its badge turns "unreachable"; it is looked for again every 5 minutes.

## Scenes and dashboards

**Scene triggers**:

- **VIGI detection**: a camera detected something. Filters: the camera, the detection types (motion, person, vehicle, line crossing, intrusion, tampering, loitering, abnormal sound, other smart detection). Variables: `detection_type`, `camera_name`.
- **VIGI camera unreachable** and **VIGI camera back online**: a camera stops answering, or answers again. Variable: `camera_name`.

**Scene actions**:

- **Take a VIGI image**: captures a fresh image; follow it with the Gladys "Send a camera image" action to receive it. Output: `captured` (true when the image was taken).
- **Start the VIGI siren** / **Stop the VIGI siren**.
- **Move to a VIGI preset**: moves a pan-tilt camera to a saved position (preset number).

**"VIGI cameras" widget**: the last image of a camera (chosen in the widget settings, the first one otherwise), the state of every camera with its last detection, and "New image", "Siren" (with a confirmation) and "Stop siren" shortcuts.

## Privacy

Everything stays on your local network: the images and the password never leave your home. The password is never written to the logs.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-tp-link-vigi/issues).
