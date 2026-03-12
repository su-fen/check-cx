import { useState, useEffect } from 'react'
import { Plus, Pencil, Trash2, ChevronDown } from 'lucide-react'
import { authFetch } from '../../lib/auth'

interface Endpoint {
  id: string
  name: string
  type: string
  model: string
  endpoint_url: string
  api_key: string
  api_key_header?: string
  api_key_value_template?: string
  request_header: Record<string, string> | null
  request_header_group?: string | null
  metadata: Record<string, unknown> | null
  metadata_group?: string | null
  group_name: string
  enabled: boolean
  is_maintenance: boolean
}

interface Group {
  name: string
  tag: string
}

interface PayloadGroup {
  name: string
}

const typeColors: Record<string, string> = {
  openai: 'bg-emerald-50 text-emerald-700',
  anthropic: 'bg-purple-50 text-purple-700',
  gemini: 'bg-blue-50 text-blue-700',
}

export default function EndpointsManage() {
  const defaultAPIKeyConfig = (type: string) => {
    if (type === 'anthropic') {
      return { api_key_header: 'x-api-key', api_key_value_template: '{APIKEY}' }
    }
    return { api_key_header: 'Authorization', api_key_value_template: 'Bearer {APIKEY}' }
  }

  type APIKeyHeaderPreset = 'authorization_bearer' | 'x-api-key' | 'custom'

  const inferAPIKeyHeaderPreset = (header?: string, valueTemplate?: string): APIKeyHeaderPreset => {
    const normalizedHeader = (header || '').trim().toLowerCase()
    const normalizedTemplate = (valueTemplate || '').trim()
    if (normalizedHeader === 'authorization' && normalizedTemplate === 'Bearer {APIKEY}') return 'authorization_bearer'
    if (normalizedHeader === 'x-api-key' && normalizedTemplate === '{APIKEY}') return 'x-api-key'
    return 'custom'
  }

  const [endpoints, setEndpoints] = useState<Endpoint[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [requestHeaderGroups, setRequestHeaderGroups] = useState<PayloadGroup[]>([])
  const [metadataGroups, setMetadataGroups] = useState<PayloadGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [filterGroup, setFilterGroup] = useState('')
  const [filterType, setFilterType] = useState('')
  const [groupMaintenanceLoading, setGroupMaintenanceLoading] = useState(false)
  const [apiKeyHeaderPreset, setApiKeyHeaderPreset] = useState<APIKeyHeaderPreset>(() => {
    const defaults = defaultAPIKeyConfig('openai')
    return inferAPIKeyHeaderPreset(defaults.api_key_header, defaults.api_key_value_template)
  })

  const [form, setForm] = useState({
    name: '',
    type: 'openai',
    model: '',
    endpoint_url: '',
    api_key: '',
    ...defaultAPIKeyConfig('openai'),
    request_header: '{}',
    request_header_group: '',
    metadata: '{}',
    metadata_group: '',
    group_name: '',
    enabled: true,
    is_maintenance: false,
  })

  const loadData = async () => {
    try {
      const [epsRes, groupsRes, rhRes, mdRes] = await Promise.all([
        authFetch('/api/v1/admin/endpoints'),
        authFetch('/api/v1/admin/groups'),
        authFetch('/api/v1/admin/request-header-groups'),
        authFetch('/api/v1/admin/metadata-groups'),
      ])
      if (epsRes.ok) setEndpoints(await epsRes.json())
      if (groupsRes.ok) setGroups(await groupsRes.json())
      if (rhRes.ok) setRequestHeaderGroups(await rhRes.json())
      if (mdRes.ok) setMetadataGroups(await mdRes.json())
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const formatJSONField = (field: 'request_header' | 'metadata', label: string) => {
    setForm((prev) => {
      const raw = (prev[field] || '').toString()
      const trimmed = raw.trim()
      if (trimmed === '') {
        return { ...prev, [field]: '{}' }
      }

      try {
        const parsed = JSON.parse(raw)
        const pretty = JSON.stringify(parsed, null, 2)
        return { ...prev, [field]: pretty }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        alert(`${label} JSON 格式错误，无法格式化：${msg}`)
        return prev
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    let parsedHeaders: unknown = null
    let parsedMetadata: unknown = null
    try { parsedHeaders = JSON.parse(form.request_header) } catch { /* ignore */ }
    try { parsedMetadata = JSON.parse(form.metadata) } catch { /* ignore */ }

    const body = JSON.stringify({
      name: form.name,
      type: form.type,
      model: form.model,
      endpoint_url: form.endpoint_url,
      api_key: form.api_key,
      api_key_header: form.api_key_header,
      api_key_value_template: form.api_key_value_template,
      request_header: parsedHeaders,
      request_header_group: form.request_header_group,
      metadata: parsedMetadata,
      metadata_group: form.metadata_group,
      group_name: form.group_name,
      enabled: form.enabled,
      is_maintenance: form.is_maintenance,
    })
    const method = editingId ? 'PUT' : 'POST'
    const url = editingId ? `/api/v1/admin/endpoints/${editingId}` : '/api/v1/admin/endpoints'
    await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    resetForm()
    loadData()
  }

  const handleDelete = async (id: string) => {
    if (!confirm('确认删除此端点？')) return
    await authFetch(`/api/v1/admin/endpoints/${id}`, { method: 'DELETE' })
    loadData()
  }

  const handleEdit = (ep: Endpoint) => {
    const inferred = {
      ...defaultAPIKeyConfig(ep.type),
      api_key_header: ep.api_key_header || defaultAPIKeyConfig(ep.type).api_key_header,
      api_key_value_template: ep.api_key_value_template || defaultAPIKeyConfig(ep.type).api_key_value_template,
    }
    setEditingId(ep.id)
    setApiKeyHeaderPreset(inferAPIKeyHeaderPreset(inferred.api_key_header, inferred.api_key_value_template))
    setForm({
      name: ep.name,
      type: ep.type,
      model: ep.model,
      endpoint_url: ep.endpoint_url || '',
      api_key: ep.api_key || '',
      api_key_header: inferred.api_key_header,
      api_key_value_template: inferred.api_key_value_template,
      request_header: JSON.stringify(ep.request_header || {}, null, 2),
      request_header_group: ep.request_header_group || '',
      metadata: JSON.stringify(ep.metadata || {}, null, 2),
      metadata_group: ep.metadata_group || '',
      group_name: ep.group_name,
      enabled: ep.enabled,
      is_maintenance: ep.is_maintenance,
    })
    setShowForm(true)
  }

  const handleToggleEnabled = async (ep: Endpoint) => {
    await authFetch(`/api/v1/admin/endpoints/${ep.id}/toggle`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !ep.enabled }),
    })
    loadData()
  }

  const handleSetGroupMaintenance = async (maintenance: boolean) => {
    if (!filterGroup) return

    const actionLabel = maintenance ? '维护' : '取消维护'
    if (!confirm(`确认${actionLabel}分组「${filterGroup}」下所有端点？`)) return

    setGroupMaintenanceLoading(true)
    try {
      await authFetch(`/api/v1/admin/groups/${encodeURIComponent(filterGroup)}/maintenance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_maintenance: maintenance }),
      })
    } finally {
      setGroupMaintenanceLoading(false)
      loadData()
    }
  }

  const resetForm = () => {
    setShowForm(false)
    setEditingId(null)
    setApiKeyHeaderPreset(inferAPIKeyHeaderPreset(defaultAPIKeyConfig('openai').api_key_header, defaultAPIKeyConfig('openai').api_key_value_template))
    setForm({
      name: '',
      type: 'openai',
      model: '',
      endpoint_url: '',
      api_key: '',
      ...defaultAPIKeyConfig('openai'),
      request_header: '{}',
      request_header_group: '',
      metadata: '{}',
      metadata_group: '',
      group_name: '',
      enabled: true,
      is_maintenance: false,
    })
  }

  const filtered = endpoints.filter((ep) => {
    if (filterGroup && ep.group_name !== filterGroup) return false
    if (filterType && ep.type !== filterType) return false
    return true
  })

  const types = [...new Set(endpoints.map((e) => e.type))]

  const inputClass = "w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors"
  const labelClass = "block text-xs font-medium text-[var(--text-secondary)] mb-1.5"

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">端点管理</h1>
          <p className="text-sm text-[var(--text-secondary)]">管理服务 API 端点信息，包括类型/模型/密钥/元数据</p>
        </div>
        <button
          onClick={() => { resetForm(); setShowForm(true) }}
          className="flex items-center gap-2 px-5 h-10 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" />
          添加端点
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-3">
        <div className="relative">
          <select
            value={filterGroup}
            onChange={(e) => setFilterGroup(e.target.value)}
            className="appearance-none pl-3.5 pr-8 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors"
          >
            <option value="">全部分组</option>
            {groups.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
          </select>
          <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)] pointer-events-none" />
        </div>
        <div className="relative">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="appearance-none pl-3.5 pr-8 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors"
          >
            <option value="">全部类型</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)] pointer-events-none" />
        </div>
        {filterGroup && (
          <>
            <button
              onClick={() => handleSetGroupMaintenance(true)}
              disabled={groupMaintenanceLoading}
              className="px-3.5 py-2 text-sm rounded-lg bg-[var(--status-yellow-bg)] text-[var(--status-yellow)] border border-yellow-200 hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
            >
              {groupMaintenanceLoading ? '处理中...' : '一键维护'}
            </button>
            <button
              onClick={() => handleSetGroupMaintenance(false)}
              disabled={groupMaintenanceLoading}
              className="px-3.5 py-2 text-sm rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-card)] hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {groupMaintenanceLoading ? '处理中...' : '取消维护'}
            </button>
          </>
        )}
      </div>

      {/* Form Card */}
      {showForm && (
        <form onSubmit={handleSubmit} className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>名称</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} required />
            </div>
            <div>
              <label className={labelClass}>类型</label>
              <select
                value={form.type}
                onChange={(e) => {
                  const nextType = e.target.value
                  const defaults = defaultAPIKeyConfig(nextType)
                  setForm({ ...form, type: nextType, ...defaults })
                  setApiKeyHeaderPreset(inferAPIKeyHeaderPreset(defaults.api_key_header, defaults.api_key_value_template))
                }}
                className={inputClass}
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="gemini">Gemini</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>模型</label>
              <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className={inputClass} required />
            </div>
            <div>
              <label className={labelClass}>端点 URL</label>
              <input value={form.endpoint_url} onChange={(e) => setForm({ ...form, endpoint_url: e.target.value })} placeholder="https://api.example.com/v1/chat/completions" className={inputClass} required />
            </div>
            <div>
              <label className={labelClass}>API Key</label>
              <div className="flex gap-2">
                <input
                  value={form.api_key}
                  onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                  type="password"
                  className={`flex-1 px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors`}
                />
                <select
                  value={apiKeyHeaderPreset}
                  onChange={(e) => {
                    const preset = e.target.value as APIKeyHeaderPreset
                    setApiKeyHeaderPreset(preset)
                    if (preset === 'authorization_bearer') {
                      setForm({ ...form, api_key_header: 'Authorization', api_key_value_template: 'Bearer {APIKEY}' })
                      return
                    }
                    if (preset === 'x-api-key') {
                      setForm({ ...form, api_key_header: 'x-api-key', api_key_value_template: '{APIKEY}' })
                      return
                    }
                    const defaults = defaultAPIKeyConfig(form.type)
                    setForm({
                      ...form,
                      api_key_header: form.api_key_header || defaults.api_key_header,
                      api_key_value_template: form.api_key_value_template || defaults.api_key_value_template,
                    })
                  }}
                  className="w-44 px-2 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors"
                  title="选择 API Key 放入哪个请求头"
                >
                  <option value="authorization_bearer">Authorization (Bearer)</option>
                  <option value="x-api-key">x-api-key</option>
                  <option value="custom">自定义</option>
                </select>
              </div>
              {apiKeyHeaderPreset === 'custom' && (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelClass}>API Key 请求头名</label>
                      <input value={form.api_key_header} onChange={(e) => setForm({ ...form, api_key_header: e.target.value })} placeholder="x-api-key" className={inputClass} />
                    </div>
                    <div>
                      <label className={labelClass}>API Key 值模板</label>
                      <input value={form.api_key_value_template} onChange={(e) => setForm({ ...form, api_key_value_template: e.target.value })} placeholder="{APIKEY}" className={inputClass} />
                    </div>
                  </div>
                  <div className="text-xs text-[var(--text-tertiary)]">
                    模板中使用 <span className="font-mono">{'{APIKEY}'}</span> 作为占位符；若不包含则会自动在末尾拼接。
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className={labelClass}>所属分组</label>
              <select value={form.group_name} onChange={(e) => setForm({ ...form, group_name: e.target.value })} className={inputClass} required>
                <option value="">选择分组</option>
                {groups.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Header 分组</label>
              <select value={form.request_header_group} onChange={(e) => setForm({ ...form, request_header_group: e.target.value })} className={inputClass}>
                <option value="">不使用</option>
                {requestHeaderGroups.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Metadata 分组</label>
              <select value={form.metadata_group} onChange={(e) => setForm({ ...form, metadata_group: e.target.value })} className={inputClass}>
                <option value="">不使用</option>
                {metadataGroups.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={`text-xs font-medium text-[var(--text-secondary)]`}>自定义 Headers (JSON)</label>
              <button
                type="button"
                onClick={() => formatJSONField('request_header', '自定义 Headers')}
                className="px-2.5 py-1 text-xs rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-gray-50 transition-colors"
              >
                格式化
              </button>
            </div>
            <textarea
              value={form.request_header}
              onChange={(e) => setForm({ ...form, request_header: e.target.value })}
              rows={5}
              placeholder='{"User-Agent": "my-client/1.0"}'
              className={`${inputClass} font-mono resize-y`}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={`text-xs font-medium text-[var(--text-secondary)]`}>Metadata (JSON)</label>
              <button
                type="button"
                onClick={() => formatJSONField('metadata', 'Metadata')}
                className="px-2.5 py-1 text-xs rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-gray-50 transition-colors"
              >
                格式化
              </button>
            </div>
            <textarea
              value={form.metadata}
              onChange={(e) => setForm({ ...form, metadata: e.target.value })}
              rows={5}
              className={`${inputClass} font-mono resize-y`}
            />
          </div>
          <div className="flex items-center gap-5">
            <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
              <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} className="rounded accent-[var(--accent-teal)]" />
              启用
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
              <input type="checkbox" checked={form.is_maintenance} onChange={(e) => setForm({ ...form, is_maintenance: e.target.checked })} className="rounded accent-[var(--accent-teal)]" />
              维护模式
            </label>
          </div>
          <div className="flex gap-3">
            <button type="submit" className="px-5 py-2 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity">
              {editingId ? '更新' : '创建'}
            </button>
            <button type="button" onClick={resetForm} className="px-5 py-2 border border-[var(--border-default)] text-sm text-[var(--text-secondary)] rounded-lg hover:bg-gray-50 transition-colors">
              取消
            </button>
          </div>
        </form>
      )}

      {/* Table Card */}
      <div className="min-h-[20rem] flex-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] overflow-hidden">
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0">
            <div className="flex items-center h-12 px-6 bg-[#F9FAFB] text-xs font-medium text-[var(--text-secondary)]">
              <div className="w-[15%]">名称</div>
              <div className="w-[10%]">类型</div>
              <div className="w-[15%]">模型</div>
              <div className="w-[12%]">分组</div>
              <div className="w-[23%]">URL</div>
              <div className="w-[13%]">状态</div>
              <div className="w-[12%] text-right">操作</div>
            </div>
            <div className="h-px bg-[var(--border-subtle)]" />
          </div>

          <div className="min-h-0 overflow-y-auto">
            {loading ? (
              <div className="px-6 py-12 text-center text-sm text-[var(--text-tertiary)]">加载中...</div>
            ) : filtered.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[var(--text-tertiary)]">暂无端点</div>
            ) : (
              filtered.map((ep, i) => (
                <div key={ep.id}>
                  <div className="flex items-center h-14 px-6 hover:bg-gray-50/50 transition-colors">
                    <div className="w-[15%] text-sm font-medium text-[var(--text-primary)] truncate pr-2">{ep.name}</div>
                    <div className="w-[10%]">
                      <span className={`text-xs px-2.5 py-1 rounded-md font-medium ${typeColors[ep.type] || 'bg-gray-100 text-gray-600'}`}>
                        {ep.type}
                      </span>
                    </div>
                    <div className="w-[15%] font-mono text-xs text-[var(--text-secondary)] truncate pr-2">{ep.model}</div>
                    <div className="w-[12%] text-sm text-[var(--text-secondary)] truncate pr-2">{ep.group_name}</div>
                    <div className="w-[23%] text-xs text-[var(--text-tertiary)] truncate pr-2" title={ep.endpoint_url}>{ep.endpoint_url}</div>
                    <div className="w-[13%] flex items-center gap-1.5">
                      <button
                        onClick={() => handleToggleEnabled(ep)}
                        className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors ${
                          ep.enabled
                            ? 'bg-[var(--status-green-bg)] text-[var(--status-green)]'
                            : 'bg-gray-100 text-[var(--text-tertiary)]'
                        }`}
                      >
                        {ep.enabled ? '已启用' : '已禁用'}
                      </button>
                      {ep.is_maintenance && (
                        <span className="text-xs px-2 py-1 rounded-md bg-[var(--status-yellow-bg)] text-[var(--status-yellow)] font-medium">维护中</span>
                      )}
                    </div>
                    <div className="w-[12%] flex items-center justify-end gap-1">
                      <button onClick={() => handleEdit(ep)} className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded-md hover:bg-gray-100 transition-colors">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDelete(ep.id)} className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--status-red)] rounded-md hover:bg-red-50 transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {i < filtered.length - 1 && <div className="h-px bg-[var(--border-subtle)]" />}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
