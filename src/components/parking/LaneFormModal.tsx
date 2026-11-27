import { useState } from 'react'
import { Modal } from '../ui/Modal'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import { LocationPicker } from '../map/LocationPicker'
import type { CreateLaneInput, Lane, LaneStatus, LatLng, UpdateLaneInput } from '../../types'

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
  /** Carriles ya registrados: se ven en el mapa como referencia y se pueden buscar por nombre */
  otherLanes?: Lane[]
}

export function LaneFormModal({ open, onClose, onSubmit, lane, otherLanes }: LaneFormModalProps) {
  const isEdit = !!lane
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Editar carril' : 'Nuevo carril'}
      description={isEdit ? 'Modifica la información del carril.' : 'Registra un nuevo carril de estacionamiento.'}
      size="lg"
    >
      {/* El formulario vive dentro del diálogo: cada vez que se abre empieza con los datos del carril elegido */}
      <LaneForm lane={lane} otherLanes={otherLanes} onClose={onClose} onSubmit={onSubmit} />
    </Modal>
  )
}

interface LaneFormProps {
  lane?: Lane | null
  otherLanes?: Lane[]
  onClose: () => void
  onSubmit: (data: CreateLaneInput | UpdateLaneInput) => Promise<void>
}

function LaneForm({ lane, otherLanes, onClose, onSubmit }: LaneFormProps) {
  const isEdit = !!lane
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const [name, setName] = useState(lane?.name ?? '')
  const [address, setAddress] = useState(lane?.address ?? '')
  const [location, setLocation] = useState<LatLng | null>(lane ? { latitude: lane.latitude, longitude: lane.longitude } : null)
  // Si el usuario escribió la dirección a mano, el mapa ya no la pisa
  const [addressTouched, setAddressTouched] = useState(false)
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
    if (!location) next.location = 'Elige la ubicación del carril en el mapa'
    if (Number(totalSpaces) < 1) next.totalSpaces = 'Mínimo 1 espacio'
    if (Number(ratePerHour) <= 0) next.ratePerHour = 'Tarifa inválida'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate() || !location) return

    setLoading(true)
    try {
      await onSubmit({
        name: name.trim(),
        address: address.trim(),
        latitude: location.latitude,
        longitude: location.longitude,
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

      <div>
        <p className="mb-1.5 text-sm font-medium text-ink">Ubicación en el mapa</p>
        <LocationPicker
          value={location}
          error={errors.location}
          others={otherLanes?.filter((other) => other.id !== lane?.id)}
          onChange={(point, meta) => {
            setLocation(point)
            setErrors((current) => ({ ...current, location: '' }))
            if (meta?.address && (!addressTouched || !address.trim())) setAddress(meta.address)
          }}
        />
      </div>

      <Input
        label="Dirección"
        value={address}
        onChange={(e) => {
          setAddress(e.target.value)
          setAddressTouched(true)
        }}
        error={errors.address}
        placeholder="Av. Heroínas entre Ayacucho y Lanza"
        hint="Se completa sola al elegir un punto en el mapa; puedes corregirla."
      />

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
  )
}
