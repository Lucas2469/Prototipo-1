import { cn } from '../../utils/cn'

/**
 * Ilustración 3D (solo CSS) de un lote: los autos entran y salen de sus cajones y la luz de cada
 * cajón cambia de verde (libre) a rojo (ocupado) al mismo tiempo; la cámara del poste barre el lote.
 * Es decorativa (aria-hidden): no muestra datos reales. Con «reducir movimiento» queda quieta.
 */

// Cada cajón: fila (0 arriba, 1 abajo), columna, color del auto y desfase del ciclo (s).
// Desfase null = cajón que se queda libre todo el tiempo.
const SPOTS: Array<{ row: 0 | 1; col: number; color: string; delay: number | null }> = [
  { row: 0, col: 0, color: '#8795a7', delay: 0 },
  { row: 0, col: 1, color: '#c9c4b4', delay: null },
  { row: 0, col: 2, color: '#5e626b', delay: -4.2 },
  { row: 0, col: 3, color: '#a8222a', delay: -8.5 },
  { row: 0, col: 4, color: '#e8e5d9', delay: -2.1 },
  { row: 1, col: 0, color: '#3f4d5f', delay: -6.4 },
  { row: 1, col: 1, color: '#e8e5d9', delay: -1.1 },
  { row: 1, col: 2, color: '#8795a7', delay: null },
  { row: 1, col: 3, color: '#76b9dc', delay: -9.6 },
  { row: 1, col: 4, color: '#5e626b', delay: -5.3 },
]

export function ParkingScene3D({ className }: { className?: string }) {
  return (
    <div className={cn('p3d-stage', className)} aria-hidden="true">
      <div className="p3d-float">
        <div className="p3d-lot">
          <div className="p3d-aisle" />
          {SPOTS.map((s, i) => (
            <div
              key={i}
              className={cn('p3d-spot', s.row === 0 ? 'p3d-spot--top' : 'p3d-spot--bottom')}
              style={{ '--col': s.col, '--delay': `${s.delay ?? 0}s` } as React.CSSProperties}
            >
              <span className={cn('p3d-light', s.delay === null && 'p3d-light--free')} />
              {s.delay !== null && (
                <div className="p3d-car" style={{ '--car': s.color } as React.CSSProperties}>
                  <span className="p3d-face p3d-face--n" />
                  <span className="p3d-face p3d-face--s" />
                  <span className="p3d-face p3d-face--e" />
                  <span className="p3d-face p3d-face--w" />
                  <span className="p3d-face p3d-face--top" />
                  <span className="p3d-face p3d-face--cabin" />
                </div>
              )}
            </div>
          ))}
          <div className="p3d-pole">
            <span className="p3d-pole__mast" />
            <span className="p3d-pole__cam" />
          </div>
          <div className="p3d-scan-clip">
            <div className="p3d-scan" />
          </div>
        </div>
      </div>
    </div>
  )
}
