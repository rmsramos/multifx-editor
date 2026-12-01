import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { findPedalInput, startTunerAudio } from '@renderer/audio/tunerAudio'

const device = (deviceId: string, label: string, kind = 'audioinput') => ({ deviceId, label, kind }) as MediaDeviceInfo
const PEDAL = device('pedal-id', 'TANK-Gv2 Estéreo analógico')
const OTHERS = [
  device('default', 'Default'),
  device('webcam-id', 'C922 Pro Stream Webcam Estéreo digital (IEC958)'),
  device('headset-id', 'Morcego Pro Wireless Mono'),
]

describe('findPedalInput', () => {
  it('acha só a entrada do pedal', () => {
    expect(findPedalInput([...OTHERS, PEDAL], 'TANK-Gv2')).toBe(PEDAL)
  })

  it('ignora default, communications, monitor e saídas com o nome do pedal', () => {
    const devices = [
      device('default', 'Default - TANK-Gv2'),
      device('communications', 'TANK-Gv2'),
      device('monitor-id', 'Monitor of TANK-Gv2 Estéreo analógico'),
      device('out-id', 'TANK-Gv2 Estéreo analógico', 'audiooutput'),
    ]
    expect(findPedalInput(devices, 'TANK-Gv2')).toBeNull()
    expect(findPedalInput([...devices, PEDAL], 'TANK-Gv2')).toBe(PEDAL)
  })

  it('na dúvida não escolhe: nenhuma, mais de uma, ou nome vazio', () => {
    expect(findPedalInput(OTHERS, 'TANK-Gv2')).toBeNull()
    expect(findPedalInput([PEDAL, device('outro', 'TANK-Gv2 Mono')], 'TANK-Gv2')).toBeNull()
    expect(findPedalInput([PEDAL], '')).toBeNull()
  })
})

describe('startTunerAudio', () => {
  const track = { label: PEDAL.label, stop: vi.fn(), addEventListener: vi.fn() }
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
  const enumerateDevices = vi.fn()
  const getUserMedia = vi.fn()
  const closeContext = vi.fn().mockResolvedValue(undefined)
  let signalHz = 110

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    track.label = PEDAL.label
    signalHz = 110
    enumerateDevices.mockResolvedValue([...OTHERS, PEDAL])
    getUserMedia.mockResolvedValue(stream)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices, getUserMedia } })
    vi.stubGlobal('AudioContext', class {
      sampleRate = 48000
      state = 'running'
      resume = vi.fn().mockResolvedValue(undefined)
      close = closeContext
      createMediaStreamSource = () => ({ connect: vi.fn() })
      createAnalyser = () => ({
        fftSize: 2048,
        getFloatTimeDomainData: (x: Float32Array) => {
          for (let i = 0; i < x.length; i++) x[i] = 0.05 * Math.sin((2 * Math.PI * signalHz * i) / 48000)
        },
      })
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('abre exatamente a entrada do pedal, sem processamento e sem vídeo, e informa a nota', async () => {
    const onPitch = vi.fn()
    const stop = await startTunerAudio('TANK-Gv2', onPitch, vi.fn(), new AbortController().signal)
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
      video: false,
      audio: {
        deviceId: { exact: 'pedal-id' },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    vi.advanceTimersByTime(200)
    expect(onPitch.mock.lastCall![0]).toBeCloseTo(110, 1)
    stop()
  })

  it.each([
    ['nenhuma', OTHERS],
    ['duas', [PEDAL, device('outro', 'TANK-Gv2 Mono')]],
  ])('com %s entrada(s) do pedal, não abre nada', async (_label, devices) => {
    enumerateDevices.mockResolvedValue(devices)
    await expect(startTunerAudio('TANK-Gv2', vi.fn(), vi.fn(), new AbortController().signal)).rejects.toThrow()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('se a entrada aberta não for a do pedal, para e dá erro', async () => {
    track.label = 'C922 Pro Stream Webcam'
    await expect(startTunerAudio('TANK-Gv2', vi.fn(), vi.fn(), new AbortController().signal)).rejects.toThrow()
    expect(track.stop).toHaveBeenCalledOnce()
  })

  it('cancelar antes de listar as entradas não abre nenhuma', async () => {
    const abort = new AbortController()
    abort.abort()
    await expect(startTunerAudio('TANK-Gv2', vi.fn(), vi.fn(), abort.signal)).rejects.toThrow()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('cancelar durante a abertura para a entrada que chegar depois', async () => {
    const abort = new AbortController()
    getUserMedia.mockImplementation(async () => { abort.abort(); return stream })
    await expect(startTunerAudio('TANK-Gv2', vi.fn(), vi.fn(), abort.signal)).rejects.toThrow()
    expect(track.stop).toHaveBeenCalledOnce()
  })

  it('parar encerra a entrada, o contexto e as análises (e pode ser chamado de novo)', async () => {
    const onPitch = vi.fn()
    const stop = await startTunerAudio('TANK-Gv2', onPitch, vi.fn(), new AbortController().signal)
    stop()
    stop()
    expect(track.stop).toHaveBeenCalledOnce()
    expect(closeContext).toHaveBeenCalledOnce()
    onPitch.mockClear()
    vi.advanceTimersByTime(500)
    expect(onPitch).not.toHaveBeenCalled()
  })

  it('avisa quando a entrada some (cabo desconectado)', async () => {
    const onEnded = vi.fn()
    const stop = await startTunerAudio('TANK-Gv2', vi.fn(), onEnded, new AbortController().signal)
    expect(track.addEventListener).toHaveBeenCalledWith('ended', onEnded)
    stop()
  })
})
