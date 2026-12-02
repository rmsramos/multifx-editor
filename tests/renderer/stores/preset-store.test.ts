import { describe, it, expect, beforeEach } from 'vitest'
import { usePresetStore } from '@renderer/stores/preset-store'
import type { PedalStatus } from '@shared/types/device'

// Snapshot pristino capturado no carregamento do módulo, antes de qualquer teste
// mutar o store. `setState(initial, true)` restaura o estado inteiro entre testes.
const initial = usePresetStore.getState()
const status = (over: Partial<PedalStatus> = {}): PedalStatus =>
  ({ bankIndex: 0, slotIndex: 0, mode: 'normal', bypass: false, ...over })

// App em uso: presets já carregados e posição do pedal conhecida. Os testes de abertura
// partem do estado inicial puro (`initial`).
beforeEach(() => usePresetStore.setState({ ...initial, flashLoaded: true, pedalSlotUnknown: false }, true))

describe('preset-store: sync e toast', () => {
  it('setSyncState atualiza o estado', () => {
    usePresetStore.getState().setSyncState('applying')
    expect(usePresetStore.getState().syncState).toBe('applying')
  })

  it('showToast/clearToast controlam a mensagem', () => {
    usePresetStore.getState().showToast('Sem ACK ao escrever')
    expect(usePresetStore.getState().toastMessage).toBe('Sem ACK ao escrever')
    usePresetStore.getState().clearToast()
    expect(usePresetStore.getState().toastMessage).toBeNull()
  })
})

describe('discardCurrentEdits', () => {
  it('restaura a baseline do slot atual e limpa o dirty', () => {
    const s = usePresetStore.getState()
    s.updateAmp({ gain: 99 })                          // edita 1A (baseline gain = 64)
    expect(usePresetStore.getState().currentPreset.amp.gain).toBe(99)
    expect(usePresetStore.getState().isCurrentDirty).toBe(true)
    usePresetStore.getState().discardCurrentEdits()
    const after = usePresetStore.getState()
    expect(after.currentPreset.amp.gain).toBe(64)      // voltou à baseline
    expect(after.isCurrentDirty).toBe(false)
    expect(after.dirtyIndices.has(0)).toBe(false)
  })

  it('é no-op quando o slot atual não está modificado', () => {
    const before = usePresetStore.getState().presets
    usePresetStore.getState().discardCurrentEdits()
    expect(usePresetStore.getState().presets).toBe(before) // nenhuma mutação
  })

  it('descarta só o slot atual, preservando o dirty de outros slots', () => {
    const s = usePresetStore.getState()
    s.updateAmp({ gain: 99 })                          // 1A dirty
    s.setSlot('B'); s.updateAmp({ gain: 88 })          // 1B dirty
    s.setSlot('A')                                     // volta a 1A
    usePresetStore.getState().discardCurrentEdits()    // descarta só 1A
    const after = usePresetStore.getState()
    expect(after.dirtyIndices.has(0)).toBe(false)      // 1A limpo
    expect(after.dirtyIndices.has(1)).toBe(true)       // 1B ainda sujo
  })

  it('após salvar, o descarte volta à versão salva (não à de fábrica)', () => {
    const s = usePresetStore.getState()
    s.updateAmp({ gain: 99 })
    s.markSlotSaved(0)                                 // 99 vira a nova baseline
    s.updateAmp({ gain: 30 })                          // edita de novo
    usePresetStore.getState().discardCurrentEdits()
    expect(usePresetStore.getState().currentPreset.amp.gain).toBe(99) // versão salva, não 64
  })
})

describe('syncFromPedal', () => {
  it('troca banco/slot local e descarta o dirty do slot que entrou', () => {
    const s = usePresetStore.getState()
    s.setBank(2); s.setSlot('B')                      // usuário está em 2B
    s.updateAmp({ gain: 99 })                          // edição pendente em 2B...
    s.setBank(1); s.setSlot('A')                       // ...e volta para 1A
    usePresetStore.getState().syncFromPedal(status({ bankIndex: 1, slotIndex: 1 })) // pé foi para 2B
    const after = usePresetStore.getState()
    expect(after.currentBank).toBe(2)
    expect(after.currentSlot).toBe('B')
    expect(after.dirtyIndices.has(5)).toBe(false)      // 2B (idx 5): dirty descartado
    expect(after.awaitingPedalBaseline).toBe(true)     // próxima leitura live é baseline
  })

  it('estado igual é no-op estrito (nenhuma mutação)', () => {
    const before = usePresetStore.getState()
    before.syncFromPedal(status())                     // 1A normal = estado inicial
    expect(usePresetStore.getState().presets).toBe(before.presets)
  })

  it('bypass do pedal liga o indicador sem tocar banco/slot', () => {
    usePresetStore.getState().syncFromPedal(status({ slotIndex: null, mode: null, bypass: true }))
    const after = usePresetStore.getState()
    expect(after.bypass).toBe(true)
    expect(after.currentBank).toBe(1)
  })

  it('respeita a janela de mute (pós-ação da UI)', () => {
    usePresetStore.getState().mutePedalSync(1500)
    usePresetStore.getState().syncFromPedal(status({ bankIndex: 3, slotIndex: 2 }))
    expect(usePresetStore.getState().currentBank).toBe(1) // ignorado
  })
})

describe('syncLivePreset', () => {
  it('knob físico: substitui valores e marca dirty', () => {
    const preset = { ...usePresetStore.getState().currentPreset, amp: { ...usePresetStore.getState().currentPreset.amp, gain: 42 } }
    usePresetStore.getState().syncLivePreset(preset)
    const after = usePresetStore.getState()
    expect(after.currentPreset.amp.gain).toBe(42)
    expect(after.isCurrentDirty).toBe(true)
  })

  it('baseline pós-troca: substitui SEM marcar dirty e limpa a flag', () => {
    usePresetStore.setState({ awaitingPedalBaseline: true })
    const preset = { ...usePresetStore.getState().currentPreset, amp: { ...usePresetStore.getState().currentPreset.amp, gain: 7 } }
    usePresetStore.getState().syncLivePreset(preset)
    const after = usePresetStore.getState()
    expect(after.currentPreset.amp.gain).toBe(7)
    expect(after.isCurrentDirty).toBe(false)
    expect(after.awaitingPedalBaseline).toBe(false)
  })

  it('conteúdo equivalente é no-op (cores comparadas módulo LSB)', () => {
    const cur = usePresetStore.getState().currentPreset
    const echoed = { ...cur, color: { r: cur.color.r & 0xfe, g: cur.color.g & 0xfe, b: cur.color.b & 0xfe } }
    const before = usePresetStore.getState().presets
    usePresetStore.getState().syncLivePreset(echoed)
    expect(usePresetStore.getState().presets).toBe(before)
    expect(usePresetStore.getState().isCurrentDirty).toBe(false)
  })

  it('descarta leitura de slot que não é o atual (evento velho em trânsito)', () => {
    const stale = { ...usePresetStore.getState().currentPreset, bank: 9, slot: 'D' as const, irCab: 5 }
    usePresetStore.getState().syncLivePreset(stale)
    expect(usePresetStore.getState().currentPreset.irCab).not.toBe(5)
  })

  it('descarta com applyPending (estado da UI é mais novo que a leitura)', () => {
    usePresetStore.setState({ applyPending: true })
    const preset = { ...usePresetStore.getState().currentPreset, noiseGate: 88 }
    usePresetStore.getState().syncLivePreset(preset)
    expect(usePresetStore.getState().currentPreset.noiseGate).not.toBe(88)
  })

  it('equivalência é independente da ordem de chaves (shape do decodePreset vs shape do store)', () => {
    // decodePreset (main/protocol/preset-codec.ts) monta o objeto na ordem
    // bank, slot, noiseGate, reverb, delay, mod, amp, irCab, color — diferente
    // da ordem usada por createDefaultPreset/updates no store. Um "eco" do pedal
    // com os MESMOS valores mas nessa ordem de chaves não pode ser tratado como
    // mudança (regressão: JSON.stringify de objetos com ordens diferentes gera
    // strings diferentes mesmo com conteúdo idêntico).
    const cur = usePresetStore.getState().currentPreset
    const echo = {
      bank: cur.bank,
      slot: cur.slot,
      noiseGate: cur.noiseGate,
      reverb: { enabled: cur.reverb.enabled, mix: cur.reverb.mix, decay: cur.reverb.decay },
      delay: { enabled: cur.delay.enabled, time: cur.delay.time, mix: cur.delay.mix },
      mod: { enabled: cur.mod.enabled, fx: cur.mod.fx, speed: cur.mod.speed },
      amp: {
        enabled: cur.amp.enabled,
        type: cur.amp.type,
        gain: cur.amp.gain,
        treble: cur.amp.treble,
        middle: cur.amp.middle,
        bass: cur.amp.bass,
        volume: cur.amp.volume,
      },
      irCab: cur.irCab,
      color: { r: cur.color.r & 0xfe, g: cur.color.g & 0xfe, b: cur.color.b & 0xfe },
    }
    const beforePresets = usePresetStore.getState().presets
    const beforePreset = usePresetStore.getState().currentPreset
    usePresetStore.getState().syncLivePreset(echo)
    const after = usePresetStore.getState()
    expect(after.presets).toBe(beforePresets)
    expect(after.currentPreset).toBe(beforePreset)
    expect(after.isCurrentDirty).toBe(false)
  })
})

describe('setBank/setSlot desarmam awaitingPedalBaseline', () => {
  it('troca de slot pela UI após troca via pedal descarma a baseline; a leitura live seguinte marca dirty', () => {
    // Pé troca para 2B: arma a baseline (leitura live seguinte seria tratada como não-dirty).
    usePresetStore.getState().syncFromPedal(status({ bankIndex: 1, slotIndex: 1 }))
    expect(usePresetStore.getState().awaitingPedalBaseline).toBe(true)

    // Usuário troca para 2C pela UI antes da leitura live chegar: o guard de
    // bank/slot em syncLivePreset descartaria essa leitura em trânsito, então a
    // flag não pode sobreviver — senão engoliria a PRÓXIMA leitura (knob físico).
    usePresetStore.getState().setSlot('C')
    expect(usePresetStore.getState().awaitingPedalBaseline).toBe(false)

    const cur = usePresetStore.getState().currentPreset // 2C
    const preset = { ...cur, amp: { ...cur.amp, gain: 111 } }
    usePresetStore.getState().syncLivePreset(preset)
    const after = usePresetStore.getState()
    expect(after.currentPreset.amp.gain).toBe(111)
    expect(after.isCurrentDirty).toBe(true)
  })
})

describe('origem do dirty: pedal × UI', () => {
  const withGain = (gain: number) => {
    const p = usePresetStore.getState().currentPreset
    return { ...p, amp: { ...p.amp, gain } }
  }

  it('mudança vinda do pedal marca o slot em pedalDirtyIndices', () => {
    usePresetStore.getState().syncLivePreset(withGain(42))
    const s = usePresetStore.getState()
    expect(s.dirtyIndices.has(0)).toBe(true)
    expect(s.pedalDirtyIndices.has(0)).toBe(true)
  })

  it('edição na UI depois tira a origem pedal (vira "modificado")', () => {
    usePresetStore.getState().syncLivePreset(withGain(42))
    usePresetStore.getState().updateAmp({ gain: 10 })
    expect(usePresetStore.getState().pedalDirtyIndices.has(0)).toBe(false)
    expect(usePresetStore.getState().dirtyIndices.has(0)).toBe(true)
  })

  it('slot já editado na UI continua "modificado" mesmo se o pedal mudar algo', () => {
    usePresetStore.getState().updateAmp({ gain: 10 })
    usePresetStore.getState().syncLivePreset(withGain(55))
    expect(usePresetStore.getState().pedalDirtyIndices.has(0)).toBe(false)
  })

  it('descartar e salvar limpam a origem pedal', () => {
    usePresetStore.getState().syncLivePreset(withGain(42))
    usePresetStore.getState().discardCurrentEdits()
    expect(usePresetStore.getState().pedalDirtyIndices.has(0)).toBe(false)
    usePresetStore.getState().syncLivePreset(withGain(43))
    usePresetStore.getState().markSlotSaved(0)
    expect(usePresetStore.getState().pedalDirtyIndices.has(0)).toBe(false)
  })
})

describe('leitura transitória durante a troca não deixa o slot sujo', () => {
  it('pedal diverge e depois volta a bater com o salvo → slot limpo', () => {
    const saved = usePresetStore.getState().currentPreset
    usePresetStore.getState().syncLivePreset({ ...saved, amp: { ...saved.amp, gain: 3 } }) // buffer no meio da carga
    expect(usePresetStore.getState().isCurrentDirty).toBe(true)
    usePresetStore.getState().syncLivePreset(saved) // leitura seguinte, correta
    const s = usePresetStore.getState()
    expect(s.isCurrentDirty).toBe(false)
    expect(s.dirtyIndices.has(0)).toBe(false)
    expect(s.pedalDirtyIndices.has(0)).toBe(false)
    expect(s.currentPreset.amp.gain).toBe(saved.amp.gain)
  })

  it('edição da UI ainda não aplicada NÃO é apagada por leitura igual ao salvo', () => {
    const saved = usePresetStore.getState().currentPreset
    usePresetStore.getState().updateAmp({ gain: 10 })
    usePresetStore.getState().syncLivePreset(saved)
    expect(usePresetStore.getState().isCurrentDirty).toBe(true)
  })
})

describe('cor do buffer ao vivo: 8 bits (troca) e 7 bits (eco da escrita)', () => {
  const withColor = (r: number, g: number, b: number) => ({ ...usePresetStore.getState().currentPreset, color: { r, g, b } })

  it('cor de 8 bits igual à salva (troca de preset) não suja o slot', () => {
    usePresetStore.setState({ currentPreset: withColor(255, 170, 255) })
    usePresetStore.getState().syncLivePreset(withColor(255, 170, 255))
    expect(usePresetStore.getState().isCurrentDirty).toBe(false)
  })

  it('eco em 7 bits da nossa escrita (value>>1) não suja o slot', () => {
    usePresetStore.setState({ currentPreset: withColor(255, 170, 255) })
    usePresetStore.getState().syncLivePreset(withColor(127, 85, 127))
    expect(usePresetStore.getState().isCurrentDirty).toBe(false)
  })

  it('cor realmente diferente suja o slot', () => {
    usePresetStore.setState({ currentPreset: withColor(255, 170, 255) })
    usePresetStore.getState().syncLivePreset(withColor(10, 200, 30))
    expect(usePresetStore.getState().isCurrentDirty).toBe(true)
  })
})


describe('abertura do app com ajustes não salvos no pedal', () => {
  const at9D = status({ bankIndex: 8, slotIndex: 3 })
  // Estado de abertura: nada lido do pedal ainda (o store sempre começa em 1A).
  const start = () => {
    usePresetStore.setState(initial, true)
    const flash = usePresetStore.getState().presets.map((p) => ({ ...p, amp: { ...p.amp, gain: 93 } }))
    const live = { ...flash[35], amp: { ...flash[35].amp, gain: 90 } }
    usePresetStore.getState().setConnectionStatus('connected')
    return { flash, live }
  }

  it('flash → status → live: o ajuste aparece como diferença e o Descartar volta ao salvo', () => {
    const { flash, live } = start()
    usePresetStore.getState().setAllPresets(flash)
    usePresetStore.getState().syncFromPedal(at9D)
    usePresetStore.getState().syncLivePreset(live)
    const s = usePresetStore.getState()
    expect(s.currentPreset.amp.gain).toBe(90)
    expect(s.savedPresets[35].amp.gain).toBe(93)
    expect(s.pedalDirtyIndices.has(35)).toBe(true)
    s.discardCurrentEdits()
    expect(usePresetStore.getState().currentPreset.amp.gain).toBe(93)
  })

  it('status → flash → live: mesmo resultado quando o status chega antes da carga', () => {
    const { flash, live } = start()
    usePresetStore.getState().syncFromPedal(at9D)
    usePresetStore.getState().setAllPresets(flash)
    usePresetStore.getState().syncLivePreset(live)
    expect(usePresetStore.getState().savedPresets[35].amp.gain).toBe(93)
    expect(usePresetStore.getState().pedalDirtyIndices.has(35)).toBe(true)
  })

  it('live antes da carga não suja nada (senão a carga da flash seria pulada)', () => {
    const { live } = start()
    usePresetStore.getState().syncFromPedal(at9D)
    usePresetStore.getState().syncLivePreset(live)
    expect(usePresetStore.getState().currentPreset.amp.gain).toBe(90)
    expect(usePresetStore.getState().isDirty).toBe(false)
  })

  it('troca no pé depois da abertura continua adotando o que veio da flash', () => {
    const { flash } = start()
    usePresetStore.getState().setAllPresets(flash)
    usePresetStore.getState().syncFromPedal(at9D)
    usePresetStore.getState().syncFromPedal(status({ bankIndex: 8, slotIndex: 2 }))
    usePresetStore.getState().syncLivePreset({ ...flash[34], amp: { ...flash[34].amp, gain: 70 } })
    expect(usePresetStore.getState().savedPresets[34].amp.gain).toBe(70)
    expect(usePresetStore.getState().isDirty).toBe(false)
  })

  it('reconexão: o primeiro status volta a não ser tratado como troca no pé', () => {
    const { flash, live } = start()
    usePresetStore.getState().setAllPresets(flash)
    usePresetStore.getState().syncFromPedal(status())
    usePresetStore.getState().setConnectionStatus('disconnected')
    usePresetStore.getState().setConnectionStatus('connected')
    usePresetStore.getState().syncFromPedal(at9D)
    usePresetStore.getState().syncLivePreset(live)
    expect(usePresetStore.getState().savedPresets[35].amp.gain).toBe(93)
    expect(usePresetStore.getState().pedalDirtyIndices.has(35)).toBe(true)
  })
})

describe('salvar em outro preset e trocar de lugar', () => {
  const withGain = (index: number, gain: number) => {
    const p = usePresetStore.getState().presets[index]
    return { ...p, amp: { ...p.amp, gain } }
  }

  it('applySavedTo: o destino passa a ter o preset salvo; a origem volta ao salvo, sem ajustes', () => {
    const s = usePresetStore.getState()
    s.updateAmp({ gain: 99 }) // ajuste não salvo no 1A
    usePresetStore.setState({ dirtyIndices: new Set([0, 7]), pedalDirtyIndices: new Set([7]), isDirty: true })
    usePresetStore.getState().applySavedTo(7, { ...usePresetStore.getState().currentPreset, bank: 1, slot: 'A' })
    const st = usePresetStore.getState()
    expect(st.presets[7]).toMatchObject({ bank: 2, slot: 'D', amp: { gain: 99 } })
    expect(st.savedPresets[7]).toBe(st.presets[7])
    expect(st.presets[0].amp.gain).toBe(64) // origem com o salvo
    expect(st.currentPreset.amp.gain).toBe(64)
    expect([...st.dirtyIndices]).toEqual([])
    expect([...st.pedalDirtyIndices]).toEqual([])
    expect(st.isDirty).toBe(false)
  })

  it('applySavedTo mantém ajustes de outros presets', () => {
    usePresetStore.setState({ dirtyIndices: new Set([12]), isDirty: true })
    usePresetStore.getState().applySavedTo(7, usePresetStore.getState().currentPreset)
    expect([...usePresetStore.getState().dirtyIndices]).toEqual([12])
    expect(usePresetStore.getState().isDirty).toBe(true)
  })

  it('applySwap: os dois slots recebem o novo conteúdo salvo, sem ajustes', () => {
    usePresetStore.setState({ dirtyIndices: new Set([0, 9, 30]), isDirty: true })
    usePresetStore.getState().applySwap(0, withGain(9, 11), 9, withGain(0, 22))
    const st = usePresetStore.getState()
    expect(st.presets[0]).toMatchObject({ bank: 1, slot: 'A', amp: { gain: 11 } })
    expect(st.presets[9]).toMatchObject({ bank: 3, slot: 'B', amp: { gain: 22 } })
    expect(st.savedPresets[0]).toBe(st.presets[0])
    expect(st.currentPreset).toBe(st.presets[0])
    expect([...st.dirtyIndices]).toEqual([30])
  })
})
