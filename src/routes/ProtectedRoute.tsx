import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import type { UserRole } from '../types'
import { LoadingState } from '../components/ui/EmptyState'

interface ProtectedRouteProps {
  children: React.ReactNode
  roles?: UserRole[]
}

export function ProtectedRoute({ children, roles }: ProtectedRouteProps) {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingState />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (roles && !roles.includes(user.role)) {
    const redirect = user.role === 'conductor' ? '/map' : '/dashboard'
    return <Navigate to={redirect} replace />
  }

  return <>{children}</>
}

export function RoleRedirect() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingState />
      </div>
    )
  }

  if (!user) return <Navigate to="/login" replace />

  const redirect = user.role === 'conductor' ? '/map' : '/dashboard'
  return <Navigate to={redirect} replace />
}
