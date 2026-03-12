import { useEffect, useState } from 'react'
import { Braces, List, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { authFetch } from '../../lib/auth'

type RequestHeaderGroup = {
  name: string
  request_header: Record<string, string> | null
  created_at?: string
  updated_at?: string
}

type MetadataGroup = {
  name: string
  metadata: Record<string, unknown> | null
  created_at?: string
  updated_at?: string
}

type MessageState = {
  type: 'success' | 'error'
  text: string
}

type TabKey = 'request-header' | 'metadata'

function parseJsonObject(text: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = text.trim()
  if (!trimmed) return { ok: true, value: {} }
  try {
    const value: unknown = JSON.parse(trimmed)
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, error: '必须是 JSON Object，例如 {}' }
    }
    return { ok: true, value: value as Record<string, unknown> }
  } catch (error) {
    return { ok: false, error: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}` }
  }
}

function validateHeaderValues(obj: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(obj)) {
    if (!key) return 'Header key 不能为空'
    if (value === null) continue
    if (typeof value !== 'string') return `Header 值必须是字符串：${key}`
  }
  return null
}

function formatDateTime(value?: string): string {
  if (!value) return '刚刚更新'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function summarizeObjectKeys(obj: Record<string, unknown> | null | undefined): string {
  const keys = Object.keys(obj || {})
  if (keys.length === 0) return '空对象'
  const visibleKeys = keys.slice(0, 3).join(' · ')
  return keys.length > 3 ? `${visibleKeys} +${keys.length - 3}` : visibleKeys
}

function countObjectKeys(obj: Record<string, unknown> | null | undefined): number {
  return Object.keys(obj || {}).length
}

async function getErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json() as { error?: string }
    return data.error || fallback
  } catch {
    return fallback
  }
}

type TemplateTabButtonProps = {
  active: boolean
  count: number
  description: string
  icon: LucideIcon
  label: string
  onClick: () => void
}

function TemplateTabButton({ active, count, description, icon: Icon, label, onClick }: TemplateTabButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl border px-5 py-4 text-left transition-all ${
        active
          ? 'border-[var(--accent-teal)] bg-[var(--accent-teal)]/10 shadow-[0_16px_40px_rgba(15,23,42,0.06)]'
          : 'border-[var(--border-default)] bg-white/70 hover:border-[var(--accent-teal)]/35 hover:bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
            active ? 'bg-[var(--accent-teal)] text-white' : 'bg-slate-100 text-[var(--text-secondary)]'
          }`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-semibold text-[var(--text-primary)]">{label}</div>
            <p className="text-xs leading-5 text-[var(--text-secondary)]">{description}</p>
          </div>
        </div>
        <div className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
          active ? 'bg-white/80 text-[var(--accent-teal)]' : 'bg-slate-100 text-[var(--text-secondary)]'
        }`}>
          {count}
        </div>
      </div>
    </button>
  )
}

const inputClass = 'w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] transition-colors focus:border-[var(--accent-teal)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/20'
const labelClass = 'mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]'

export default function MetadataManage() {
  const [activeTab, setActiveTab] = useState<TabKey>('request-header')
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<MessageState | null>(null)

  const [headerGroups, setHeaderGroups] = useState<RequestHeaderGroup[]>([])
  const [metadataGroups, setMetadataGroups] = useState<MetadataGroup[]>([])

  const [editingHeaderName, setEditingHeaderName] = useState<string | null>(null)
  const [headerName, setHeaderName] = useState('')
  const [headerJson, setHeaderJson] = useState('{}')

  const [editingMetadataName, setEditingMetadataName] = useState<string | null>(null)
  const [metadataName, setMetadataName] = useState('')
  const [metadataJson, setMetadataJson] = useState('{}')

  const loadAll = async () => {
    setLoading(true)
    try {
      const [headerRes, metadataRes] = await Promise.all([
        authFetch('/api/v1/admin/request-header-groups'),
        authFetch('/api/v1/admin/metadata-groups'),
      ])

      if (!headerRes.ok) {
        throw new Error(await getErrorMessage(headerRes, '加载 Request Header 分组失败'))
      }

      if (!metadataRes.ok) {
        throw new Error(await getErrorMessage(metadataRes, '加载 Metadata 分组失败'))
      }

      setHeaderGroups(await headerRes.json())
      setMetadataGroups(await metadataRes.json())
      return true
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : '加载失败，请检查后端服务与登录状态',
      })
      return false
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  const resetHeaderForm = () => {
    setEditingHeaderName(null)
    setHeaderName('')
    setHeaderJson('{}')
  }

  const resetMetadataForm = () => {
    setEditingMetadataName(null)
    setMetadataName('')
    setMetadataJson('{}')
  }

  const formatJsonField = (
    label: string,
    value: string,
    setter: (nextValue: string) => void,
    validator?: (obj: Record<string, unknown>) => string | null,
  ) => {
    setMessage(null)

    const parsed = parseJsonObject(value)
    if (!parsed.ok) {
      setMessage({ type: 'error', text: `${label} 格式化失败：${parsed.error}` })
      return
    }

    if (validator) {
      const validationError = validator(parsed.value)
      if (validationError) {
        setMessage({ type: 'error', text: `${label} 格式化失败：${validationError}` })
        return
      }
    }

    setter(JSON.stringify(parsed.value, null, 2))
  }

  const submitHeaderGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)

    const nextName = headerName.trim()
    if (!editingHeaderName && !nextName) {
      setMessage({ type: 'error', text: '分组名称不能为空' })
      return
    }

    const parsed = parseJsonObject(headerJson)
    if (!parsed.ok) {
      setMessage({ type: 'error', text: parsed.error })
      return
    }

    const validationError = validateHeaderValues(parsed.value)
    if (validationError) {
      setMessage({ type: 'error', text: validationError })
      return
    }

    const method = editingHeaderName ? 'PUT' : 'POST'
    const url = editingHeaderName
      ? `/api/v1/admin/request-header-groups/${encodeURIComponent(editingHeaderName)}`
      : '/api/v1/admin/request-header-groups'
    const body = editingHeaderName
      ? { request_header: parsed.value }
      : { name: nextName, request_header: parsed.value }

    const res = await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      setMessage({
        type: 'error',
        text: await getErrorMessage(res, `${editingHeaderName ? '更新' : '创建'} Request Header 分组失败`),
      })
      return
    }

    const successName = editingHeaderName || nextName
    resetHeaderForm()
    const refreshed = await loadAll()
    if (refreshed) {
      setMessage({
        type: 'success',
        text: `已${editingHeaderName ? '更新' : '创建'} Request Header 分组「${successName}」`,
      })
    }
  }

  const submitMetadataGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)

    const nextName = metadataName.trim()
    if (!editingMetadataName && !nextName) {
      setMessage({ type: 'error', text: '分组名称不能为空' })
      return
    }

    const parsed = parseJsonObject(metadataJson)
    if (!parsed.ok) {
      setMessage({ type: 'error', text: parsed.error })
      return
    }

    const method = editingMetadataName ? 'PUT' : 'POST'
    const url = editingMetadataName
      ? `/api/v1/admin/metadata-groups/${encodeURIComponent(editingMetadataName)}`
      : '/api/v1/admin/metadata-groups'
    const body = editingMetadataName
      ? { metadata: parsed.value }
      : { name: nextName, metadata: parsed.value }

    const res = await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      setMessage({
        type: 'error',
        text: await getErrorMessage(res, `${editingMetadataName ? '更新' : '创建'} Metadata 分组失败`),
      })
      return
    }

    const successName = editingMetadataName || nextName
    resetMetadataForm()
    const refreshed = await loadAll()
    if (refreshed) {
      setMessage({
        type: 'success',
        text: `已${editingMetadataName ? '更新' : '创建'} Metadata 分组「${successName}」`,
      })
    }
  }

  const editHeaderGroup = (group: RequestHeaderGroup) => {
    setActiveTab('request-header')
    setMessage(null)
    setEditingHeaderName(group.name)
    setHeaderName(group.name)
    setHeaderJson(JSON.stringify(group.request_header || {}, null, 2))
  }

  const editMetadataGroup = (group: MetadataGroup) => {
    setActiveTab('metadata')
    setMessage(null)
    setEditingMetadataName(group.name)
    setMetadataName(group.name)
    setMetadataJson(JSON.stringify(group.metadata || {}, null, 2))
  }

  const deleteHeaderGroup = async (name: string) => {
    if (!confirm(`确认删除 request_header 分组 "${name}"？`)) return
    setMessage(null)
    const res = await authFetch(`/api/v1/admin/request-header-groups/${encodeURIComponent(name)}`, { method: 'DELETE' })
    if (!res.ok) {
      setMessage({
        type: 'error',
        text: await getErrorMessage(res, `删除 Request Header 分组「${name}」失败`),
      })
      return
    }

    if (editingHeaderName === name) resetHeaderForm()
    const refreshed = await loadAll()
    if (refreshed) {
      setMessage({
        type: 'success',
        text: `已删除 Request Header 分组「${name}」`,
      })
    }
  }

  const deleteMetadataGroup = async (name: string) => {
    if (!confirm(`确认删除 metadata 分组 "${name}"？`)) return
    setMessage(null)
    const res = await authFetch(`/api/v1/admin/metadata-groups/${encodeURIComponent(name)}`, { method: 'DELETE' })
    if (!res.ok) {
      setMessage({
        type: 'error',
        text: await getErrorMessage(res, `删除 Metadata 分组「${name}」失败`),
      })
      return
    }

    if (editingMetadataName === name) resetMetadataForm()
    const refreshed = await loadAll()
    if (refreshed) {
      setMessage({
        type: 'success',
        text: `已删除 Metadata 分组「${name}」`,
      })
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      <div className="overflow-hidden rounded-[28px] border border-[var(--border-default)] bg-[radial-gradient(circle_at_top_left,rgba(45,212,191,0.18),transparent_38%),linear-gradient(135deg,rgba(255,255,255,0.98),rgba(248,250,252,0.92))] p-6 shadow-[0_20px_60px_rgba(15,23,42,0.06)]">
        <div className="max-w-3xl space-y-3">
          <div className="inline-flex items-center rounded-full border border-white/70 bg-white/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-[var(--accent-teal)] shadow-sm backdrop-blur">
            Templates Studio
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)]">元数据管理</h1>
            <p className="max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
              把 Request Header 模板与 Metadata 模板拆成独立工作区。左侧集中浏览分组列表，右侧专注编辑 JSON 内容，减少来回跳转时的认知负担。
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-2">
          <TemplateTabButton
            active={activeTab === 'request-header'}
            count={headerGroups.length}
            description="管理通用请求头模板，适合授权、版本号与环境标记等固定头部。"
            icon={List}
            label="Request Header 分组"
            onClick={() => setActiveTab('request-header')}
          />
          <TemplateTabButton
            active={activeTab === 'metadata'}
            count={metadataGroups.length}
            description="管理附加 metadata 模板，适合标签、能力描述与补充配置等结构化信息。"
            icon={Braces}
            label="Metadata 分组"
            onClick={() => setActiveTab('metadata')}
          />
        </div>
      </div>

      {message && (
        <div className={`rounded-2xl border px-4 py-3 text-sm font-medium shadow-sm ${
          message.type === 'error'
            ? 'border-[var(--status-red)]/15 bg-[var(--status-red-bg)] text-[var(--status-red)]'
            : 'border-[var(--status-green)]/15 bg-[var(--status-green-bg)] text-[var(--status-green)]'
        }`}>
          {message.text}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] py-20 text-center text-sm text-[var(--text-tertiary)]">
          正在加载分组数据...
        </div>
      ) : activeTab === 'request-header' ? (
        <div className="grid gap-6 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,3fr)_minmax(360px,8fr)]">
          <section className="rounded-[26px] border border-[var(--border-default)] bg-[var(--bg-card)] p-6 shadow-sm xl:flex xl:min-h-0 xl:flex-col xl:overflow-hidden">
            <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="text-lg font-semibold text-[var(--text-primary)]">Request Header 列表</div>
                <p className="text-sm text-[var(--text-secondary)]">点击左侧分组即可在右侧直接编辑，适合高频维护请求头模板。</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('request-header')
                  resetHeaderForm()
                  setMessage(null)
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" />
                新建分组
              </button>
            </div>

            <div className="mt-5 space-y-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:pr-1">
              {headerGroups.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-default)] bg-slate-50/70 px-6 py-12 text-center">
                  <div className="text-sm font-medium text-[var(--text-primary)]">还没有 Request Header 分组</div>
                  <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                    从右侧创建第一个模板后，就可以在端点配置中复用它。
                  </p>
                </div>
              ) : (
                headerGroups.map((group) => {
                  const selected = editingHeaderName === group.name
                  const objectCount = countObjectKeys(group.request_header)

                  return (
                    <div
                      key={group.name}
                      className={`rounded-2xl border p-4 transition-all ${
                        selected
                          ? 'border-[var(--accent-teal)] bg-[var(--accent-teal)]/8 shadow-[0_16px_32px_rgba(45,212,191,0.08)]'
                          : 'border-[var(--border-default)] bg-white hover:border-[var(--accent-teal)]/30 hover:shadow-sm'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => editHeaderGroup(group)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text-primary)]">{group.name}</span>
                            {selected && (
                              <span className="rounded-full bg-[var(--accent-teal)] px-2.5 py-1 text-[11px] font-semibold text-white">
                                编辑中
                              </span>
                            )}
                          </div>
                          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                            {summarizeObjectKeys(group.request_header)}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
                            <span className="rounded-full bg-slate-100 px-2.5 py-1">{objectCount} 个字段</span>
                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                              更新于 {formatDateTime(group.updated_at || group.created_at)}
                            </span>
                          </div>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => editHeaderGroup(group)}
                            className="rounded-lg p-2 text-[var(--text-tertiary)] transition-colors hover:bg-slate-100 hover:text-[var(--text-primary)]"
                            aria-label={`编辑 ${group.name}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteHeaderGroup(group.name)}
                            className="rounded-lg p-2 text-[var(--text-tertiary)] transition-colors hover:bg-red-50 hover:text-[var(--status-red)]"
                            aria-label={`删除 ${group.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </section>

          <section className="rounded-[26px] border border-[var(--border-default)] bg-[var(--bg-card)] p-6 shadow-sm xl:min-h-0 xl:overflow-y-auto">
            <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-lg font-semibold text-[var(--text-primary)]">
                    {editingHeaderName ? '编辑 Request Header 分组' : '新建 Request Header 分组'}
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    editingHeaderName
                      ? 'bg-[var(--accent-teal)]/10 text-[var(--accent-teal)]'
                      : 'bg-slate-100 text-[var(--text-secondary)]'
                  }`}>
                    {editingHeaderName ? 'Edit Mode' : 'Create Mode'}
                  </span>
                </div>
                <p className="text-sm leading-6 text-[var(--text-secondary)]">
                  适合存放复用请求头。值必须为字符串或 null，例如授权头、环境标识、区域标记等。
                </p>
              </div>

              {editingHeaderName && (
                <button
                  type="button"
                  onClick={resetHeaderForm}
                  className="rounded-xl border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
                >
                  退出编辑
                </button>
              )}
            </div>

            <form onSubmit={submitHeaderGroup} className="mt-5 space-y-5">
              <div>
                <label className={labelClass}>名称</label>
                <input
                  value={headerName}
                  onChange={(e) => setHeaderName(e.target.value)}
                  disabled={!!editingHeaderName}
                  className={`${inputClass} disabled:bg-slate-50 disabled:text-slate-400`}
                  placeholder="例如：openai-default-header"
                  required
                />
                <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                  {editingHeaderName ? '编辑模式下名称不可修改，避免影响已有端点引用。' : '建议使用清晰、可复用的模板命名。'}
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <label className={`${labelClass} mb-0`}>request_header JSON</label>
                  <button
                    type="button"
                    onClick={() => formatJsonField('request_header JSON', headerJson, setHeaderJson, validateHeaderValues)}
                    className="inline-flex items-center justify-center rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
                  >
                    格式化
                  </button>
                </div>
                <textarea
                  value={headerJson}
                  onChange={(e) => setHeaderJson(e.target.value)}
                  rows={16}
                  className={`${inputClass} min-h-[360px] font-mono text-[13px] leading-6`}
                  placeholder={`{\n  "Authorization": "Bearer {APIKEY}",\n  "X-Env": "prod"\n}`}
                />
                <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                  只接受 JSON Object，且每个 value 必须是字符串或 null。
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-xl bg-[var(--accent-teal)] px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
                >
                  {editingHeaderName ? '保存更新' : '创建分组'}
                </button>
                <button
                  type="button"
                  onClick={resetHeaderForm}
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--border-default)] px-5 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
                >
                  重置表单
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : (
        <div className="grid gap-6 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,3fr)_minmax(360px,8fr)]">
          <section className="rounded-[26px] border border-[var(--border-default)] bg-[var(--bg-card)] p-6 shadow-sm xl:flex xl:min-h-0 xl:flex-col xl:overflow-hidden">
            <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="text-lg font-semibold text-[var(--text-primary)]">Metadata 列表</div>
                <p className="text-sm text-[var(--text-secondary)]">为附加配置、能力标签与结构化说明准备可复用的 metadata 模板。</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('metadata')
                  resetMetadataForm()
                  setMessage(null)
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" />
                新建分组
              </button>
            </div>

            <div className="mt-5 space-y-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:pr-1">
              {metadataGroups.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-default)] bg-slate-50/70 px-6 py-12 text-center">
                  <div className="text-sm font-medium text-[var(--text-primary)]">还没有 Metadata 分组</div>
                  <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                    从右侧建立一个 metadata 模板后，就能在端点维护页中快速选择。
                  </p>
                </div>
              ) : (
                metadataGroups.map((group) => {
                  const selected = editingMetadataName === group.name
                  const objectCount = countObjectKeys(group.metadata)

                  return (
                    <div
                      key={group.name}
                      className={`rounded-2xl border p-4 transition-all ${
                        selected
                          ? 'border-[var(--accent-teal)] bg-[var(--accent-teal)]/8 shadow-[0_16px_32px_rgba(45,212,191,0.08)]'
                          : 'border-[var(--border-default)] bg-white hover:border-[var(--accent-teal)]/30 hover:shadow-sm'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => editMetadataGroup(group)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text-primary)]">{group.name}</span>
                            {selected && (
                              <span className="rounded-full bg-[var(--accent-teal)] px-2.5 py-1 text-[11px] font-semibold text-white">
                                编辑中
                              </span>
                            )}
                          </div>
                          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                            {summarizeObjectKeys(group.metadata)}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
                            <span className="rounded-full bg-slate-100 px-2.5 py-1">{objectCount} 个字段</span>
                            <span className="rounded-full bg-slate-100 px-2.5 py-1">
                              更新于 {formatDateTime(group.updated_at || group.created_at)}
                            </span>
                          </div>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => editMetadataGroup(group)}
                            className="rounded-lg p-2 text-[var(--text-tertiary)] transition-colors hover:bg-slate-100 hover:text-[var(--text-primary)]"
                            aria-label={`编辑 ${group.name}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMetadataGroup(group.name)}
                            className="rounded-lg p-2 text-[var(--text-tertiary)] transition-colors hover:bg-red-50 hover:text-[var(--status-red)]"
                            aria-label={`删除 ${group.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </section>

          <section className="rounded-[26px] border border-[var(--border-default)] bg-[var(--bg-card)] p-6 shadow-sm xl:min-h-0 xl:overflow-y-auto">
            <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-lg font-semibold text-[var(--text-primary)]">
                    {editingMetadataName ? '编辑 Metadata 分组' : '新建 Metadata 分组'}
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    editingMetadataName
                      ? 'bg-[var(--accent-teal)]/10 text-[var(--accent-teal)]'
                      : 'bg-slate-100 text-[var(--text-secondary)]'
                  }`}>
                    {editingMetadataName ? 'Edit Mode' : 'Create Mode'}
                  </span>
                </div>
                <p className="text-sm leading-6 text-[var(--text-secondary)]">
                  适合存放结构化附加信息，例如分类标签、能力说明、业务元信息或渲染提示。
                </p>
              </div>

              {editingMetadataName && (
                <button
                  type="button"
                  onClick={resetMetadataForm}
                  className="rounded-xl border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
                >
                  退出编辑
                </button>
              )}
            </div>

            <form onSubmit={submitMetadataGroup} className="mt-5 space-y-5">
              <div>
                <label className={labelClass}>名称</label>
                <input
                  value={metadataName}
                  onChange={(e) => setMetadataName(e.target.value)}
                  disabled={!!editingMetadataName}
                  className={`${inputClass} disabled:bg-slate-50 disabled:text-slate-400`}
                  placeholder="例如：reasoning-model-capabilities"
                  required
                />
                <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                  {editingMetadataName ? '编辑模式下名称不可修改，避免影响已有端点引用。' : '建议以语义明确的模板名组织 metadata 分组。'}
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <label className={`${labelClass} mb-0`}>metadata JSON</label>
                  <button
                    type="button"
                    onClick={() => formatJsonField('metadata JSON', metadataJson, setMetadataJson)}
                    className="inline-flex items-center justify-center rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
                  >
                    格式化
                  </button>
                </div>
                <textarea
                  value={metadataJson}
                  onChange={(e) => setMetadataJson(e.target.value)}
                  rows={16}
                  className={`${inputClass} min-h-[360px] font-mono text-[13px] leading-6`}
                  placeholder={`{\n  "tier": "premium",\n  "supports_stream": true,\n  "labels": ["fast", "stable"]\n}`}
                />
                <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                  接受任意 JSON Object，后续会与端点级 metadata 一起参与合并与展示。
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-xl bg-[var(--accent-teal)] px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
                >
                  {editingMetadataName ? '保存更新' : '创建分组'}
                </button>
                <button
                  type="button"
                  onClick={resetMetadataForm}
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--border-default)] px-5 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-slate-50"
                >
                  重置表单
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
