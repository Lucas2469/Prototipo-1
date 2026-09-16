import { cn } from '../../utils/cn'

type BadgeVariant = 'default' | 'primary' | 'success' | 'danger' | 'warning' | 'neutral'

interface BadgeProps {
  children: React.ReactNode
  variant?: BadgeVariant
  className?: string
}

const variants: Record<BadgeVariant, string> = {
  default: 'bg-surface-muted text-ink',
  primary: 'bg-primary/10 text-primary',
  success: 'bg-primary/10 text-primary',
  danger: 'bg-danger/10 text-danger',
  warning: 'bg-black/5 text-ink border border-black/10',
  neutral: 'bg-surface-muted text-text-secondary',
}

export function Badge({ children, variant = 'default', className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        variants[variant],
        className,
      )}
    >
      {children}
    </span>
  )
}
