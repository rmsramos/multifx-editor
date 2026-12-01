import { describe, it, expect, vi } from 'vitest'
import { restrictPermissions } from '@main/audio/permissions'

function setup(audioAllowed: boolean) {
  let check: any
  let request: any
  restrictPermissions(
    {
      setPermissionCheckHandler: (h: any) => { check = h },
      setPermissionRequestHandler: (h: any) => { request = h },
    } as any,
    () => audioAllowed
  )
  return {
    check: (permission: string, mediaType?: string) => check(null, permission, 'file:///', { mediaType }),
    request: (permission: string, mediaTypes?: string[]) => {
      const callback = vi.fn()
      request(null, permission, callback, { mediaTypes })
      return callback.mock.calls[0][0]
    },
  }
}

describe('restrictPermissions', () => {
  it('com o afinador aberto, concede só áudio', () => {
    const p = setup(true)
    expect(p.check('media', 'audio')).toBe(true)
    expect(p.request('media', ['audio'])).toBe(true)
    expect(p.check('media', 'video')).toBe(false)
    expect(p.request('media', ['video'])).toBe(false)
    expect(p.request('media', ['audio', 'video'])).toBe(false)
    expect(p.request('media', [])).toBe(false)
    expect(p.request('media')).toBe(false)
  })

  it('com o afinador fechado, nega o áudio', () => {
    const p = setup(false)
    expect(p.check('media', 'audio')).toBe(false)
    expect(p.request('media', ['audio'])).toBe(false)
  })

  it('nega as demais permissões mesmo com o afinador aberto', () => {
    const p = setup(true)
    expect(p.check('geolocation')).toBe(false)
    expect(p.request('display-capture')).toBe(false)
  })
})
