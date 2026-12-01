import { describe, it, expect } from 'vitest'
import { parseAlsaCardName } from '@main/audio/alsa-card-name'

const CARDS = ` 0 [PCH            ]: HDA-Intel - HDA Intel PCH
                      HDA Intel PCH at 0x4010310000 irq 137
 4 [Webcam         ]: USB-Audio - C922 Pro Stream Webcam
                      C922 Pro Stream Webcam at usb-0000:00:14.0-4.4, high speed
 5 [TANKGv2        ]: USB-Audio - TANK-Gv2
                      Jieli Technology TANK-Gv2 at usb-0000:00:14.0-6, full speed
15 [Device         ]: USB-Audio - USB Composite Device
                      Jieli Technology USB Composite Device at usb-0000:00:14.0-7, full speed
`

describe('parseAlsaCardName', () => {
  it('devolve o nome da placa que tem a porta MIDI conectada', () => {
    expect(parseAlsaCardName(CARDS, 'hw:5,0,0')).toBe('TANK-Gv2')
    expect(parseAlsaCardName(CARDS, 'hw:15,0')).toBe('USB Composite Device')
  })

  it('não cai em outra placa quando a porta é desconhecida', () => {
    expect(parseAlsaCardName(CARDS, 'hw:1,0,0')).toBeNull()
    expect(parseAlsaCardName(CARDS, 'default')).toBeNull()
  })
})
