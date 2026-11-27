import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, MoreHorizontal } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { SearchBar } from '../components/ui/SearchBar'
import { LaneStatusBadge } from '../components/ui/StatusBadge'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { IconButton } from '../components/ui/IconButton'
import { Dropdown } from '../components/ui/Dropdown'
import { ConfirmDialog } from '../components/ui/Modal'
import { EmptyState } from '../components/ui/EmptyState'
import { LaneFormModal } from '../components/parking/LaneFormModal'
import { useToast } from '../contexts/ToastContext'
import { lanesService } from '../services/lanes.service'
import { formatCurrency } from '../utils/cn'
import type { CreateLaneInput, Lane, UpdateLaneInput } from '../types'
import { CardGridSkeleton } from '../components/ui/PageSkeletons'

export function LanesPage() {
  const { toast } = useToast()
  const navigate = useNavigate()
  const [lanes, setLanes] = useState<Lane[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const [formOpen, setFormOpen] = useState(false)
  const [editingLane, setEditingLane] = useState<Lane | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Lane | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)

  const loadLanes = () => {
    setLoading(true)
    lanesService
      .getAll()
      .then(setLanes)
      .catch(() => toast('No se pudieron cargar los carriles.', 'error'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadLanes()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = lanes.filter(
    (l) =>
      l.name.toLowerCase().includes(search.toLowerCase()) ||
      l.address.toLowerCase().includes(search.toLowerCase()),
  )

  const openCreate = () => {
    setEditingLane(null)
    setFormOpen(true)
  }

  const openEdit = (lane: Lane) => {
    setEditingLane(lane)
    setFormOpen(true)
  }

  const handleSubmit = async (data: CreateLaneInput | UpdateLaneInput) => {
    try {
      if (editingLane) {
        await lanesService.updateLane(editingLane.id, data as UpdateLaneInput)
        toast('Carril actualizado correctamente.', 'success')
      } else {
        await lanesService.createLane(data as CreateLaneInput)
        toast('Carril creado correctamente.', 'success')
      }
      loadLanes()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al guardar el carril.', 'error')
      throw err
    }
  }

  const handleToggleStatus = async (lane: Lane) => {
    const nextStatus = lane.status === 'active' ? 'inactive' : 'active'
    try {
      await lanesService.setLaneStatus(lane.id, nextStatus)
      toast(
        nextStatus === 'active' ? 'Carril activado.' : 'Carril desactivado.',
        'success',
      )
      loadLanes()
    } catch {
      toast('No se pudo cambiar el estado del carril.', 'error')
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleteLoading(true)
    try {
      await lanesService.deleteLane(deleteTarget.id)
      toast('Carril eliminado.', 'success')
      setDeleteTarget(null)
      loadLanes()
    } catch {
      toast('No se pudo eliminar el carril.', 'error')
    } finally {
      setDeleteLoading(false)
    }
  }

  if (loading) return <CardGridSkeleton label="Cargando carriles" />

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Carriles"
        description="Gestión de carriles de estacionamiento tarifado."
        action={
          <Button className="gap-2" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Nuevo carril
          </Button>
        }
      />

      <div className="mb-4">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Buscar carriles..."
          className="max-w-sm"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No se encontraron carriles"
          description={
            lanes.length === 0
              ? 'Todavía no hay carriles registrados. Crea el primero para comenzar.'
              : 'Intenta con otro término de búsqueda.'
          }
          action={
            lanes.length === 0
              ? { label: 'Nuevo carril', onClick: openCreate }
              : undefined
          }
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="px-5 py-3 font-medium text-text-secondary">Nombre</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Dirección</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Espacios</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Disponibles</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Tarifa</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Estado</th>
                  <th scope="col" className="px-5 py-3 font-medium text-text-secondary"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((lane) => (
                  <tr
                    key={lane.id}
                    className="border-b border-border hover:bg-surface-muted/50 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/lanes/${lane.id}`}
                        className="font-medium text-ink hover:text-primary transition-colors"
                      >
                        {lane.name}
                      </Link>
                    </td>
                    <td className="px-5 py-3.5 text-text-secondary">{lane.address}</td>
                    <td className="px-5 py-3.5">{lane.totalSpaces}</td>
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-primary">{lane.availableSpaces}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      {formatCurrency(lane.ratePerHour, lane.currency)}/h
                    </td>
                    <td className="px-5 py-3.5">
                      <LaneStatusBadge status={lane.status} />
                    </td>
                    <td className="px-5 py-3.5">
                      <Dropdown
                        trigger={
                          <IconButton label="Acciones del carril" size="sm">
                            <MoreHorizontal className="h-4 w-4" />
                          </IconButton>
                        }
                        items={[
                          {
                            label: 'Ver detalles',
                            onClick: () => navigate(`/lanes/${lane.id}`),
                          },
                          { label: 'Editar', onClick: () => openEdit(lane) },
                          {
                            label: lane.status === 'active' ? 'Desactivar' : 'Activar',
                            onClick: () => handleToggleStatus(lane),
                          },
                          {
                            label: 'Eliminar',
                            variant: 'danger',
                            onClick: () => setDeleteTarget(lane),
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

      <LaneFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={handleSubmit}
        lane={editingLane}
        otherLanes={lanes}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Eliminar carril"
        message={`¿Seguro que deseas eliminar "${deleteTarget?.name}"? Esta acción no se puede deshacer y eliminará también sus espacios asociados.`}
        confirmLabel="Eliminar"
        variant="danger"
        loading={deleteLoading}
      />
    </div>
  )
}
