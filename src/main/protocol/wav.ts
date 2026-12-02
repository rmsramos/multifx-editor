/** WAV mínimo para IRs: lê PCM 16/24/32 bits ou float 32 (também WAVE_FORMAT_EXTENSIBLE) e grava 24 bits mono. */
export interface WavAudio {
  sampleRate: number
  /** Canal 1, de -1 a 1. */
  samples: Float32Array
}

export function parseWav(buf: Buffer): WavAudio {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') {
    throw new Error('Não é um arquivo WAV')
  }
  let format = 0, channels = 0, rate = 0, bits = 0
  let data: Buffer | null = null
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = buf.toString('latin1', o, o + 4), size = buf.readUInt32LE(o + 4), body = o + 8
    if (id === 'fmt ') {
      format = buf.readUInt16LE(body); channels = buf.readUInt16LE(body + 2); rate = buf.readUInt32LE(body + 4); bits = buf.readUInt16LE(body + 14)
      if (format === 0xfffe && size >= 26) format = buf.readUInt16LE(body + 24)
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(body + size, buf.length))
    }
    o = body + size + (size & 1)
  }
  const pcm = format === 1 && (bits === 16 || bits === 24 || bits === 32)
  const float = format === 3 && bits === 32
  if (!data || channels < 1 || rate < 8000 || (!pcm && !float)) throw new Error('Formato de WAV não suportado (use PCM 16/24/32 bits ou float 32)')
  const step = channels * (bits / 8), frames = Math.floor(data.length / step)
  if (frames === 0) throw new Error('O WAV não tem amostras')
  const samples = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const o = i * step
    samples[i] = float ? data.readFloatLE(o)
      : bits === 16 ? data.readInt16LE(o) / 32768
      : bits === 24 ? data.readIntLE(o, 3) / 8388608
      : data.readInt32LE(o) / 2147483648
  }
  return { sampleRate: rate, samples }
}

/** WAV PCM 24 bits mono. */
export function encodeWav24Mono(samples: ArrayLike<number>, sampleRate: number): Buffer {
  const n = samples.length, out = Buffer.alloc(44 + n * 3)
  out.write('RIFF', 0, 'latin1'); out.writeUInt32LE(36 + n * 3, 4); out.write('WAVE', 8, 'latin1')
  out.write('fmt ', 12, 'latin1'); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22)
  out.writeUInt32LE(sampleRate, 24); out.writeUInt32LE(sampleRate * 3, 28); out.writeUInt16LE(3, 32); out.writeUInt16LE(24, 34)
  out.write('data', 36, 'latin1'); out.writeUInt32LE(n * 3, 40)
  for (let i = 0; i < n; i++) out.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(samples[i] * 8388608))), 44 + i * 3, 3)
  return out
}
