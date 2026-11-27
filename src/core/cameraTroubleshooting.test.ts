import { describe, expect, it } from 'vitest'
import { troubleshoot, TROUBLESHOOTING } from './cameraTroubleshooting'

describe('solución de problemas de conexión', () => {
  it('hay pasos para cada código que devuelve el asistente (vision/agent.py)', () => {
    for (const code of ['auth', 'not_found', 'unreachable', 'timeout', 'not_private', 'no_opencv', 'bad_url', 'no_frame', 'agent_missing']) {
      expect(TROUBLESHOOTING[code]?.length, code).toBeGreaterThan(0)
    }
  })

  it('un código desconocido igual da pasos generales', () => {
    expect(troubleshoot('raro').length).toBeGreaterThan(0)
    expect(troubleshoot(undefined).length).toBeGreaterThan(0)
  })
})
