import type { Session } from 'electron'

/**
 * Por padrão o Electron concede qualquer permissão. Aqui só passa áudio, e só enquanto
 * `isAudioAllowed()` (afinador na tela aberto). Qual entrada abrir é decidido no
 * renderer, pelo nome da placa do pedal (ver renderer/audio/tunerAudio.ts).
 */
export function restrictPermissions(
  session: Pick<Session, 'setPermissionCheckHandler' | 'setPermissionRequestHandler'>,
  isAudioAllowed: () => boolean
): void {
  session.setPermissionCheckHandler((_contents, permission, _origin, details) =>
    // O Chromium também faz checagens sem mediaType; a decisão final é a do pedido, abaixo.
    permission === 'media' && details.mediaType !== 'video' && isAudioAllowed()
  )
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const types = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
    callback(permission === 'media' && types.length > 0 && types.every((t) => t === 'audio') && isAudioAllowed())
  })
}
