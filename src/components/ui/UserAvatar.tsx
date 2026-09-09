import { cn } from '../../utils/cn'

interface UserAvatarProps {
  name: string
  photoURL?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizeClasses = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-2xl',
}

export function UserAvatar({ name, photoURL, size = 'md', className }: UserAvatarProps) {
  const initial = name.charAt(0).toUpperCase()

  if (photoURL) {
    return (
      <img
        src={photoURL}
        alt={name}
        className={cn('rounded-full object-cover', sizeClasses[size], className)}
      />
    )
  }

  return (
    <div
      className={cn(
        'rounded-full bg-primary/10 text-primary font-semibold flex items-center justify-center shrink-0',
        sizeClasses[size],
        className,
      )}
      aria-hidden="true"
    >
      {initial}
    </div>
  )
}
