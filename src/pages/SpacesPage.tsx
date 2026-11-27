import { useEffect, useState } from 'react'
import { Plus, MoreHorizontal } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { SearchBar } from '../components/ui/SearchBar'
import { Select } from '../components/ui/Select'
import { StatusBadge } from '../components/ui/StatusBadge'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { IconButton } from '../components/ui/IconButton'
import { Dropdown } from '../components/ui/Dropdown'
import { ConfirmDialog } from '../components/ui/Modal'
import { EmptyState } from '../components/ui/EmptyState'
import { SpaceFormModal } from '../components/parking/SpaceFormModal'
import { useToast } from '../contexts/ToastContext'
import { lanesService } from '../services/lanes.service'
import { formatDate } from '../utils/cn'
import type { CreateSpaceInput, Lane, ParkingSpace, UpdateSpaceInput } from '../types'
import { TablePageSkeleton } from '../components/ui/PageSkeletons'

export function SpacesPage() {
  const { toast } = useToast()
  const [lanes, setLanes] = useState<Lane[]>([])
  const [spaces, setSpaces] = useState<ParkingSpace[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [laneFilter, setLaneFilter] = useState('all')

  const [formOpen, setFormOpen] = useState(false)
  const [editingSpace, setEditingSpace] = useState<ParkingSpace | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ParkingSpace | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)

  const loadAll = () => {
    setLoading(true)
    lanesService
      .getAll()
      .then(async (lanesData) => {
        setLanes(lanesData)
        const allSpaces = await Promise.all(
          lanesData.map((l) => lanesService.getSpaces(l.id)),
        )
        setSpaces(allSpaces.flat())
      })
      .catch(() => toast('No se pudieron cargar los espacios.', 'error'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = spaces.filter((s) => {
    const matchSearch =
      s.label.includes(search) ||
      lanes.find((l) => l.id === s.laneId)?.name.toLowerCase().includes(search.toLowerCase())
    const matchLane = laneFilter === 'all' || s.laneId === laneFilter
    return matchSearch && matchLane
  })

  const openCreate = () => {
    setEditingSpace(null)
    setFormOpen(true)
  }

  const openEdit = (space: ParkingSpace) => {
    setEditingSpace(space)
    setFormOpen(true)
  }

  const handleSubmit = async (data: CreateSpaceInput | UpdateSpaceInput) => {
    try {
      if (editingSpace) {
        await lanesService.updateSpace(editingSpace.id, data as UpdateSpaceInput)
        toast('Espacio actualizado correctamente.', 'success')
      } else {
        await lanesService.createSpace(data as CreateSpaceInput)
        toast('Espacio creado correctamente.', 'success')
      }
      loadAll()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al guardar el espacio.', 'error')
      throw err
    }
  }

  const handleToggleActive = async (space: ParkingSpace) => {
    const nextStatus = space.status === 'available' ? 'occupied' : 'available'
    try {
      await lanesService.updateSpace(space.id, { status: nextStatus, isManualOverride: true })
      toast('Estado del espacio actualizado.', 'success')
      loadAll()
    } catch {
      toast('No se pudo cambiar el estado del espacio.', 'error')
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleteLoading(true)
    try {
      await lanesService.deleteSpace(deleteTarget.id)
      toast('Espacio eliminado.', 'success')
      setDeleteTarget(null)
      loadAll()
    } catch {
      toast('No se pudo eliminar el espacio.', 'error')
    } finally {
      setDeleteLoading(false)
    }
  }

  if (loading) return <TablePageSkeleton label="Cargando espacios" columns={5} />

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Espacios"
        description="Gestión y visualización de espacios de estacionamiento."
        action={
          <Button className="gap-2" onClick={openCreate} disabled={lanes.length === 0}>
            <Plus className="h-4 w-4" />
            Nuevo espacio
          </Button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Buscar espacios..."
          className="max-w-sm"
        />
        <Select
          aria-label="Filtrar por carril"
          value={laneFilter}
          onChange={(e) => setLaneFilter(e.target.value)}
          options={[
            { value: 'all', label: 'Todos los carriles' },
            ...lanes.map((l) => ({ value: l.id, label: l.name })),
          ]}
          className="max-w-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No se encontraron espacios"
          description={
            spaces.length === 0
              ? 'Todavía no hay espacios registrados. Crea un carril primero y luego agrega espacios.'
              : 'Intenta con otro término de búsqueda o filtro.'
          }
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="px-5 py-3 font-medium text-text-secondary">Espacio</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Carril</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Estado</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Última actualización</th>
                  <th scope="col" className="px-5 py-3 font-medium text-text-secondary"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((space) => (
                  <tr
                    key={space.id}
                    className="border-b border-border hover:bg-surface-muted/50 transition-colors"
                  >
                    <td className="px-5 py-3.5 font-medium">{space.label}</td>
                    <td className="px-5 py-3.5 text-text-secondary">
                      {lanes.find((l) => l.id === space.laneId)?.name}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={space.status} />
                    </td>
                    <td className="px-5 py-3.5 text-text-secondary">
                      {space.lastUpdated ? formatDate(space.lastUpdated) : '—'}
                    </td>
                    <td className="px-5 py-3.5">
                      <Dropdown
                        trigger={
                          <IconButton label="Acciones del espacio" size="sm">
                            <MoreHorizontal className="h-4 w-4" />
                          </IconButton>
                        }
                        items={[
                          { label: 'Editar', onClick: () => openEdit(space) },
                          {
                            label:
                              space.status === 'available'
                                ? 'Marcar como ocupado'
                                : 'Marcar como disponible',
                            onClick: () => handleToggleActive(space),
                          },
                          {
                            label: 'Eliminar',
                            variant: 'danger',
                            onClick: () => setDeleteTarget(space),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <SpaceFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={handleSubmit}
        space={editingSpace}
        lanes={lanes}
        defaultLaneId={laneFilter !== 'all' ? laneFilter : undefined}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Eliminar espacio"
        message={`¿Seguro que deseas eliminar el espacio "${deleteTarget?.label}"? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar"
        variant="danger"
        loading={deleteLoading}
      />
    </div>
  )
}
