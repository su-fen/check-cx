import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom'
import Dashboard from './pages/Dashboard'
import Login from './pages/admin/Login'
import AdminLayout from './pages/admin/AdminLayout'
import GroupsManage from './pages/admin/GroupsManage'
import EndpointsManage from './pages/admin/EndpointsManage'
import MetadataManage from './pages/admin/MetadataManage'
import Settings from './pages/admin/Settings'
import GroupDetail from './pages/GroupDetail'
import ProtectedRoute from './components/admin/ProtectedRoute'
import AdminBaseGate from './components/admin/AdminBaseGate'
import { fetchPublicSiteSettings } from './lib/api'
import { applySiteTitle, DEFAULT_SITE_TITLE, subscribeSiteTitleUpdates } from './lib/site'

function AdminProtectedLayout() {
  const { adminBase } = useParams()
  const loginPath = `/${adminBase ?? 'admin'}/login`
  return (
    <ProtectedRoute loginPath={loginPath}>
      <AdminLayout />
    </ProtectedRoute>
  )
}

export default function App() {
  useEffect(() => {
    let active = true
    applySiteTitle(DEFAULT_SITE_TITLE)

    const unsubscribe = subscribeSiteTitleUpdates((title) => {
      applySiteTitle(title)
    })

    const loadSiteTitle = async () => {
      try {
        const data = await fetchPublicSiteSettings()
        if (!active) return
        applySiteTitle(data.site_title)
      } catch {
        // Keep the default title when the settings API is unavailable.
      }
    }

    void loadSiteTitle()

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/group/:groupName" element={<GroupDetail />} />
        <Route path="/:adminBase" element={<AdminBaseGate />}>
          <Route path="login" element={<Login />} />
          <Route element={<AdminProtectedLayout />}>
            <Route index element={<Navigate to="groups" replace />} />
            <Route path="groups" element={<GroupsManage />} />
            <Route path="endpoints" element={<EndpointsManage />} />
            <Route path="metadata" element={<MetadataManage />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
