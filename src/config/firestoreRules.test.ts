/**
 * Verificación estática de firestore.rules (sin emulador).
 * Comprueba que las colecciones sensibles no queden abiertas por un cambio accidental.
 */
import { describe, expect, it } from 'vitest'
import rules from '../../firestore.rules?raw'

/** Cuerpo del bloque `match /<colección>/{...} { ... }` */
function matchBlock(collection: string): string {
  const start = rules.indexOf(`match /${collection}/{`)
  if (start < 0) throw new Error(`No existe la regla de ${collection}`)
  const open = rules.indexOf('{', rules.indexOf('}', start) + 1)
  let depth = 0
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++
    if (rules[i] === '}' && --depth === 0) return rules.slice(open + 1, i)
  }
  throw new Error(`Bloque sin cerrar: ${collection}`)
}

/** Condición de una línea `allow <op>...: if <cond>;` (sin comentarios) */
function allowCondition(collection: string, op: string): string {
  const code = matchBlock(collection)
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n')
  const re = new RegExp(`allow\\s+([a-z, ]*\\b${op}\\b[a-z, ]*)\\s*:\\s*if\\s+([^;]+);`)
  const found = code.match(re)
  if (!found) throw new Error(`Sin regla "${op}" en ${collection}`)
  return found[2].replace(/\s+/g, ' ').trim()
}

describe('firestore.rules', () => {
  it('misplacedReports: solo administradores leen (nunca el conductor)', () => {
    expect(allowCondition('misplacedReports', 'read')).toBe('isLaneAdmin()')
  })

  it('misplacedReports: escritura de administradores y borrado del admin del sistema', () => {
    expect(allowCondition('misplacedReports', 'create')).toBe('isLaneAdmin()')
    expect(allowCondition('misplacedReports', 'update')).toBe('isLaneAdmin()')
    expect(allowCondition('misplacedReports', 'delete')).toBe('isSystemAdmin()')
  })

  it('isLaneAdmin solo admite admin_carril y admin_sistema activos', () => {
    const fn = rules.slice(rules.indexOf('function isLaneAdmin()'))
    const body = fn.slice(0, fn.indexOf('}'))
    expect(body).toContain('isActive()')
    expect(body).toContain("'admin_carril'")
    expect(body).toContain("'admin_sistema'")
    expect(body).not.toContain("'conductor'")
  })

  it('auditLog sigue restringido a administradores', () => {
    expect(allowCondition('auditLog', 'read')).toBe('isLaneAdmin()')
  })

  it('lotPlans (imagen real del estacionamiento): solo administradores leen', () => {
    expect(allowCondition('lotPlans', 'read')).toBe('isLaneAdmin()')
  })

  it('el usuario puede registrar su aceptación legal, validada', () => {
    const update = allowCondition('users', 'update')
    expect(update).toContain("'legalAcceptance'")
    expect(update).toContain('validLegalAcceptance()')
    expect(allowCondition('users', 'create')).toContain('validLegalAcceptance()')
  })

  it('cameras (IP y rutas de la red interna): solo administradores leen y escriben', () => {
    expect(allowCondition('cameras', 'read')).toBe('isLaneAdmin()')
    expect(allowCondition('cameras', 'write')).toBe('isLaneAdmin()')
  })

  it('lo no declarado queda cerrado', () => {
    expect(rules).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/)
  })
})
