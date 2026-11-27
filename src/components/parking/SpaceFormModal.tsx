import { useState } from 'react'
import { Modal } from '../ui/Modal'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import type { CreateSpaceInput, Lane, ParkingSpace, SpaceStatus, UpdateSpaceInput } from '../../types'

const STATUS_OPTIONS: { value: SpaceStatus; label: string }[] = [
  { value: 'available', label: 'Disponible' },
  { value: 'occupied', label: 'Ocupado' },
  { value: 'unknown', label: 'Indeterminado' },
  { value: 'camera_offline', label: 'Cámara desconectada' },
  { value: 'manual', label: 'Modo manual' },
]

interface SpaceFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (data: CreateSpaceInput | UpdateSpaceInput) => Promise<void>
  space?: ParkingSpace | null
  lanes: Lane[]
  defaultLaneId?: string
}

export function SpaceFormModal({
  open,
  onClose,
  onSubmit,
  space,
  lanes,
  defaultLaneId,
}: SpaceFormModalProps) {
  const isEdit = !!space
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const [laneId, setLaneId] = useState(space?.laneId ?? defaultLaneId ?? lanes[0]?.id ?? '')
  const [label, setLabel] = useState(space?.label ?? '')
  const [number, setNumber] = useState(String(space?.number ?? ''))
  const [status, setStatus] = useState<SpaceStatus>(space?.status ?? 'available')
  const [zone, setZone] = useState(space?.zone ?? '')

  const validate = () => {
    const next: Record<string, string> = {}
    if (!isEdit && !laneId) next.laneId = 'Selecciona un carril'
    if (!label.trim()) next.label = 'La etiqueta es obligatoria'
    if (!isEdit && (!number || Number.isNaN(Number(number)) || Number(number) < 1)) {
      next.number = 'Número inválido'
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setLoading(true)
    try {
      if (isEdit) {
        // El estado manual solo se envía si se cambió: editar la etiqueta o la zona no pone el cajón en modo manual
        await onSubmit({
          label: label.trim(),
          zone: zone.trim(),
          ...(status !== space?.status && { status, isManualOverride: true }),
        })
      } else {
        await onSubmit({
          laneId,
          label: label.trim(),
          number: Number(number),
          status,
          zone: zone.trim() || undefined,
        })
      }
      onClose()
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Editar espacio' : 'Nuevo espacio'}
      description={
        isEdit
          ? 'Modifica la etiqueta o el estado manual del espacio.'
          : 'Registra un nuevo espacio y asócialo a un carril.'
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {!isEdit && (
          <Select
            label="Carril"
            value={laneId}
            onChange={(e) => setLaneId(e.target.value)}
            error={errors.laneId}
            options={lanes.map((l) => ({ value: l.id, label: l.name }))}
          />
        )}

        <Input
          label="Etiqueta"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          error={errors.label}
          placeholder="01"
        />

        <Input
          label="Zona (opcional)"
          value={zone}
          onChange={(e) => setZone(e.target.value)}
          placeholder="Fila A, Planta baja, Entrada…"
          hint="Agrupa los cajones en el mapa. Use el mismo nombre en las cámaras que cubren esa zona."
        />

        {!isEdit && (
          <Input
            label="Número"
            type="number"
            min={1}
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            error={errors.number}
          />
        )}

        <Select
          label="Estado"
          value={status}
          onChange={(e) => setStatus(e.target.value as SpaceStatus)}
          options={STATUS_OPTIONS}
          hint={isEdit ? 'Cambiar el estado manualmente lo marca como contingencia/manual.' : undefined}
        />

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            {isEdit ? 'Guardar cambios' : 'Crear espacio'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
