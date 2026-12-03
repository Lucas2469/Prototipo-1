import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from '../contexts/AuthContext'
import { ToastProvider } from '../contexts/ToastContext'
import { ProtectedRoute, RoleRedirect } from './ProtectedRoute'
import { StorageNotice } from '../components/legal/StorageNotice'
import { AppLoader } from '../components/brand/AppLoader'
// Las pantallas públicas también se cargan bajo demanda: la portada no descarga el formulario de
// acceso ni el de registro, y el inicio de sesión no descarga la escena 3D de la portada.
// El panel (barra lateral, notificaciones, datos en vivo) solo se descarga al entrar con sesión
const AppShell = lazy(() => import('../components/layout/AppShell').then((m) => ({ default: m.AppShell })))
const LandingPage = lazy(() => import('../pages/LandingPage').then((m) => ({ default: m.LandingPage })))
const LoginPage = lazy(() => import('../pages/LoginPage').then((m) => ({ default: m.LoginPage })))
const RegisterPage = lazy(() => import('../pages/RegisterPage').then((m) => ({ default: m.RegisterPage })))
const ForgotPasswordPage = lazy(() => import('../pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })))
const NotFoundPage = lazy(() => import('../pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))
const PrivacyPage = lazy(() => import('../pages/legal/PrivacyPage').then((m) => ({ default: m.PrivacyPage })))
const TermsPage = lazy(() => import('../pages/legal/TermsPage').then((m) => ({ default: m.TermsPage })))
const CameraSignPage = lazy(() => import('../pages/legal/CameraSignPage').then((m) => ({ default: m.CameraSignPage })))
const DashboardPage = lazy(() => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const MapPage = lazy(() => import('../pages/MapPage').then((m) => ({ default: m.MapPage })))
const LanesPage = lazy(() => import('../pages/LanesPage').then((m) => ({ default: m.LanesPage })))
const LaneDetailPage = lazy(() => import('../pages/LaneDetailPage').then((m) => ({ default: m.LaneDetailPage })))
const SpacesPage = lazy(() => import('../pages/SpacesPage').then((m) => ({ default: m.SpacesPage })))
const CamerasPage = lazy(() => import('../pages/CamerasPage').then((m) => ({ default: m.CamerasPage })))
const LotMaquetaPage = lazy(() => import('../pages/LotMaquetaPage').then((m) => ({ default: m.LotMaquetaPage })))
const CameraConnectPage = lazy(() => import('../pages/CameraConnectPage').then((m) => ({ default: m.CameraConnectPage })))
const CameraMappingPage = lazy(() => import('../pages/CameraMappingPage').then((m) => ({ default: m.CameraMappingPage })))
const ContingencyPage = lazy(() => import('../pages/ContingencyPage').then((m) => ({ default: m.ContingencyPage })))
const MisplacedVehiclesPage = lazy(() => import('../pages/MisplacedVehiclesPage').then((m) => ({ default: m.MisplacedVehiclesPage })))
const NotificationsPage = lazy(() => import('../pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })))
const ProfilePage = lazy(() => import('../pages/ProfilePage').then((m) => ({ default: m.ProfilePage })))
const UsersPage = lazy(() => import('../pages/UsersPage').then((m) => ({ default: m.UsersPage })))
const RatesPage = lazy(() => import('../pages/RatesPage').then((m) => ({ default: m.RatesPage })))
const SchedulesPage = lazy(() => import('../pages/SchedulesPage').then((m) => ({ default: m.SchedulesPage })))
const OccupancyPage = lazy(() => import('../pages/OccupancyPage').then((m) => ({ default: m.OccupancyPage })))
const AlertsPage = lazy(() => import('../pages/AlertsPage').then((m) => ({ default: m.AlertsPage })))
const ReportsPage = lazy(() => import('../pages/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const StatisticsPage = lazy(() => import('../pages/StatisticsPage').then((m) => ({ default: m.StatisticsPage })))
const SettingsPage = lazy(() => import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))

const ADMIN_ROLES = ['admin_carril', 'admin_sistema'] as const

export function AppRoutes() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Suspense fallback={<AppLoader fullScreen message="Cargando…" />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/privacidad" element={<Suspense fallback={null}><PrivacyPage /></Suspense>} />
            <Route path="/terminos" element={<Suspense fallback={null}><TermsPage /></Suspense>} />
            <Route path="/aviso-camaras" element={<Suspense fallback={null}><CameraSignPage /></Suspense>} />

            <Route element={<AppShell />}>
              <Route path="/home" element={<RoleRedirect />} />

              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/map"
                element={
                  <ProtectedRoute>
                    <MapPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/lanes"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <LanesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/lanes/:id"
                element={
                  <ProtectedRoute>
                    <LaneDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/spaces"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <SpacesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/contingency"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <ContingencyPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cameras"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <CamerasPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/maqueta"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <LotMaquetaPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cameras/connect"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <CameraConnectPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cameras/:id"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <CameraMappingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/misplaced-vehicles"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <MisplacedVehiclesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <NotificationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/users"
                element={
                  <ProtectedRoute roles={['admin_sistema']}>
                    <UsersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/rates"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <RatesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/schedules"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <SchedulesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/occupancy"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <OccupancyPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/alerts"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <AlertsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/statistics"
                element={
                  <ProtectedRoute roles={[...ADMIN_ROLES]}>
                    <StatisticsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute roles={['admin_sistema']}>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          </Suspense>
          <StorageNotice />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
