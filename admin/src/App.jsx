import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import Layout from './components/Layout.jsx'
import { Skeleton, SkeletonRow } from './components/Skeleton.jsx'

// Code-split every page: the login screen no longer downloads the
// whole CMS, and each admin screen loads on first visit.
const Login = lazy(() => import('./pages/Login.jsx'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'))
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'))
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'))
const Analytics = lazy(() => import('./pages/Analytics.jsx'))
const Calendar = lazy(() => import('./pages/Calendar.jsx'))
const Jobs = lazy(() => import('./pages/Jobs.jsx'))
const JobForm = lazy(() => import('./pages/JobForm.jsx'))
const Applications = lazy(() => import('./pages/Applications.jsx'))
const Articles = lazy(() => import('./pages/Articles.jsx'))
const ArticleForm = lazy(() => import('./pages/ArticleForm.jsx'))
const Enquiries = lazy(() => import('./pages/Enquiries.jsx'))
const Users = lazy(() => import('./pages/Users.jsx'))
const AuditLog = lazy(() => import('./pages/AuditLog.jsx'))
const ChangePassword = lazy(() => import('./pages/ChangePassword.jsx'))

function PageFallback() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading page" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Skeleton width="180px" height="24px" radius="6px" />
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
        {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={4} />)}
      </div>
      <span className="visually-hidden">Loading…</span>
    </div>
  )
}

function PrivateRoute({ children }) {
  const { token } = useAuth()
  const location = useLocation()
  if (token) return children
  const from = location.pathname + location.search
  return <Navigate to="/login" replace state={{ from }} />
}

/** Users and Audit Log are admin-only; editors get a plain explanation. */
function AdminRoute({ children }) {
  const { user } = useAuth()
  const isAdmin = !user?.role || user.role === 'admin'
  if (isAdmin) return children
  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 600, color: 'var(--primary)', marginBottom: 12 }}>Admins only</h1>
      <p style={{ color: 'var(--text-muted)', lineHeight: 1.65, maxWidth: 520 }}>
        Your editor account cannot open this page. Ask an admin if you need access.
      </p>
      <p style={{ marginTop: 18 }}>
        <Link to="/dashboard" style={{
          display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '10px 20px',
          background: 'var(--primary)', color: '#fff', borderRadius: 'var(--radius)', fontWeight: 600,
        }}>Go to Dashboard</Link>
      </p>
    </div>
  )
}

function NotFound() {
  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 600, color: 'var(--primary)', marginBottom: 12 }}>Page not found</h1>
      <p style={{ color: 'var(--text-muted)', lineHeight: 1.65, maxWidth: 520 }}>
        This page does not exist, or the link is old. Nothing was changed.
      </p>
      <p style={{ marginTop: 18 }}>
        <Link to="/dashboard" style={{
          display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '10px 20px',
          background: 'var(--primary)', color: '#fff', borderRadius: 'var(--radius)', fontWeight: 600,
        }}>Go to Dashboard</Link>
      </p>
    </div>
  )
}

/** New page starts at the top, with focus at the top for keyboard users. */
function RouteScrollFocus() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
    const main = document.getElementById('main-content')
    if (main) main.focus({ preventScroll: true })
  }, [pathname])
  return null
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <RouteScrollFocus />
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="calendar" element={<Calendar />} />
              <Route path="jobs" element={<Jobs />} />
              <Route path="jobs/new" element={<JobForm />} />
              <Route path="jobs/:id/edit" element={<JobForm />} />
              <Route path="applications" element={<Applications />} />
              <Route path="articles" element={<Articles />} />
              <Route path="articles/new" element={<ArticleForm />} />
              <Route path="articles/:id/edit" element={<ArticleForm />} />
              <Route path="enquiries" element={<Enquiries />} />
              <Route path="users" element={<AdminRoute><Users /></AdminRoute>} />
              <Route path="users/new" element={<Navigate to="/users" replace />} />
              <Route path="users/:id/edit" element={<Navigate to="/users" replace />} />
              <Route path="audit-log" element={<AdminRoute><AuditLog /></AdminRoute>} />
              <Route path="security" element={<ChangePassword />} />
              <Route path="change-password" element={<Navigate to="/security" replace />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}
