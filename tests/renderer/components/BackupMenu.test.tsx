import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import BackupMenu from '@renderer/components/BackupMenu'
import { useSettingsStore } from '@renderer/stores/settings-store'

describe('BackupMenu', () => {
  beforeEach(() => useSettingsStore.setState({ locale: 'en' }))

  it('abre o menu e chama cada ação, fechando em seguida', () => {
    const onExport = vi.fn(), onRestore = vi.fn()
    render(<BackupMenu disabled={false} onExport={onExport} onRestore={onRestore} onFactory={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Backup/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Save backup/ }))
    expect(onExport).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Backup/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Restore backup/ }))
    expect(onRestore).toHaveBeenCalledOnce()
  })

  it('Esc e clique fora fecham sem chamar nada', () => {
    const onExport = vi.fn()
    render(<><BackupMenu disabled={false} onExport={onExport} onRestore={vi.fn()} onFactory={vi.fn()} /><p>fora</p></>)
    fireEvent.click(screen.getByRole('button', { name: /Backup/ }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Backup/ }))
    fireEvent.pointerDown(screen.getByText('fora'))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onExport).not.toHaveBeenCalled()
  })

  it('desabilitado sem conexão', () => {
    render(<BackupMenu disabled onExport={vi.fn()} onRestore={vi.fn()} onFactory={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Backup/ })).toBeDisabled()
  })
})

describe('BackupMenu: presets de fábrica', () => {
  it('terceira opção abre a restauração de fábrica', () => {
    useSettingsStore.setState({ locale: 'en' })
    const onFactory = vi.fn()
    render(<BackupMenu disabled={false} onExport={vi.fn()} onRestore={vi.fn()} onFactory={onFactory} />)
    fireEvent.click(screen.getByRole('button', { name: /Backup/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Restore factory presets/ }))
    expect(onFactory).toHaveBeenCalledOnce()
  })
})
