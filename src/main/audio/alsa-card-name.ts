import fs from 'fs/promises'

/** Nome da placa ALSA dona da porta MIDI (`hw:5,0,0` é a placa 5), ou null se não houver. */
export function parseAlsaCardName(cards: string, port: string): string | null {
  const card = port.match(/^hw:(\d+),/)?.[1]
  if (!card) return null
  const line = cards.match(new RegExp(`^\\s*${card} \\[[^\\]]*\\]:\\s*\\S+ - (.+)$`, 'm'))
  return line ? line[1].trim() : null
}

/** MIDI e áudio do pedal são a mesma placa USB: a porta conectada diz qual é a entrada de áudio dele. */
export async function readAlsaCardName(port: string): Promise<string | null> {
  return parseAlsaCardName(await fs.readFile('/proc/asound/cards', 'utf-8'), port)
}
