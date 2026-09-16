import { Construction } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { EmptyState } from '../components/ui/EmptyState'

interface PlaceholderPageProps {
  title: string
  description: string
}

export function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <div className="animate-fade-in">
      <PageHeader title={title} description={description} />
      <EmptyState
        icon={<Construction className="h-7 w-7" />}
        title="Módulo en desarrollo"
        description="Esta sección estará disponible cuando el backend correspondiente esté implementado."
      />
    </div>
  )
}
