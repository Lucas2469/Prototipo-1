import type { Lane } from '../types'

/** Carriles de ejemplo (los mismos del modo demostración del sistema web). */
export const DEMO_LANES: Lane[] = [
  { id: 'lane-001', name: 'Carril Av. Heroínas', address: 'Av. Heroínas entre Ayacucho y Lanza', latitude: -17.3928, longitude: -66.1569, status: 'active', totalSpaces: 12, availableSpaces: 5, ratePerHour: 3.5, currency: 'BOB' },
  { id: 'lane-002', name: 'Carril Calle Ravelo', address: 'Calle Ravelo, zona central', latitude: -17.3945, longitude: -66.1582, status: 'active', totalSpaces: 8, availableSpaces: 2, ratePerHour: 3, currency: 'BOB' },
  { id: 'lane-003', name: 'Carril Av. América', address: 'Av. América esquina Petatera', latitude: -17.391, longitude: -66.1545, status: 'contingency', totalSpaces: 10, availableSpaces: 0, ratePerHour: 4, currency: 'BOB' },
  { id: 'lane-004', name: 'Carril Calle España', address: 'Calle España, Cercado', latitude: -17.396, longitude: -66.1595, status: 'active', totalSpaces: 6, availableSpaces: 4, ratePerHour: 2.5, currency: 'BOB' },
]
