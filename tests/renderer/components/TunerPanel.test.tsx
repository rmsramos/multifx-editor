import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TunerPanel from '@renderer/components/TunerPanel'
import { useSettingsStore } from '@renderer/stores/settings-store'

const lamps = (container: HTMLElement, side: 'flat' | 'sharp') =>
  [...container.querySelectorAll(`[data-side="${side}"] [data-lamp]`)].map((l) => l.getAttribute('data-lamp'))
const atCents = (hz: number, cents: number) => hz * 2 ** (cents / 1200)

describe('TunerPanel', () => {
  beforeEach(() => useSettingsStore.setState({ locale: 'en' }))

  it('mostra nota, oitava, cents com sinal, frequência e estado em texto', () => {
    render(<TunerPanel phase="open" pitch={82.81} onClose={vi.fn()} />)
    expect(screen.getByTestId('tuner-note')).toHaveTextContent('E2')
    expect(screen.getByText('+8 cents, 82.8 Hz (target: 82.4 Hz)')).toBeInTheDocument()
    expect(screen.getByText(/^Sharp/)).toBeInTheDocument()
  })

  it.each([
    [440, /^In tune/],
    [440 * 2 ** (2.9 / 1200), /^In tune/],
    [440 * 2 ** (3.2 / 1200), /^Sharp/],
    [440 * 2 ** (-3.2 / 1200), /^Flat/],
  ])('%s Hz: estado certo em volta de 3 cents', (hz, label) => {
    render(<TunerPanel phase="open" pitch={hz} onClose={vi.fn()} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })

  it('grave acende só a esquerda, das luzes mais próximas da nota para fora', () => {
    const { container } = render(<TunerPanel phase="open" pitch={atCents(110, -22)} onClose={vi.fn()} />)
    expect(lamps(container, 'flat')).toEqual([...Array(5).fill('off'), ...Array(5).fill('lit')])
    expect(lamps(container, 'sharp')).toEqual(Array(10).fill('off'))
  })

  it.each([[3.2, 1], [5.1, 2], [49.9, 10]])('aguda em %s cents acende %s luz(es) só à direita', (cents, count) => {
    const { container } = render(<TunerPanel phase="open" pitch={atCents(110, cents)} onClose={vi.fn()} />)
    expect(lamps(container, 'sharp')).toEqual([...Array(count).fill('lit'), ...Array(10 - count).fill('off')])
    expect(lamps(container, 'flat')).toEqual(Array(10).fill('off'))
  })

  it('afinada, as 20 luzes ficam verdes; sem nota, todas apagam', () => {
    const { container, rerender } = render(<TunerPanel phase="open" pitch={110} onClose={vi.fn()} />)
    expect([...lamps(container, 'flat'), ...lamps(container, 'sharp')]).toEqual(Array(20).fill('in-tune'))
    rerender(<TunerPanel phase="open" pitch={null} onClose={vi.fn()} />)
    expect([...lamps(container, 'flat'), ...lamps(container, 'sharp')]).toEqual(Array(20).fill('off'))
  })

  it.each([[82.41, 0], [110, 1], [329.63, 5]])('%s Hz destaca só a corda certa (E2 não é E4)', (hz, index) => {
    render(<TunerPanel phase="open" pitch={hz} onClose={vi.fn()} />)
    const strings = screen.getAllByRole('listitem')
    expect(strings.map((s) => s.textContent)).toEqual(['E', 'A', 'D', 'G', 'B', 'E'])
    expect(strings.map((s) => s.getAttribute('aria-current') === 'true').indexOf(true)).toBe(index)
    expect(strings.filter((s) => s.getAttribute('aria-current') === 'true')).toHaveLength(1)
  })

  it('nota fora da afinação padrão aparece sem corda destacada, com o sustenido separado da letra', () => {
    render(<TunerPanel phase="open" pitch={466.16} onClose={vi.fn()} />)
    expect(screen.getByTestId('tuner-note')).toHaveTextContent('A♯4')
    expect(screen.getByText('♯')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').some((s) => s.getAttribute('aria-current') === 'true')).toBe(false)
  })

  it('sem nota, pede para tocar uma corda; e sempre avisa que o som não é silenciado', () => {
    render(<TunerPanel phase="open" pitch={null} onClose={vi.fn()} />)
    expect(screen.getByText('Play one string')).toBeInTheDocument()
    expect(screen.getByText(/does not mute the sound/)).toBeInTheDocument()
  })

  it('usa vírgula decimal em português', () => {
    useSettingsStore.setState({ locale: 'pt-BR' })
    render(<TunerPanel phase="open" pitch={82.81} onClose={vi.fn()} />)
    expect(screen.getByText('+8 cents, 82,8 Hz (alvo: 82,4 Hz)')).toBeInTheDocument()
  })

  it('fecha pelo botão (que recebe o foco) e por Esc', () => {
    const onClose = vi.fn()
    render(<TunerPanel phase="open" pitch={null} onClose={onClose} />)
    const button = screen.getByRole('button', { name: 'Close (Esc)' })
    expect(button).toHaveFocus()
    fireEvent.click(button)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('Esc com o mapa de presets aberto fecha só o mapa', () => {
    const onClose = vi.fn()
    render(<><div role="dialog" /><TunerPanel phase="open" pitch={null} onClose={onClose} /></>)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each([['opening', /Preparing/], ['closing', /Restoring/]] as const)('em %s, avisa e não aceita fechar', (phase, label) => {
    const onClose = vi.fn()
    render(<TunerPanel phase={phase} pitch={null} onClose={onClose} />)
    expect(screen.getByRole('status')).toHaveTextContent(label)
    expect(screen.getByRole('button', { name: 'Close (Esc)' })).toBeDisabled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a leitura não fica em região anunciada a cada atualização', () => {
    render(<TunerPanel phase="open" pitch={82.81} onClose={vi.fn()} />)
    expect(screen.getByTestId('tuner-note').closest('[aria-live], [role="status"]')).toBeNull()
  })
})
