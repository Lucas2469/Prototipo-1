import { describe, expect, it } from 'vitest'
import type { AppUser } from '../types'
import { countActiveSystemAdmins, validateUserChange } from './users'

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
