import { describe, expect, it } from 'vitest'
import type { AppUser } from '../types'
import {
  countActiveSystemAdmins,
  filterUsers,
  generatePassword,
  relativeTime,
  summarizeUsers,
  validateUserChange,
} from './users'
import { validatePassword } from './validation'

const user = (uid: string, role: AppUser['role'], active = true): AppUser => ({
  uid,
  email: `${uid}@demo.local`,
  displayName: uid,
  role,
  active,
  createdAt: '2026-01-01T00:00:00Z',
})

const USERS = [
  user('root', 'admin_sistema'),
  user('lane', 'admin_carril'),
  user('driver', 'conductor'),
  user('off-admin', 'admin_sistema', false),
]

describe('gestión de usuarios: reglas de negocio', () => {
  it('cuenta solo administradores del sistema activos', () => {
    expect(countActiveSystemAdmins(USERS)).toBe(1)
    expect(countActiveSystemAdmins(USERS, 'root')).toBe(0)
  })

  it('permite editar, desactivar o eliminar a un conductor', () => {
    expect(validateUserChange(USERS, 'driver', { active: false }, 'root')).toBeUndefined()
    expect(validateUserChange(USERS, 'driver', { remove: true }, 'root')).toBeUndefined()
    expect(validateUserChange(USERS, 'driver', { role: 'admin_carril' }, 'root')).toBeUndefined()
  })

  it('impide que alguien elimine, desactive o cambie su propio rol', () => {
    expect(validateUserChange(USERS, 'lane', { remove: true }, 'lane')).toMatch(/propia cuenta/)
    expect(validateUserChange(USERS, 'lane', { active: false }, 'lane')).toMatch(/propia cuenta/)
    expect(validateUserChange(USERS, 'lane', { role: 'conductor' }, 'lane')).toMatch(/propio rol/)
  })

  it('no deja el sistema sin administrador activo', () => {
    const msg = /al menos un administrador/
    expect(validateUserChange(USERS, 'root', { remove: true }, 'otro')).toMatch(msg)
    expect(validateUserChange(USERS, 'root', { active: false }, 'otro')).toMatch(msg)
    expect(validateUserChange(USERS, 'root', { role: 'conductor' }, 'otro')).toMatch(msg)
  })

  it('permite quitar un administrador si queda otro activo', () => {
    const two = [...USERS, user('root2', 'admin_sistema')]
    expect(validateUserChange(two, 'root', { remove: true }, 'root2')).toBeUndefined()
  })

  it('un administrador ya inactivo se puede eliminar', () => {
    expect(validateUserChange(USERS, 'off-admin', { remove: true }, 'root')).toBeUndefined()
  })

  it('avisa si el usuario no existe', () => {
    expect(validateUserChange(USERS, 'fantasma', { remove: true })).toMatch(/No se encontró/)
  })
})

describe('lista de usuarios: filtros y resumen', () => {
  const list: AppUser[] = [
    { ...user('c1', 'conductor'), displayName: 'Zulema Rojas', email: 'zulema@correo.com' },
    { ...user('c2', 'conductor', false), displayName: 'José Pérez', email: 'jose@correo.com' },
    { ...user('l1', 'admin_carril'), displayName: 'Ana Lara', email: 'ana@correo.com' },
    { ...user('s1', 'admin_sistema'), displayName: 'Lucas', email: 'lucas@correo.com' },
  ]
  const none = { search: '', role: 'all' as const, status: 'all' as const }

  it('ordena administradores primero y luego por nombre', () => {
    expect(filterUsers(list, none).map((u) => u.uid)).toEqual(['s1', 'l1', 'c2', 'c1'])
  })

  it('busca sin importar tildes ni mayúsculas, por nombre o correo', () => {
    expect(filterUsers(list, { ...none, search: 'JOSE' }).map((u) => u.uid)).toEqual(['c2'])
    expect(filterUsers(list, { ...none, search: 'pérez' }).map((u) => u.uid)).toEqual(['c2'])
    expect(filterUsers(list, { ...none, search: 'ana@' }).map((u) => u.uid)).toEqual(['l1'])
    expect(filterUsers(list, { ...none, search: 'nadie' })).toEqual([])
  })

  it('filtra por rol y por estado, y combina ambos', () => {
    expect(filterUsers(list, { ...none, role: 'conductor' })).toHaveLength(2)
    expect(filterUsers(list, { ...none, status: 'inactive' }).map((u) => u.uid)).toEqual(['c2'])
    expect(filterUsers(list, { ...none, role: 'conductor', status: 'active' }).map((u) => u.uid)).toEqual(['c1'])
  })

  it('no modifica la lista original', () => {
    const copy = [...list]
    filterUsers(list, none)
    expect(list).toEqual(copy)
  })

  it('resume totales, activos y cantidad por rol', () => {
    expect(summarizeUsers(list)).toEqual({
      total: 4,
      active: 3,
      inactive: 1,
      byRole: { admin_sistema: 1, admin_carril: 1, conductor: 2 },
    })
    expect(summarizeUsers([]).total).toBe(0)
  })
})

describe('contraseña temporal', () => {
  it('genera contraseñas que cumplen la política y sin caracteres ambiguos', () => {
    for (let i = 0; i < 200; i++) {
      const password = generatePassword()
      expect(password).toHaveLength(12)
      expect(validatePassword(password)).toBeUndefined()
      expect(password).toMatch(/[a-z]/)
      expect(password).toMatch(/[A-Z]/)
      expect(password).toMatch(/\d/)
      expect(password).not.toMatch(/[0OIl1o]/)
    }
  })

  it('respeta el largo pedido con un mínimo de 8 y no repite resultados', () => {
    expect(generatePassword(16)).toHaveLength(16)
    expect(generatePassword(3)).toHaveLength(8)
    expect(new Set(Array.from({ length: 50 }, () => generatePassword())).size).toBe(50)
  })
})

describe('tiempo relativo', () => {
  const now = new Date('2026-10-07T12:00:00Z').getTime()
  const ago = (ms: number) => new Date(now - ms).toISOString()

  it('maneja ausencia de fecha o fechas inválidas', () => {
    expect(relativeTime(undefined, now)).toBe('Nunca')
    expect(relativeTime('no-es-fecha', now)).toBe('Nunca')
  })

  it('describe minutos, horas, ayer y días', () => {
    expect(relativeTime(ago(10_000), now)).toBe('Hace un momento')
    expect(relativeTime(ago(5 * 60_000), now)).toBe('Hace 5 min')
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe('Hace 3 h')
    expect(relativeTime(ago(30 * 3_600_000), now)).toBe('Ayer')
    expect(relativeTime(ago(4 * 86_400_000), now)).toBe('Hace 4 días')
  })

  it('después de 30 días muestra la fecha', () => {
    expect(relativeTime(ago(90 * 86_400_000), now)).toMatch(/2026/)
  })
})
