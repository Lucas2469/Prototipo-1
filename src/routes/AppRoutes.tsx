import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from '../contexts/AuthContext'
import { ToastProvider } from '../contexts/ToastContext'
import { AppShell } from '../components/layout/AppShell'
import { ProtectedRoute, RoleRedirect } from './ProtectedRoute'
import { LandingPage } from '../pages/LandingPage'
import { LoginPage } from '../pages/LoginPage'
import { RegisterPage } from '../pages/RegisterPage'
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage'
import { DashboardPage } from '../pages/DashboardPage'
import { MapPage } from '../pages/MapPage'
import { LanesPage } from '../pages/LanesPage'
import { LaneDetailPage } from '../pages/LaneDetailPage'
import { SpacesPage } from '../pages/SpacesPage'
import { CamerasPage } from '../pages/CamerasPage'
import { CameraConnectPage } from '../pages/CameraConnectPage'
import { CameraMappingPage } from '../pages/CameraMappingPage'
import { ContingencyPage } from '../pages/ContingencyPage'
import { MisplacedVehiclesPage } from '../pages/MisplacedVehiclesPage'
import { NotificationsPage } from '../pages/NotificationsPage'
import { ProfilePage } from '../pages/ProfilePage'
import { UsersPage } from '../pages/UsersPage'
import { RatesPage } from '../pages/RatesPage'
import { SchedulesPage } from '../pages/SchedulesPage'
import { OccupancyPage } from '../pages/OccupancyPage'
import { AlertsPage } from '../pages/AlertsPage'
import { ReportsPage } from '../pages/ReportsPage'
import { StatisticsPage } from '../pages/StatisticsPage'
import { SettingsPage } from '../pages/SettingsPage'

const ADMIN_ROLES = ['admin_carril', 'admin_sistema'] as const

export function AppRoutes() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />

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

            <Route path="*" element={<RoleRedirect />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
