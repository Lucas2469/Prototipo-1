import {
  Skeleton,
  SkeletonChart,
  SkeletonList,
  SkeletonPageHeader,
  SkeletonRegion,
  SkeletonStatGrid,
  SkeletonTable,
} from './Skeleton'

/** Esqueletos por tipo de pantalla: reservan el mismo espacio que el contenido final */

export function DashboardSkeleton() {
  return (
    <SkeletonRegion label="Cargando el dashboard">
      <SkeletonPageHeader />
      <SkeletonStatGrid count={4} />
      <div className="mt-4">
        <SkeletonStatGrid count={4} />
      </div>
      <div className="grid lg:grid-cols-2 gap-6 mt-6">
        <SkeletonChart />
        <SkeletonChart />
      </div>
    </SkeletonRegion>
  )
}

export function TablePageSkeleton({
  label = 'Cargando datos',
  withAction = true,
  rows = 6,
  columns = 5,
}: {
  label?: string
  withAction?: boolean
  rows?: number
  columns?: number
}) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonPageHeader withAction={withAction} />
      <div className="flex flex-wrap gap-3 mb-4" aria-hidden="true">
        <Skeleton className="h-10 w-full max-w-sm" />
        <Skeleton className="h-10 w-48" />
      </div>
      <SkeletonTable rows={rows} columns={columns} />
    </SkeletonRegion>
  )
}

export function ListPageSkeleton({ label = 'Cargando lista', rows = 5 }: { label?: string; rows?: number }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonPageHeader />
      <SkeletonList rows={rows} />
    </SkeletonRegion>
  )
}

export function CardGridSkeleton({ label = 'Cargando', count = 6 }: { label?: string; count?: number }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonPageHeader withAction />
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="bg-surface rounded-2xl neu-raised-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
            <Skeleton className="h-3 w-3/4" />
            <div className="grid grid-cols-3 gap-3">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  )
}

export function MapSkeleton() {
  return (
    <SkeletonRegion label="Cargando el mapa de carriles">
      <SkeletonPageHeader />
      <div className="grid lg:grid-cols-[1fr_22rem] gap-6" aria-hidden="true">
        <Skeleton className="h-[28rem] rounded-xl" />
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="bg-surface rounded-2xl neu-raised-sm p-4 space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonRegion>
  )
}

export function ChartsPageSkeleton({ label = 'Cargando gráficos' }: { label?: string }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonPageHeader />
      <SkeletonStatGrid count={4} />
      <div className="grid lg:grid-cols-2 gap-6 mt-6">
        <SkeletonChart />
        <SkeletonChart />
      </div>
    </SkeletonRegion>
  )
}
