import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import UsbAudioMenu from '@renderer/components/UsbAudioMenu'
import { useSettingsStore } from '@renderer/stores/settings-store'
import { usePresetStore } from '@renderer/stores/preset-store'

const get = vi.fn(), set = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  ;(window as any).tankGApi = { loopback: { get, set } }
  useSettingsStore.setState({ locale: 'en' })
  usePresetStore.setState({ toastMessage: null })
})
const open = () => fireEvent.click(screen.getByRole('button', { name: /USB audio/ }))

describe('UsbAudioMenu', () => {
  it('só lê o pedal ao abrir e mostra a chave com o valor lido', async () => {
    get.mockResolvedValue(true)
    render(<UsbAudioMenu disabled={false} />)
    expect(get).not.toHaveBeenCalled()
    open()
    const sw = await screen.findByRole('switch', { name: 'Computer audio in the recording' })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText(/record only the guitar/)).toBeInTheDocument()
  })

  it('mudar a chave grava no pedal e mostra o valor novo', async () => {
    get.mockResolvedValue(true); set.mockResolvedValue(undefined)
    render(<UsbAudioMenu disabled={false} />)
    open()
    fireEvent.click(await screen.findByRole('switch'))
    expect(set).toHaveBeenCalledWith(false)
    await waitFor(() => expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false'))
  })

  it('falha ao gravar: aviso e relê o valor do pedal', async () => {
    get.mockResolvedValue(true); set.mockRejectedValue(new Error('x'))
    render(<UsbAudioMenu disabled={false} />)
    open()
    fireEvent.click(await screen.findByRole('switch'))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/Could not change/))
    expect(get).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  })

  it('falha ao ler: mensagem no lugar da chave', async () => {
    get.mockRejectedValue(new Error('x'))
    render(<UsbAudioMenu disabled={false} />)
    open()
    expect(await screen.findByText(/Could not read/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('desabilitado sem pedal; Esc fecha', async () => {
    get.mockResolvedValue(false)
    const { rerender } = render(<UsbAudioMenu disabled />)
    expect(screen.getByRole('button', { name: /USB audio/ })).toBeDisabled()
    rerender(<UsbAudioMenu disabled={false} />)
    open(); await screen.findByRole('switch')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
