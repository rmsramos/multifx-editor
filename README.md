# MultiFX Editor

Linux desktop editor for the M-VAVE Tank G multi-effects pedal. Unofficial.

[Leia em português](README.pt-BR.md)

![MultiFX Editor in Panel view, editing preset 8D](docs/images/app-060-panel-en.png)

![MultiFX Editor in Rig view: the signal chain drawn as a pedalboard](docs/images/app-060-rig-en.png)

![On-screen tuner showing the low E string in tune, with the note, tuning lights and the six strings](docs/images/app-060-tuner-en.png)

![Models tab listing the 9 amp slots on the pedal, with Import .nam and Restore for each slot and a link to find amps on TONE3000](docs/images/app-060-models-en.png)

> [!NOTE]
> Independent project, not affiliated with or endorsed by M-VAVE. "M-VAVE" and "Tank G" are trademarks of their owners, cited only to indicate compatibility. Amp and cabinet names identify the gear the pedal models are inspired by and belong to their respective owners.

> [!WARNING]
> This app writes to the pedal memory through a protocol not documented by the manufacturer. Use at your own risk. Back up your presets with the official app before using it. There is no warranty, and using it may void the manufacturer's warranty.

## Features

- 36 presets in 9 banks (A/B/C/D slots), loaded from and saved to the pedal
- Editing of the AMP, MOD, Delay, Reverb, IR Cab and Noise Gate modules
- Two views: Panel (one card per module) and Rig (the signal chain drawn as a pedalboard)
- LED color picker
- Backup and restore of all 36 presets in `.atkg` files, the same format as the official app (the app saves a copy of the current presets before restoring). Factory presets can be restored with the file from the official app's Windows install (not included), and M-UPGRADE `backup.json` files are accepted too
- Amp import from NAM A2 models (the pedal's lite format) and cabinet IR import and export as `.wav`, with an editable name, a copy of each slot before writing, and restore to the previous or factory model
- Single preset import and export as `.tkg` (the official app format) or JSON
- Save a preset to another slot, or swap two presets
- On-screen tuner with note and tuning lights, using the pedal's USB audio (turns bypass on while open; the sound is not muted)
- Pedal tuner and bypass controlled from the app
- Switch to keep the computer's sound out of the pedal's USB recording (USB audio ▾)
- Two-way sync with the pedal
- English and Brazilian Portuguese interface

A diagnostic command line tool is also included: `scripts/multifx-cli.mjs`.

## Requirements

- Linux
- `alsa-utils` (provides `amidi`)
- Your user in the `audio` group, or run `sudo bash scripts/setup-udev.sh` to install the udev rules
- The pedal connected by USB

## Install

Download the AppImage from the [releases page](https://github.com/rmsramos/multifx-editor/releases), then:

```bash
chmod +x MultiFX-Editor-*.AppImage
./MultiFX-Editor-*.AppImage
```

To show the app icon in your launcher and dock, integrate the AppImage with a tool such as Gear Lever or AppImageLauncher (they create the desktop entry for you).

## Build from source

```bash
npm install
npm run dev          # development (Electron + Vite)
npm run build:linux  # AppImage into release/
npm test             # test suite
```

## Protocol documentation

- [USB SysEx protocol](docs/protocol/usb-sysex.md)
- [USB SysEx: block write used by M-EFCS 3.10](docs/protocol/usb-sysex-mefcs-310.md)
- [Firmware update (OTA)](docs/protocol/ota-firmware.md)

The protocol was obtained by observing the MIDI traffic between the official app and the pedal, for interoperability purposes. We understand this kind of analysis to be permitted under Brazilian Law 9.609/98 art. 6 IV, EU Directive 2009/24/EC art. 6 and US DMCA §1201(f). No content from the official app, firmware or manual is reproduced in this repository. This is not legal advice.

## Contributing

Issues and pull requests are welcome. Changes must come with tests, and `npm test` must pass.

## License

[GPL-3.0-only](LICENSE)
