#!/bin/bash
# Optional udev rule to access the M-VAVE Tank G without sudo on Linux.
# MultiFX Editor talks to the pedal through ALSA rawmidi (amidi). This rule grants
# access to the pedal's ALSA MIDI device nodes (/dev/snd/midiC*D*); it is only
# needed if your user is not in the "audio" group.
# Run: sudo bash scripts/setup-udev.sh

# M-VAVE Tank G USB IDs (vendor:product). The ID depends on the factory firmware:
#   4c4a:c755  "USB Composite Device" (seen on firmware 96)
#   3654:7756  "TANK-Gv2"             (seen on firmware 99)
USB_IDS="4c4a:c755 3654:7756"

for id in $USB_IDS; do
  echo "SUBSYSTEM==\"sound\", ATTRS{idVendor}==\"${id%%:*}\", ATTRS{idProduct}==\"${id##*:}\", MODE=\"0666\""
done | sudo tee /etc/udev/rules.d/99-multifx-editor.rules
sudo udevadm control --reload-rules
sudo udevadm trigger

echo "udev rule installed. Reconnect the pedal."
