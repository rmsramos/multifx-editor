import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SaveMenu from '@renderer/components/SaveMenu'
import { useSettingsStore } from '@renderer/stores/settings-store'

describe('SaveMenu', () => {
  beforeEach(() => useSettingsStore.setState({ locale: 'en' }))

  it('abre as duas opções e chama cada uma', () => {
    const onSaveTo = vi.fn(), onSwap = vi.fn()
    render(<SaveMenu disabled={false} onSaveTo={onSaveTo} onSwap={onSwap} />)
    fireEvent.click(screen.getByRole('button', { name: 'More save options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Save to another preset/ }))
    expect(onSaveTo).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'More save options' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Swap places with/ }))
    expect(onSwap).toHaveBeenCalledOnce()
  })

  it('desabilitado', () => {
    render(<SaveMenu disabled onSaveTo={vi.fn()} onSwap={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'More save options' })).toBeDisabled()
  })
})
