import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Upload, Download, Play, RefreshCw, AlertTriangle } from 'lucide-react'
import { authFetch } from '../../lib/auth'
import { DEFAULT_SITE_TITLE, emitSiteTitleUpdate, normalizeSiteTitle } from '../../lib/site'

type MessageState = {
  type: 'success' | 'error'
  text: string
}

type BulkMaintenanceResponse = {
  affected?: number
}

type ClearHistoryResponse = {
  deleted_logs?: number
}

type AppSettingsResponse = {
  check_interval_minutes?: number
  check_timeout_seconds?: number
  ping_timeout_seconds?: number
  check_concurrency?: number
  admin_base_path?: string
  site_title?: string
  announcement_enabled?: boolean
  announcement_title?: string
  announcement_message?: string
}

export default function Settings() {
  const navigate = useNavigate()
  const [message, setMessage] = useState<MessageState | null>(null)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [checkIntervalMinutes, setCheckIntervalMinutes] = useState(5)
  const [checkTimeoutSeconds, setCheckTimeoutSeconds] = useState(30)
  const [pingTimeoutSeconds, setPingTimeoutSeconds] = useState(5)
  const [checkConcurrency, setCheckConcurrency] = useState(20)
  const [adminBasePath, setAdminBasePath] = useState('/admin')
  const [siteTitle, setSiteTitle] = useState(DEFAULT_SITE_TITLE)
  const [announcementEnabled, setAnnouncementEnabled] = useState(false)
  const [announcementTitle, setAnnouncementTitle] = useState('')
  const [announcementMessage, setAnnouncementMessage] = useState('')
  const [maintenanceLoading, setMaintenanceLoading] = useState<'enable' | 'disable' | null>(null)
  const [historyClearLoading, setHistoryClearLoading] = useState(false)

  const getErrorMessage = async (res: Response, fallback: string) => {
    try {
      const data = await res.json() as { error?: string }
      return data.error || fallback
    } catch {
      return fallback
    }
  }

  useEffect(() => {
    let active = true

    const load = async () => {
      try {
        const res = await authFetch('/api/v1/admin/settings')
        if (!res.ok) {
          if (!active) return
          setMessage({ type: 'error', text: await getErrorMessage(res, '加载检测设置失败') })
          return
        }
        const data = (await res.json()) as AppSettingsResponse

        if (!active) return
        if (typeof data.check_interval_minutes === 'number') setCheckIntervalMinutes(data.check_interval_minutes)
        if (typeof data.check_timeout_seconds === 'number') setCheckTimeoutSeconds(data.check_timeout_seconds)
        if (typeof data.ping_timeout_seconds === 'number') setPingTimeoutSeconds(data.ping_timeout_seconds)
        if (typeof data.check_concurrency === 'number') setCheckConcurrency(data.check_concurrency)
        if (typeof data.admin_base_path === 'string' && data.admin_base_path.trim() !== '') setAdminBasePath(data.admin_base_path)
        if (typeof data.site_title === 'string') {
          setSiteTitle(data.site_title)
          emitSiteTitleUpdate(data.site_title)
        }
        if (typeof data.announcement_enabled === 'boolean') setAnnouncementEnabled(data.announcement_enabled)
        if (typeof data.announcement_title === 'string') setAnnouncementTitle(data.announcement_title)
        if (typeof data.announcement_message === 'string') setAnnouncementMessage(data.announcement_message)
      } catch {
        if (!active) return
        setMessage({ type: 'error', text: '加载检测设置失败' })
      } finally {
        if (!active) return
        setSettingsLoading(false)
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [])

  const normalizeAdminBasePath = (input: string) => {
    let value = input.trim()
    if (value.length > 1) value = value.replace(/\/+$/, '')
    if (value !== '' && !value.startsWith('/')) value = `/${value}`
    return value
  }

  const isValidAdminBasePath = (value: string) => /^\/[A-Za-z0-9_-]+$/.test(value)

  const handleSaveSettings = async () => {
    const previousBasePath = adminBasePath
    setMessage(null)
    setSettingsSaving(true)

    try {
      const normalizedBasePath = normalizeAdminBasePath(adminBasePath)
      const normalizedSiteTitle = normalizeSiteTitle(siteTitle)
      const normalizedAnnouncementTitle = announcementTitle.trim()
      const normalizedAnnouncementMessage = announcementMessage.trim()

      if (!isValidAdminBasePath(normalizedBasePath)) {
        setMessage({ type: 'error', text: '后台路由必须匹配 ^/[A-Za-z0-9_-]+$（例如 /admin 或 /secret-admin）' })
        return
      }
      if (announcementEnabled && normalizedAnnouncementMessage === '') {
        setMessage({ type: 'error', text: '启用公告时必须填写公告内容' })
        return
      }

      const res = await authFetch('/api/v1/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          check_interval_minutes: Math.max(1, Math.floor(checkIntervalMinutes)),
          check_timeout_seconds: Math.max(1, Math.floor(checkTimeoutSeconds)),
          ping_timeout_seconds: Math.max(1, Math.floor(pingTimeoutSeconds)),
          check_concurrency: Math.max(1, Math.floor(checkConcurrency)),
          admin_base_path: normalizedBasePath,
          site_title: normalizedSiteTitle,
          announcement_enabled: announcementEnabled,
          announcement_title: normalizedAnnouncementTitle,
          announcement_message: normalizedAnnouncementMessage,
        }),
      })

      if (!res.ok) {
        setMessage({ type: 'error', text: await getErrorMessage(res, '保存检测设置失败') })
        return
      }

      const data = (await res.json()) as AppSettingsResponse

      if (typeof data.check_interval_minutes === 'number') setCheckIntervalMinutes(data.check_interval_minutes)
      if (typeof data.check_timeout_seconds === 'number') setCheckTimeoutSeconds(data.check_timeout_seconds)
      if (typeof data.ping_timeout_seconds === 'number') setPingTimeoutSeconds(data.ping_timeout_seconds)
      if (typeof data.check_concurrency === 'number') setCheckConcurrency(data.check_concurrency)
      if (typeof data.admin_base_path === 'string' && data.admin_base_path.trim() !== '') setAdminBasePath(data.admin_base_path)
      if (typeof data.site_title === 'string') {
        setSiteTitle(data.site_title)
        emitSiteTitleUpdate(data.site_title)
      }
      if (typeof data.announcement_enabled === 'boolean') setAnnouncementEnabled(data.announcement_enabled)
      if (typeof data.announcement_title === 'string') setAnnouncementTitle(data.announcement_title)
      if (typeof data.announcement_message === 'string') setAnnouncementMessage(data.announcement_message)

      setMessage({ type: 'success', text: '检测设置已保存并立即生效' })

      const savedBasePath = typeof data.admin_base_path === 'string' ? data.admin_base_path : normalizedBasePath
      if (savedBasePath && savedBasePath !== previousBasePath) {
        navigate(`${savedBasePath}/settings`, { replace: true })
      }
    } catch {
      setMessage({ type: 'error', text: '保存检测设置失败' })
    } finally {
      setSettingsSaving(false)
    }
  }

  const triggerFullCheck = async () => {
    setMessage(null)
    const res = await authFetch('/api/v1/admin/check/trigger', { method: 'POST' })
    setMessage({
      type: res.ok ? 'success' : 'error',
      text: res.ok ? '全量检测已触发' : '触发失败',
    })
  }

  const triggerSingleCheck = async () => {
    const id = prompt('输入端点 ID:')
    if (!id) return
    setMessage(null)
    const res = await authFetch(`/api/v1/admin/check/trigger/${id}`, { method: 'POST' })
    setMessage({
      type: res.ok ? 'success' : 'error',
      text: res.ok ? '单点检测已触发' : '触发失败',
    })
  }

  const handleSetAllMaintenance = async (maintenance: boolean) => {
    const actionLabel = maintenance ? '开启' : '关闭'
    if (!confirm(`确认${actionLabel}全站维护？`)) return

    setMessage(null)
    setMaintenanceLoading(maintenance ? 'enable' : 'disable')

    try {
      const res = await authFetch('/api/v1/admin/maintenance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_maintenance: maintenance }),
      })

      if (!res.ok) {
        setMessage({
          type: 'error',
          text: await getErrorMessage(res, `${actionLabel}全站维护失败`),
        })
        return
      }

      const data = await res.json() as BulkMaintenanceResponse
      const affectedLabel = typeof data.affected === 'number' ? `，已更新 ${data.affected} 个端点` : ''

      setMessage({
        type: 'success',
        text: `${actionLabel}全站维护成功${affectedLabel}`,
      })
    } catch {
      setMessage({
        type: 'error',
        text: `${actionLabel}全站维护失败`,
      })
    } finally {
      setMaintenanceLoading(null)
    }
  }

  const handleClearAllHistory = async () => {
    if (!confirm('确认清空整站所有端点的检测日志？')) return
    if (!confirm('此操作不可恢复，将永久删除所有端点的历史检测记录，确认继续？')) return

    setMessage(null)
    setHistoryClearLoading(true)

    try {
      const res = await authFetch('/api/v1/admin/history', { method: 'DELETE' })

      if (!res.ok) {
        setMessage({
          type: 'error',
          text: await getErrorMessage(res, '清空整站日志失败'),
        })
        return
      }

      const data = await res.json() as ClearHistoryResponse
      const deletedLabel = typeof data.deleted_logs === 'number' ? `，已删除 ${data.deleted_logs} 条日志` : ''
      setMessage({
        type: 'success',
        text: `清空整站日志成功${deletedLabel}`,
      })
    } catch {
      setMessage({
        type: 'error',
        text: '清空整站日志失败',
      })
    } finally {
      setHistoryClearLoading(false)
    }
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    setMessage(null)
    const res = await authFetch('/api/v1/admin/import', { method: 'POST', body: formData })
    setMessage({
      type: res.ok ? 'success' : 'error',
      text: res.ok ? '导入成功' : '导入失败',
    })
    e.target.value = ''
  }

  const handleExport = async () => {
    const res = await authFetch('/api/v1/admin/export')
    if (!res.ok) {
      setMessage({ type: 'error', text: '导出失败' })
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'check-cx-export.json'
    a.click()
    URL.revokeObjectURL(url)
    setMessage({ type: 'success', text: '导出成功' })
  }

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Page Header */}
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">检测设置</h1>
        <p className="text-sm text-[var(--text-secondary)]">配置检测参数、维护模式与数据导入导出</p>
      </div>

      {/* Message */}
      {message && (
        <div className={`px-4 py-3 rounded-lg text-sm font-medium ${
          message.type === 'error'
            ? 'bg-[var(--status-red-bg)] text-[var(--status-red)]'
            : 'bg-[var(--status-green-bg)] text-[var(--status-green)]'
        }`}>
          {message.text}
        </div>
      )}

      {/* Runtime Settings Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">检测参数</h3>
          <p className="text-sm text-[var(--text-tertiary)]">保存后将立即生效，无需重启服务</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">检测周期（分钟）</label>
            <input
              type="number"
              min={1}
              value={checkIntervalMinutes}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setCheckIntervalMinutes(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">检测超时（秒）</label>
            <input
              type="number"
              min={1}
              value={checkTimeoutSeconds}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setCheckTimeoutSeconds(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">PING 超时（秒）</label>
            <input
              type="number"
              min={1}
              value={pingTimeoutSeconds}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setPingTimeoutSeconds(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">检测并发</label>
            <input
              type="number"
              min={1}
              value={checkConcurrency}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setCheckConcurrency(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-xs font-medium text-[var(--text-secondary)]">后台面板路由</label>
            <input
              type="text"
              value={adminBasePath}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setAdminBasePath(e.target.value)}
              placeholder="/admin"
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
            <p className="text-xs text-[var(--text-tertiary)]">
              仅支持单段路径，例如 <span className="font-mono">/admin</span> 或 <span className="font-mono">/secret-admin</span>。
            </p>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-xs font-medium text-[var(--text-secondary)]">网站标题</label>
            <input
              type="text"
              value={siteTitle}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setSiteTitle(e.target.value)}
              placeholder={DEFAULT_SITE_TITLE}
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
            <p className="text-xs text-[var(--text-tertiary)]">会显示在浏览器标签页；留空时自动回退为 {DEFAULT_SITE_TITLE}。</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => void handleSaveSettings()}
            disabled={settingsLoading || settingsSaving}
            className="px-4 py-2.5 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity"
          >
            {settingsSaving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">全站公告</h3>
            <p className="text-sm text-[var(--text-tertiary)]">会展示在监控首页搜索分组区域左侧，所有访客可见</p>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={announcementEnabled}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setAnnouncementEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-default)] text-[var(--accent-teal)] focus:ring-[var(--accent-teal)]/20"
            />
            启用公告
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">公告标题</label>
            <input
              type="text"
              value={announcementTitle}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setAnnouncementTitle(e.target.value)}
              placeholder="例如：服务维护通知"
              className="w-full h-10 px-3 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
            <p className="text-xs text-[var(--text-tertiary)]">标题可留空，前台会显示默认“系统公告”。</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">公告内容</label>
            <textarea
              rows={4}
              value={announcementMessage}
              disabled={settingsLoading || settingsSaving}
              onChange={(e) => setAnnouncementMessage(e.target.value)}
              placeholder="输入需要在前台展示的公告内容，支持换行。"
              className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-default)] bg-white text-sm text-[var(--text-primary)] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20 disabled:opacity-60"
            />
            <p className="text-xs text-[var(--text-tertiary)]">启用公告时必须填写内容；关闭开关后前台会隐藏公告。</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => void handleSaveSettings()}
            disabled={settingsLoading || settingsSaving}
            className="px-4 py-2.5 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity"
          >
            {settingsSaving ? '保存中...' : '保存公告设置'}
          </button>
          <span className="text-xs text-[var(--text-tertiary)]">公告与检测参数共用同一套保存逻辑，提交后立即生效。</span>
        </div>
      </div>

      {/* Manual Detection Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">手动检测</h3>
          <p className="text-sm text-[var(--text-tertiary)]">立即触发检测任务，验证端点可用性状态</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={triggerFullCheck}
            className="flex items-center gap-2 px-4 py-2.5 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
          >
            <RefreshCw className="w-4 h-4" />
            全量检测
          </button>
          <button
            onClick={triggerSingleCheck}
            className="flex items-center gap-2 px-4 py-2.5 border border-[var(--border-default)] text-sm text-[var(--text-primary)] rounded-lg hover:bg-gray-50 transition-colors"
          >
            <Play className="w-4 h-4" />
            单点检测
          </button>
        </div>
      </div>

      {/* Global Maintenance Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">全站维护</h3>
          <p className="text-sm text-[var(--text-tertiary)]">批量将所有端点切换到维护状态，或一键恢复</p>
        </div>
        <div className="flex items-start gap-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg">
          <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
          <p className="text-xs text-amber-700">此操作会影响所有端点的维护状态，请谨慎使用。</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => void handleSetAllMaintenance(true)}
            disabled={maintenanceLoading !== null}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 text-white text-sm font-medium rounded-lg hover:bg-amber-600 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {maintenanceLoading === 'enable' ? '开启中...' : '启用全站维护'}
          </button>
          <button
            onClick={() => void handleSetAllMaintenance(false)}
            disabled={maintenanceLoading !== null}
            className="flex items-center gap-2 px-4 py-2.5 border border-[var(--border-default)] text-sm text-[var(--text-primary)] rounded-lg hover:bg-gray-50 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {maintenanceLoading === 'disable' ? '关闭中...' : '关闭全站维护'}
          </button>
        </div>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">日志清理</h3>
          <p className="text-sm text-[var(--text-tertiary)]">一键清空全站所有端点的历史检测记录，不影响当前端点配置</p>
        </div>
        <div className="flex items-start gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-lg">
          <AlertTriangle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
          <p className="text-xs text-red-700">该操作会永久删除所有检测日志，且无法恢复，请确认后执行。</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => void handleClearAllHistory()}
            disabled={historyClearLoading}
            className="flex items-center gap-2 px-4 py-2.5 bg-red-500 text-white text-sm font-medium rounded-lg hover:bg-red-600 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {historyClearLoading ? '清空中...' : '清空整站日志'}
          </button>
        </div>
      </div>

      {/* Data Import/Export Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">数据导入 / 导出</h3>
          <p className="text-sm text-[var(--text-tertiary)]">以 JSON 格式导入或导出端点与分组配置数据</p>
        </div>
        <div className="flex gap-3">
          <label className="flex items-center gap-2 px-4 py-2.5 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 cursor-pointer transition-opacity">
            <Upload className="w-4 h-4" />
            导入 JSON
            <input type="file" accept=".json" onChange={handleImport} className="hidden" />
          </label>
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2.5 border border-[var(--border-default)] text-sm text-[var(--text-primary)] rounded-lg hover:bg-gray-50 transition-colors"
          >
            <Download className="w-4 h-4" />
            导出 JSON
          </button>
        </div>
      </div>
    </div>
  )
}
