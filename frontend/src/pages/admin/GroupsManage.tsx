import { useState, useEffect } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { authFetch } from '../../lib/auth'

interface Group {
  name: string
  tag: string
  website_url: string
  display_order: number
}

type MessageState = {
  type: 'success' | 'error'
  text: string
}

type ClearHistoryResponse = {
  deleted_logs?: number
}

export default function GroupsManage() {
  const [groups, setGroups] = useState<Group[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingName, setEditingName] = useState<string | null>(null)
  const [formName, setFormName] = useState('')
  const [formTag, setFormTag] = useState('commercial')
  const [formWebsiteURL, setFormWebsiteURL] = useState('')
  const [message, setMessage] = useState<MessageState | null>(null)
  const [clearingHistoryGroup, setClearingHistoryGroup] = useState<string | null>(null)

  const getErrorMessage = async (res: Response, fallback: string) => {
    try {
      const data = await res.json() as { error?: string }
      return data.error || fallback
    } catch {
      return fallback
    }
  }

  const loadGroups = async () => {
    try {
      const res = await authFetch('/api/v1/admin/groups')
      if (res.ok) {
        setGroups(await res.json())
        return
      }
      setMessage({
        type: 'error',
        text: await getErrorMessage(res, '加载分组失败'),
      })
    } catch {
      setMessage({
        type: 'error',
        text: '加载分组失败',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadGroups()
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const method = editingName ? 'PUT' : 'POST'
    const url = editingName
      ? `/api/v1/admin/groups/${encodeURIComponent(editingName)}`
      : '/api/v1/admin/groups'
    await authFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: formName, tag: formTag, website_url: formWebsiteURL }),
    })
    resetForm()
    loadGroups()
  }

  const handleDelete = async (name: string) => {
    if (!confirm('确认删除此分组？')) return
    await authFetch(`/api/v1/admin/groups/${encodeURIComponent(name)}`, { method: 'DELETE' })
    loadGroups()
  }

  const handleClearHistory = async (name: string) => {
    if (!confirm(`确认清空分组「${name}」下所有端点的检测日志？`)) return
    if (!confirm(`此操作不可恢复，将永久删除分组「${name}」下的全部历史检测记录，确认继续？`)) return

    setMessage(null)
    setClearingHistoryGroup(name)

    try {
      const res = await authFetch(`/api/v1/admin/groups/${encodeURIComponent(name)}/history`, {
        method: 'DELETE',
      })

      if (!res.ok) {
        setMessage({
          type: 'error',
          text: await getErrorMessage(res, `清空分组「${name}」日志失败`),
        })
        return
      }

      const data = await res.json() as ClearHistoryResponse
      const deletedLabel = typeof data.deleted_logs === 'number' ? `，已删除 ${data.deleted_logs} 条日志` : ''
      setMessage({
        type: 'success',
        text: `已清空分组「${name}」日志${deletedLabel}`,
      })
    } catch {
      setMessage({
        type: 'error',
        text: `清空分组「${name}」日志失败`,
      })
    } finally {
      setClearingHistoryGroup(null)
    }
  }

  const handleEdit = (group: Group) => {
    setEditingName(group.name)
    setFormName(group.name)
    setFormTag(group.tag)
    setFormWebsiteURL(group.website_url ?? '')
    setShowForm(true)
  }

  const resetForm = () => {
    setShowForm(false)
    setEditingName(null)
    setFormName('')
    setFormTag('commercial')
    setFormWebsiteURL('')
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">分组管理</h1>
          <p className="text-sm text-[var(--text-secondary)]">管理 API 服务分组，设置公益/商业标签和详情页外链</p>
        </div>
        <button
          onClick={() => { resetForm(); setShowForm(true) }}
          className="flex items-center gap-2 px-5 h-10 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" />
          添加分组
        </button>
      </div>

      {message && (
        <div className={`px-4 py-3 rounded-lg text-sm font-medium ${
          message.type === 'error'
            ? 'bg-[var(--status-red-bg)] text-[var(--status-red)]'
            : 'bg-[var(--status-green-bg)] text-[var(--status-green)]'
        }`}>
          {message.text}
        </div>
      )}

      {/* Form Card */}
      {showForm && (
        <form onSubmit={handleSubmit} className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">名称</label>
              <input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                disabled={!!editingName}
                className="w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] disabled:bg-gray-50 disabled:text-gray-400 transition-colors"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">标签</label>
              <select
                value={formTag}
                onChange={(e) => setFormTag(e.target.value)}
                className="w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors"
              >
                <option value="commercial">商业</option>
                <option value="public">公益</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">外链地址</label>
              <input
                value={formWebsiteURL}
                onChange={(e) => setFormWebsiteURL(e.target.value)}
                placeholder="https://example.com"
                className="w-full px-3 py-2 border border-[var(--border-default)] rounded-lg text-sm bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-teal)]/30 focus:border-[var(--accent-teal)] transition-colors"
              />
            </div>
          </div>
          <div className="flex gap-3">
            <button type="submit" className="px-5 py-2 bg-[var(--accent-teal)] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity">
              {editingName ? '更新' : '创建'}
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
              <div className="flex-1">名称</div>
              <div className="w-24">标签</div>
              <div className="w-64">外链</div>
              <div className="w-20">排序</div>
              <div className="w-48 text-right">操作</div>
            </div>
            <div className="h-px bg-[var(--border-subtle)]" />
          </div>

          <div className="min-h-0 overflow-y-auto">
            {loading ? (
              <div className="px-6 py-12 text-center text-sm text-[var(--text-tertiary)]">加载中...</div>
            ) : groups.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[var(--text-tertiary)]">暂无分组</div>
            ) : (
              groups.map((g, i) => (
                <div key={g.name}>
                  <div className="flex items-center h-14 px-6 hover:bg-gray-50/50 transition-colors">
                    <div className="flex-1 text-sm font-medium text-[var(--text-primary)]">{g.name}</div>
                    <div className="w-24">
                      <span className={`text-xs px-2.5 py-1 rounded-md font-medium ${
                        g.tag === 'public'
                          ? 'bg-[var(--status-green-bg)] text-[var(--status-green)]'
                          : 'bg-gray-100 text-[var(--text-secondary)]'
                      }`}>
                        {g.tag === 'public' ? '公益' : '商业'}
                      </span>
                    </div>
                    <div className="w-64 pr-4">
                      {g.website_url ? (
                        <a
                          href={g.website_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block truncate text-sm text-[var(--accent-teal)] hover:underline"
                        >
                          {g.website_url}
                        </a>
                      ) : (
                        <span className="text-sm text-[var(--text-tertiary)]">未配置</span>
                      )}
                    </div>
                    <div className="w-20 text-sm text-[var(--text-secondary)]">{g.display_order}</div>
                    <div className="w-48 flex items-center justify-end gap-2">
                      <button
                        onClick={() => void handleClearHistory(g.name)}
                        disabled={clearingHistoryGroup !== null}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-red-200 text-[var(--status-red)] hover:bg-red-50 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                      >
                        {clearingHistoryGroup === g.name ? '清空中...' : '清空日志'}
                      </button>
                      <button onClick={() => handleEdit(g)} className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] rounded-md hover:bg-gray-100 transition-colors">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDelete(g.name)} className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--status-red)] rounded-md hover:bg-red-50 transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {i < groups.length - 1 && <div className="h-px bg-[var(--border-subtle)]" />}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
