import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import FactoryRestoreDialog from '@renderer/components/FactoryRestoreDialog'
import { useSettingsStore } from '@renderer/stores/settings-store'

describe('FactoryRestoreDialog', () => {
  beforeEach(() => useSettingsStore.setState({ locale: 'en' }))

  it('explica que o app não inclui os presets e mostra onde está o arquivo oficial', () => {
    render(<FactoryRestoreDialog onChoose={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Restore factory presets' })).toBeInTheDocument()
    expect(screen.getByText(/does not include/)).toBeInTheDocument()
    expect(screen.getByText('data/flutter_assets/lib/resources/bin/tankG/tankG_am3_preset.bin')).toBeInTheDocument()
  })

  it('Escolher arquivo chama onChoose; Cancelar e Esc fecham', () => {
    const onChoose = vi.fn(), onClose = vi.fn()
    render(<FactoryRestoreDialog onChoose={onChoose} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /Choose file/ }))
    expect(onChoose).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
