import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { cn } from '../../utils/cn'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  fullWidth?: boolean
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-on-primary hover:bg-primary-dark neu-raised-sm active:neu-inset-sm active:translate-y-px',
  secondary:
    'bg-dark text-white hover:bg-dark-secondary neu-raised-sm active:neu-inset-sm active:translate-y-px',
  ghost: 'bg-transparent text-ink hover:bg-surface-muted active:neu-inset-sm',
  danger:
    'bg-danger text-on-danger hover:bg-danger/90 neu-raised-sm active:neu-inset-sm active:translate-y-px',
  outline:
    'bg-surface text-ink neu-raised-xs hover:text-primary active:neu-inset-sm active:translate-y-px',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
}

const baseClasses = [
  'inline-flex items-center justify-center rounded-lg font-medium transition-all duration-(--duration-base)',
  'disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none disabled:active:translate-y-0',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
].join(' ')

/** Clases de un botón, para aplicarlas a un enlace (un <a> no debe contener un <button>) */
export function buttonClasses({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; fullWidth?: boolean; className?: string } = {}) {
  return cn(baseClasses, variants[variant], sizes[size], fullWidth && 'w-full', className)
}

/** Enlace de navegación con aspecto de botón */
export function ButtonLink({
  variant,
  size,
  fullWidth,
  className,
  ...props
}: LinkProps & { variant?: ButtonVariant; size?: ButtonSize; fullWidth?: boolean }) {
  return <Link className={buttonClasses({ variant, size, fullWidth, className })} {...props} />
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      loading = false,
      fullWidth = false,
      disabled,
      children,
      ...props
    },
    ref,
  ) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  ),
)

Button.displayName = 'Button'
