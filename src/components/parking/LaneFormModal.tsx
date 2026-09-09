import { useState } from 'react'
import { Modal } from '../ui/Modal'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import { MAP_DEFAULT_CENTER } from '../../config/app'
import type { CreateLaneInput, Lane, LaneStatus, UpdateLaneInput } from '../../types'

const STATUS_OPTIONS: { value: LaneStatus; label: string }[] = [
  { value: 'active', label: 'Activo' },
  { value: 'inactive', label: 'Inactivo' },
  { value: 'maintenance', label: 'Mantenimiento' },
  { value: 'contingency', label: 'Contingencia' },
]

interface LaneFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (data: CreateLaneInput | UpdateLaneInput) => Promise<void>
  lane?: Lane | null
}

export function LaneFormModal({ open, onClose, onSubmit, lane }: LaneFormModalProps) {
  const isEdit = !!lane
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const [name, setName] = useState(lane?.name ?? '')
  const [address, setAddress] = useState(lane?.address ?? '')
  const [latitude, setLatitude] = useState(String(lane?.latitude ?? MAP_DEFAULT_CENTER[0]))
  const [longitude, setLongitude] = useState(String(lane?.longitude ?? MAP_DEFAULT_CENTER[1]))
  const [totalSpaces, setTotalSpaces] = useState(String(lane?.totalSpaces ?? 8))
  const [ratePerHour, setRatePerHour] = useState(String(lane?.ratePerHour ?? 3))
  const [status, setStatus] = useState<LaneStatus>(lane?.status ?? 'active')
  const [scheduleDay, setScheduleDay] = useState(lane?.schedules[0]?.day ?? 'Lun-Vie')
  const [scheduleOpen, setScheduleOpen] = useState(lane?.schedules[0]?.open ?? '08:00')
  const [scheduleClose, setScheduleClose] = useState(lane?.schedules[0]?.close ?? '20:00')

  const validate = () => {
    const next: Record<string, string> = {}
    if (!name.trim()) next.name = 'El nombre es obligatorio'
    if (!address.trim()) next.address = 'La dirección es obligatoria'
    if (Number.isNaN(Number(latitude))) next.latitude = 'Latitud inválida'
    if (Number.isNaN(Number(longitude))) next.longitude = 'Longitud inválida'
    if (Number(totalSpaces) < 1) next.totalSpaces = 'Mínimo 1 espacio'
    if (Number(ratePerHour) <= 0) next.ratePerHour = 'Tarifa inválida'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setLoading(true)
    try {
      await onSubmit({
        name: name.trim(),
        address: address.trim(),
        latitude: Number(latitude),
        longitude: Number(longitude),
        totalSpaces: Number(totalSpaces),
        ratePerHour: Number(ratePerHour),
        status,
        schedules: [{ day: scheduleDay, open: scheduleOpen, close: scheduleClose }],
      })
      onClose()
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Editar carril' : 'Nuevo carril'}
      description={
        isEdit
          ? 'Modifica la información del carril.'
          : 'Registra un nuevo carril de estacionamiento.'
      }
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label="Nombre"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
            placeholder="Carril Av. Heroínas"
          />
          <Select
            label="Estado"
            value={status}
            onChange={(e) => setStatus(e.target.value as LaneStatus)}
            options={STATUS_OPTIONS}
          />
        </div>

        <Input
          label="Dirección"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          error={errors.address}
          placeholder="Av. Heroínas entre Ayacucho y Lanza"
        />

        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label="Latitud"
            type="number"
            step="any"
            value={latitude}
            onChange={(e) => setLatitude(e.target.value)}
            error={errors.latitude}
          />
          <Input
            label="Longitud"
            type="number"
            step="any"
            value={longitude}
            onChange={(e) => setLongitude(e.target.value)}
            error={errors.longitude}
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label="Número de espacios"
            type="number"
            min={1}
            max={50}
            value={totalSpaces}
            onChange={(e) => setTotalSpaces(e.target.value)}
            error={errors.totalSpaces}
          />
          <Input
            label="Tarifa por hora (BOB)"
            type="number"
            step="0.5"
            min={0}
            value={ratePerHour}
            onChange={(e) => setRatePerHour(e.target.value)}
            error={errors.ratePerHour}
          />
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <Input
            label="Días"
            value={scheduleDay}
            onChange={(e) => setScheduleDay(e.target.value)}
            placeholder="Lun-Vie"
          />
          <Input
            label="Apertura"
            type="time"
            value={scheduleOpen}
            onChange={(e) => setScheduleOpen(e.target.value)}
          />
          <Input
            label="Cierre"
            type="time"
            value={scheduleClose}
            onChange={(e) => setScheduleClose(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            {isEdit ? 'Guardar cambios' : 'Crear carril'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
