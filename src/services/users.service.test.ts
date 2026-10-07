import { beforeEach, describe, expect, it, vi } from 'vitest'

// En modo demostración Firebase no se usa: se simulan sus módulos para que la prueba
// no dependa del SDK ni de la red.
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(), deleteApp: vi.fn() }))
vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
}))

/**
 * Recorre el CRUD de usuarios en modo demostración (sin credenciales de Firebase).
 * El modo se decide al importar el módulo, por eso se vacían las variables y se
 * importa de forma dinámica.
 */
async function loadServices() {
  vi.resetModules()
  for (const key of [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
  ]) {
    vi.stubEnv(key, '')
  }
  const { usersService } = await import('./users.service')
  const { mockStore } = await import('./mock.store')
  mockStore.reset()
  return { usersService, mockStore }
}

const NEW_USER = {
  displayName: 'Marta Quispe',
  email: 'Marta@Correo.com',
  password: 'segura2026',
  role: 'admin_carril' as const,
  phone: '71234567',
  assignedLaneIds: ['lane-001'],
}

describe('CRUD de usuarios (modo demostración)', () => {
  let usersService: Awaited<ReturnType<typeof loadServices>>['usersService']

  beforeEach(async () => {
    ;({ usersService } = await loadServices())
  })

  it('CREATE: crea un administrador de carril con el correo normalizado', async () => {
    const created = await usersService.createByAdmin(NEW_USER)
    expect(created.role).toBe('admin_carril')
    expect(created.email).toBe('marta@correo.com')
    expect(created.assignedLaneIds).toEqual(['lane-001'])
    expect(created.active).toBe(true)
    expect((await usersService.getAll()).some((u) => u.uid === created.uid)).toBe(true)
  })

  it('CREATE: rechaza correo repetido, contraseña débil y datos inválidos', async () => {
    await usersService.createByAdmin(NEW_USER)
    await expect(usersService.createByAdmin(NEW_USER)).rejects.toThrow(/Ya existe/)
    await expect(
      usersService.createByAdmin({ ...NEW_USER, email: 'otro@correo.com', password: '123' }),
    ).rejects.toThrow(/8 caracteres/)
    await expect(
      usersService.createByAdmin({ ...NEW_USER, email: 'no-es-correo' }),
    ).rejects.toThrow(/correo/)
  })

  it('CREATE: un conductor no arrastra carriles a cargo', async () => {
    const created = await usersService.createByAdmin({
      ...NEW_USER,
      email: 'chofer@correo.com',
      role: 'conductor',
    })
    expect(created.assignedLaneIds).toEqual([])
  })

  it('READ: devuelve por uid y null si no existe', async () => {
    const created = await usersService.createByAdmin(NEW_USER)
    expect((await usersService.getById(created.uid))?.displayName).toBe('Marta Quispe')
    expect(await usersService.getById('no-existe')).toBeNull()
  })

  it('UPDATE: cambia rol y limpia carriles al dejar de ser administrador de carril', async () => {
    const created = await usersService.createByAdmin(NEW_USER)
    await usersService.setRole(created.uid, 'conductor', ['lane-001'], 'mock-admin-sistema')
    const after = await usersService.getById(created.uid)
    expect(after?.role).toBe('conductor')
    expect(after?.assignedLaneIds).toEqual([])
  })

  it('UPDATE: desactiva y reactiva una cuenta', async () => {
    const created = await usersService.createByAdmin(NEW_USER)
    await usersService.setActive(created.uid, false, 'mock-admin-sistema')
    expect((await usersService.getById(created.uid))?.active).toBe(false)
    await usersService.setActive(created.uid, true, 'mock-admin-sistema')
    expect((await usersService.getById(created.uid))?.active).toBe(true)
  })

  it('DELETE: elimina el perfil', async () => {
    const created = await usersService.createByAdmin(NEW_USER)
    await usersService.remove(created.uid, 'mock-admin-sistema')
    expect(await usersService.getById(created.uid)).toBeNull()
  })

  it('protecciones: no se puede eliminar al único administrador ni a uno mismo', async () => {
    await expect(usersService.remove('mock-admin-sistema', 'mock-admin-sistema')).rejects.toThrow(
      /propia cuenta/,
    )
    await expect(usersService.remove('mock-admin-sistema', 'otro')).rejects.toThrow(
      /al menos un administrador/,
    )
    await expect(
      usersService.setRole('mock-admin-sistema', 'conductor', [], 'otro'),
    ).rejects.toThrow(/al menos un administrador/)
    await expect(usersService.setActive('mock-admin-sistema', false, 'otro')).rejects.toThrow(
      /al menos un administrador/,
    )
  })
})
