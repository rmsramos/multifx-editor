import { detectPitch, PitchTracker } from './pitch'

/** 170 ms a 48 kHz: cabem vários períodos das cordas graves. */
const WINDOW_SIZE = 8192
const ANALYSIS_INTERVAL_MS = 66

/**
 * Entrada de áudio do pedal, pelo nome da placa dele. Na dúvida (nenhuma ou mais de uma),
 * devolve null: nunca abrir o microfone padrão, a webcam ou outra entrada.
 */
export function findPedalInput(devices: MediaDeviceInfo[], audioName: string): MediaDeviceInfo | null {
  if (!audioName) return null
  const matches = devices.filter((d) =>
    d.kind === 'audioinput' &&
    d.deviceId !== 'default' &&
    d.deviceId !== 'communications' &&
    d.label.includes(audioName) &&
    !/monitor/i.test(d.label)
  )
  return matches.length === 1 ? matches[0] : null
}

/**
 * Ouve o pedal e informa a frequência da nota (ou null) ~15 vezes por segundo. O som fica
 * só na memória. Devolve a função que encerra tudo. Abortar `signal` durante a abertura
 * cancela e fecha a entrada, mesmo que ela só chegue depois.
 */
export async function startTunerAudio(
  audioName: string,
  onPitch: (hz: number | null) => void,
  onEnded: () => void,
  signal: AbortSignal
): Promise<() => void> {
  signal.throwIfAborted()
  const input = findPedalInput(await navigator.mediaDevices.enumerateDevices(), audioName)
  signal.throwIfAborted()
  if (!input) throw new Error(`Entrada de áudio do pedal não encontrada ou ambígua: ${audioName}`)

  const stream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: {
      deviceId: { exact: input.deviceId },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  })
  let context: AudioContext | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    if (timer) clearInterval(timer)
    stream.getTracks().forEach((t) => t.stop())
    context?.close().catch((error) => console.error('Falha ao fechar o áudio do afinador:', error))
  }

  try {
    signal.throwIfAborted()
    const [track] = stream.getAudioTracks()
    if (!track?.label.includes(audioName)) throw new Error('A entrada de áudio aberta não é a do pedal')
    track.addEventListener('ended', onEnded) // só quando a entrada some; stop() não dispara 'ended'

    context = new AudioContext()
    await context.resume()
    signal.throwIfAborted()
    const analyser = context.createAnalyser()
    analyser.fftSize = WINDOW_SIZE
    context.createMediaStreamSource(stream).connect(analyser) // sem ligar na saída: nada é reproduzido

    const { sampleRate } = context
    const samples = new Float32Array(WINDOW_SIZE)
    const tracker = new PitchTracker()
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      onPitch(tracker.push(detectPitch(samples, sampleRate), performance.now()))
    }, ANALYSIS_INTERVAL_MS)
    return stop
  } catch (error) {
    stop()
    throw error
  }
}
