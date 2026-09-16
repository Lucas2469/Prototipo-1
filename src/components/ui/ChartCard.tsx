import { Card, CardHeader } from './Card'
import { cn } from '../../utils/cn'

interface ChartCardProps {
  title: string
  description?: string
  children: React.ReactNode
  action?: React.ReactNode
  className?: string
  height?: number
}

export function ChartCard({
  title,
  description,
  children,
  action,
  className,
  height = 260,
}: ChartCardProps) {
  return (
    <Card className={className}>
      <CardHeader title={title} description={description} action={action} />
      <div className={cn('w-full')} style={{ height }}>
        {children}
      </div>
    </Card>
  )
}
