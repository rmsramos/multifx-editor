import { useEffect, useRef } from 'react'
import { noteFromFrequency, standardStringIndex, type Note } from '../audio/pitch'
import type { ScreenTunerPhase } from '../stores/preset-store'
import { useTranslation } from '../i18n'

interface TunerPanelProps {
  phase: Exclude<ScreenTunerPhase, 'closed'>
  /** Frequência da nota tocada, em Hz; null sem nota. */
  pitch: number | null
  onClose: () => void
}

const IN_TUNE_CENTS = 3
const LAMPS_PER_SIDE = 10
const CENTS_PER_LAMP = 5

/** Afinação padrão, da 6ª à 1ª corda; a espessura da linha (px) lembra a da corda. */
const STRINGS = [
  { name: 'E', width: 6 },
  { name: 'A', width: 5 },
  { name: 'D', width: 4 },
  { name: 'G', width: 3 },
  { name: 'B', width: 2 },
  { name: 'E', width: 1.5 },
]

type LampState = 'off' | 'lit' | 'in-tune'

const LAMP_STYLES: Record<LampState, string> = {
  off: 'bg-tank-border',
  lit: 'bg-tank-warn shadow-[0_0_14px] shadow-tank-warn/45',
  'in-tune': 'bg-tank-ok shadow-[0_0_14px] shadow-tank-ok/40',
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** Luzes de um lado da nota: acendem do centro para fora, uma a cada 5 cents de desvio. */
function Lamps({ side, cents }: { side: 'flat' | 'sharp'; cents: number | null }) {
  const inTune = cents !== null && Math.abs(cents) <= IN_TUNE_CENTS
  const onThisSide = cents !== null && (side === 'flat' ? cents < 0 : cents > 0)
  const count = onThisSide ? Math.ceil(Math.abs(cents) / CENTS_PER_LAMP) : 0
  return (
    <div data-side={side} aria-hidden="true" className="flex h-[150px] items-center justify-between">
      {Array.from({ length: LAMPS_PER_SIDE }, (_, i) => {
        const distance = side === 'flat' ? LAMPS_PER_SIDE - i : i + 1 // 1 = ao lado da nota
        const state: LampState = inTune ? 'in-tune' : distance <= count ? 'lit' : 'off'
        return (
          <span
            key={i}
            data-lamp={state}
            className={`w-3.5 rounded-full transition-colors duration-75 motion-reduce:transition-none ${LAMP_STYLES[state]}`}
            style={{ height: 34 + distance * 11 }}
          />
        )
      })}
    </div>
  )
}

/** Letra grande; sustenido e oitava ficam empilhados ao lado, para não invadir as luzes. */
function NoteName({ note, inTune }: { note: Note | null; inTune: boolean }) {
  return (
    <p
      data-testid="tuner-note"
      className={`flex h-[150px] items-center justify-center font-display text-[170px] font-bold leading-none transition-colors duration-100 motion-reduce:transition-none ${
        inTune ? 'text-tank-ok' : 'text-tank-text'
      }`}
    >
      {note ? (
        <>
          <span>{note.name[0]}</span>
          <span className="ml-1 flex h-[118px] flex-col justify-between text-[54px] font-semibold">
            <span className="h-[54px]">{note.name.endsWith('#') ? '♯' : ''}</span>
            <span className="text-tank-muted">{note.octave}</span>
          </span>
        </>
      ) : (
        <span aria-hidden="true" className="h-2 w-16 rounded-full bg-tank-border" />
      )}
    </p>
  )
}

/** Afinador na tela: janela sobre o editor (travado e escurecido) nos modos Painel e Rig. */
export default function TunerPanel({ phase, pitch, onClose }: TunerPanelProps) {
  const { t, locale } = useTranslation()
  const closeRef = useRef<HTMLButtonElement>(null)
  const ready = phase === 'open'
  const note = ready && pitch !== null ? noteFromFrequency(pitch) : null
  const inTune = note !== null && Math.abs(note.cents) <= IN_TUNE_CENTS
  const activeString = note ? standardStringIndex(note) : -1

  // O botão só aceita foco depois que a abertura termina.
  useEffect(() => {
    if (ready) closeRef.current?.focus()
  }, [ready])

  useEffect(() => {
    if (!ready) return
    const onKeyDown = (e: KeyboardEvent) => {
      // Com o mapa de presets aberto, Esc fecha só o mapa.
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) onClose()
    }
    // Na captura: roda antes de o mapa tratar o mesmo Esc e sair do DOM.
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [ready, onClose])

  const hz = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })

  let state = t('screenTuner.idle')
  if (note) state = t(inTune ? 'screenTuner.inTune' : note.cents < 0 ? 'screenTuner.flat' : 'screenTuner.sharp')
  const stateColor = inTune ? 'text-tank-ok' : note ? 'text-tank-warn' : 'text-tank-muted'

  return (
    <div className="absolute inset-0 flex overflow-y-auto bg-tank-bg/60 p-4">
      <section
        aria-label={t('screenTuner.title')}
        className={`m-auto w-full max-w-[860px] rounded-xl border bg-tank-card shadow-2xl transition-colors duration-150 motion-reduce:transition-none ${
          inTune ? 'border-tank-ok/60' : 'border-tank-border'
        }`}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-base font-bold">{t('screenTuner.title')}</h2>
            <span className="text-xs text-tank-muted">{t('screenTuner.reference')}</span>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            disabled={!ready}
            aria-busy={!ready}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border border-tank-border bg-tank-raised text-tank-text hover:border-tank-muted cursor-pointer disabled:cursor-wait disabled:opacity-60"
          >
            {t('screenTuner.close')}
          </button>
        </div>

        <div className="flex flex-col gap-5 px-7 pt-2 pb-5">
          <div className="grid grid-cols-[1fr_230px_1fr] items-center gap-5">
            <Lamps side="flat" cents={note?.cents ?? null} />
            <NoteName note={note} inTune={inTune} />
            <Lamps side="sharp" cents={note?.cents ?? null} />
          </div>

          <div className="text-center">
            {/* Só a preparação e a restauração são anunciadas; a leitura muda ~15 vezes por segundo. */}
            {ready ? (
              <p className={`text-xl font-semibold ${stateColor}`}>{state}</p>
            ) : (
              <p role="status" className="text-xl font-semibold text-tank-muted">
                {t(phase === 'opening' ? 'screenTuner.opening' : 'screenTuner.closing')}
              </p>
            )}
            <p className="mt-1 h-5 text-sm tabular-nums text-tank-muted">
              {note &&
                t('screenTuner.reading', {
                  cents: signed(Math.round(note.cents)),
                  hz: hz(pitch!),
                  target: hz(note.target),
                })}
            </p>
          </div>

          <ul aria-label={t('screenTuner.strings')} className="grid grid-cols-6 gap-1.5">
            {STRINGS.map(({ name, width }, i) => {
              const active = i === activeString
              return (
                <li
                  key={i}
                  aria-current={active || undefined}
                  className={`flex h-11 flex-col items-center justify-between rounded-md px-2.5 py-1.5 font-display font-semibold leading-none ${
                    active ? 'bg-tank-raised text-tank-text' : 'text-tank-muted'
                  }`}
                >
                  {name}
                  <span
                    aria-hidden="true"
                    className={`w-full rounded-full ${
                      !active ? 'bg-rig-off' : inTune ? LAMP_STYLES['in-tune'] : 'bg-tank-warn'
                    }`}
                    style={{ height: width }}
                  />
                </li>
              )
            })}
          </ul>
        </div>

        <p className="border-t border-tank-border px-5 py-2.5 text-xs text-tank-muted">{t('screenTuner.audible')}</p>
      </section>
    </div>
  )
}
