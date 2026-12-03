import { describe, expect, it } from 'vitest'
import { lazyOnce } from './lazyOnce'

describe('lazyOnce', () => {
  it('carga una sola vez aunque se pida varias veces', async () => {
    let calls = 0
    const load = lazyOnce(async () => {
      calls++
      return 'servicio'
    })
    const [a, b] = await Promise.all([load(), load()])
    await load()
    expect([a, b]).toEqual(['servicio', 'servicio'])
    expect(calls).toBe(1)
  })

  it('si la carga falla (p. ej. sin red), el siguiente pedido vuelve a intentar', async () => {
    let calls = 0
    const load = lazyOnce(async () => {
      calls++
      if (calls === 1) throw new Error('sin red')
      return 'servicio'
    })
    await expect(load()).rejects.toThrow('sin red')
    await expect(load()).resolves.toBe('servicio')
    expect(calls).toBe(2)
  })
})
