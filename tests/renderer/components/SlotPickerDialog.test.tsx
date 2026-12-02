import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SlotPickerDialog from '@renderer/components/SlotPickerDialog'
import { usePresetStore } from '@renderer/stores/preset-store'
import { useSettingsStore } from '@renderer/stores/settings-store'

const props = () => ({
  presets: usePresetStore.getState().presets,
  currentBank: 1,
  currentSlot: 'A' as const,
  dirtyIndices: new Set<number>(),
  pedalDirtyIndices: new Set<number>(),
  onConfirm: vi.fn(),
  onClose: vi.fn(),
})

describe('SlotPickerDialog', () => {
  beforeEach(() => useSettingsStore.setState({ locale: 'en' }))

  it('salvar em: escolhe o destino, mostra o aviso e confirma com o nome', () => {
    const p = props()
    render(<SlotPickerDialog mode="saveTo" {...p} />)
    expect(screen.getByRole('dialog', { name: /Save to another preset/ })).toBeInTheDocument()
    const confirm = screen.getByRole('button', { name: /^Save to/ })
    expect(confirm).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Preset 1A/ })).toBeDisabled() // o atual não pode
    fireEvent.click(screen.getByRole('button', { name: /^Preset 3B/ }))
    expect(screen.getByRole('button', { name: /^Preset 3B/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/3B will be replaced/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save to 3B' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Save to 3B' }))
    expect(p.onConfirm).toHaveBeenCalledWith(3, 'B')
  })

  it('trocar: texto e botão próprios', () => {
    const p = props()
    render(<SlotPickerDialog mode="swap" {...p} />)
    fireEvent.click(screen.getByRole('button', { name: /^Preset 9D/ }))
    expect(screen.getByText(/1A and 9D swap places/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Swap 1A with 9D' }))
    expect(p.onConfirm).toHaveBeenCalledWith(9, 'D')
  })

  it('Esc, Cancelar e clique fora fecham sem confirmar', () => {
    const p = props()
    render(<SlotPickerDialog mode="swap" {...p} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.pointerDown(screen.getByTestId('slot-picker-backdrop'))
    expect(p.onClose).toHaveBeenCalledTimes(3)
    expect(p.onConfirm).not.toHaveBeenCalled()
  })

  it('marca presets com ajustes não salvos', () => {
    render(<SlotPickerDialog mode="saveTo" {...props()} dirtyIndices={new Set([9])} />)
    expect(screen.getByRole('button', { name: /^Preset 3B \(modified\)/ })).toBeInTheDocument()
  })
})
