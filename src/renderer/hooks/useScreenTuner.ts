import { useCallback, useEffect, useRef, useState } from 'react'
import { PRESET_SLOTS } from '@shared/constants'
import { startTunerAudio } from '../audio/tunerAudio'
import { usePresetStore } from '../stores/preset-store'
import { tr } from '../i18n'

/** Depois de mexer no pedal, ignora leituras que ainda mostrem o estado anterior. */
const SYNC_MUTE_MS = 1500

interface Session {
  abort: AbortController
  stopAudio: (() => void) | null
}

/**
 * Afinador na tela. Abrir: o main liga o bypass e só depois o áudio é aberto. Fechar: o
 * áudio para, o main restaura o pedal e os ajustes não salvos são reaplicados (sair do
 * bypass recarrega o preset salvo).
 */
export function useScreenTuner(reapplyIfDirty: () => void) {
  const phase = usePresetStore((s) => s.screenTuner)
  const [pitch, setPitch] = useState<number | null>(null)
  const session = useRef<Session | null>(null)

  const stopAudio = useCallback(() => {
    const current = session.current
    session.current = null
    current?.abort.abort()
    current?.stopAudio?.()
    setPitch(null)
  }, [])

  const close = useCallback(async () => {
    const { screenTuner, setScreenTuner, showToast } = usePresetStore.getState()
    if (!session.current || screenTuner === 'closing') return
    setScreenTuner('closing')
    stopAudio()
    try {
      usePresetStore.getState().mutePedalSync(SYNC_MUTE_MS)
      const bypassTurnedOff = await window.tankGApi.screenTuner.close()
      usePresetStore.getState().mutePedalSync(SYNC_MUTE_MS)
      if (bypassTurnedOff) {
        usePresetStore.getState().setBypass(false)
        reapplyIfDirty()
      }
    } catch (error) {
      // O pedal pode ter ficado em bypass: o aviso do editor travado oferece a saída.
      console.error('Falha ao restaurar o pedal após o afinador:', error)
      showToast(tr('toast.screenTunerCloseFailed'))
    } finally {
      setScreenTuner('closed')
    }
  }, [reapplyIfDirty, stopAudio])

  // O bypass acabou por fora (troca de preset, footswitch) ou o pedal desconectou:
  // encerra sem desfazer o que o usuário fez.
  const abandonIfEnded = useCallback(() => {
    const { bypass, connectionStatus, setScreenTuner } = usePresetStore.getState()
    if (!session.current || (bypass && connectionStatus === 'connected')) return
    stopAudio()
    setScreenTuner('closed')
    window.tankGApi.screenTuner.abandon().catch((error) => console.error('Falha ao encerrar o afinador:', error))
  }, [stopAudio])

  const open = useCallback(async () => {
    const { screenTuner, currentBank, currentSlot, setScreenTuner, showToast } = usePresetStore.getState()
    if (screenTuner !== 'closed') return
    setScreenTuner('opening')

    let audioName: string
    try {
      usePresetStore.getState().mutePedalSync(SYNC_MUTE_MS)
      const index = (currentBank - 1) * 4 + PRESET_SLOTS.indexOf(currentSlot)
      audioName = (await window.tankGApi.screenTuner.open(index)).audioName
    } catch (error) {
      console.error('Falha ao abrir o afinador na tela:', error)
      showToast(tr('toast.screenTunerOpenFailed'))
      setScreenTuner('closed')
      return
    }

    usePresetStore.getState().mutePedalSync(SYNC_MUTE_MS)
    usePresetStore.getState().setBypass(true)
    const current: Session = { abort: new AbortController(), stopAudio: null }
    session.current = current
    abandonIfEnded() // desconectou enquanto o bypass era ligado
    if (session.current !== current) return

    const onAudioEnded = () => {
      if (session.current !== current) return
      showToast(tr('toast.screenTunerAudioFailed'))
      void close()
    }
    try {
      const stop = await startTunerAudio(audioName, setPitch, onAudioEnded, current.abort.signal)
      if (session.current !== current) return stop()
      current.stopAudio = stop
      setScreenTuner('open')
    } catch (error) {
      if (session.current !== current) return // fechado durante a abertura: não é erro
      console.error('Falha ao abrir o áudio do pedal:', error)
      showToast(tr('toast.screenTunerAudioFailed'))
      await close()
    }
  }, [abandonIfEnded, close])

  useEffect(() => usePresetStore.subscribe(abandonIfEnded), [abandonIfEnded])
  useEffect(() => stopAudio, [stopAudio])

  return { phase, pitch, open, close }
}
