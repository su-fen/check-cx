import { useState, useEffect, useCallback, useRef, type DragEvent } from 'react'
import { Activity, Megaphone, Search, X } from 'lucide-react'
import type { GlobalAnnouncement, GroupSummary, EndpointWithStatus, HistoryPoint, OverallStats, TimeRange } from '../types'
import { fetchAnnouncement, fetchGroups, fetchStats, fetchAllEndpoints, fetchAllEndpointHistories } from '../lib/api'
import { authFetch } from '../lib/auth'
import { useSSE } from '../hooks/useSSE'
import { useTheme } from '../hooks/useTheme'
import { getHistoryTimezoneOffsetMinutes, isHistorySuccessStatus, mergeRealtimeHistoryPoint } from '../lib/history'
import { cn } from '../lib/utils'
import Header, { type TagFilter } from '../components/layout/Header'
import GroupCard from '../components/GroupCard'
import { getTagLabel } from '../lib/tag-colors'

const GROUP_ORDER_STORAGE_KEY = 'check_cx_group_order'
const DISMISSED_ANNOUNCEMENT_STORAGE_KEY = 'check_cx_dismissed_announcement'

function readStoredGroupOrder(): string[] | null {
  try {
    const raw = localStorage.getItem(GROUP_ORDER_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return null
    const order = parsed.filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    return order.length > 0 ? order : null
  } catch {
    return null
  }
}

function writeStoredGroupOrder(order: string[]) {
  try {
    localStorage.setItem(GROUP_ORDER_STORAGE_KEY, JSON.stringify(order))
  } catch {
    // ignore
  }
}

function readDismissedAnnouncementKey(): string | null {
  try {
    const raw = localStorage.getItem(DISMISSED_ANNOUNCEMENT_STORAGE_KEY)
    return raw && raw.trim() !== '' ? raw : null
  } catch {
    return null
  }
}

function writeDismissedAnnouncementKey(key: string | null) {
  try {
    if (!key) {
      localStorage.removeItem(DISMISSED_ANNOUNCEMENT_STORAGE_KEY)
      return
    }
    localStorage.setItem(DISMISSED_ANNOUNCEMENT_STORAGE_KEY, key)
  } catch {
    // ignore
  }
}

function buildAnnouncementKey(announcement: GlobalAnnouncement): string {
  return `${announcement.title.trim()}::${announcement.message.trim()}`
}

function applyGroupOrder(groups: GroupSummary[], storedOrder: string[] | null): GroupSummary[] {
  if (!storedOrder || storedOrder.length === 0 || groups.length === 0) return groups

  const byName = new Map(groups.map((group) => [group.group_name, group] as const))
  const ordered: GroupSummary[] = []

  for (const name of storedOrder) {
    const group = byName.get(name)
    if (!group) continue
    ordered.push(group)
    byName.delete(name)
  }

  for (const group of groups) {
    if (byName.has(group.group_name)) ordered.push(group)
  }

  return ordered
}

function moveGroup(groups: GroupSummary[], fromGroupName: string, toGroupName: string): GroupSummary[] {
  const fromIndex = groups.findIndex((group) => group.group_name === fromGroupName)
  const toIndex = groups.findIndex((group) => group.group_name === toGroupName)
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return groups

  const next = groups.slice()
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved!)
  return next
}

function mergeEndpointUpdate(
  endpoint: EndpointWithStatus,
  updated?: Partial<EndpointWithStatus>,
): EndpointWithStatus {
  return updated ? { ...endpoint, ...updated } : endpoint
}

function summarizeHistory(points: HistoryPoint[]): Pick<EndpointWithStatus, 'availability' | 'success_checks' | 'total_checks'> {
  let totalChecks = 0
  let successChecks = 0

  for (const point of points) {
    if (point.is_empty) continue

    const sampleCount = point.sample_count ?? 1
    const successCount = point.success_count ?? (isHistorySuccessStatus(point.status) ? sampleCount : 0)

    totalChecks += sampleCount
    successChecks += Math.min(successCount, sampleCount)
  }

  return {
    availability: totalChecks > 0 ? successChecks / totalChecks * 100 : 0,
    success_checks: successChecks,
    total_checks: totalChecks,
  }
}

function summarizeGroupEndpoints(
  endpoints: EndpointWithStatus[],
): Pick<GroupSummary, 'total_count' | 'ok_count' | 'error_count' | 'maintenance_count'> {
  let okCount = 0
  let errorCount = 0
  let maintenanceCount = 0

  for (const endpoint of endpoints) {
    const status = endpoint.latest_status || 'unknown'
    if (endpoint.is_maintenance || status === 'maintenance') {
      maintenanceCount += 1
      continue
    }

    if (status === 'ok' || status === 'degraded') {
      okCount += 1
      continue
    }

    errorCount += 1
  }

  return {
    total_count: endpoints.length,
    ok_count: okCount,
    error_count: errorCount,
    maintenance_count: maintenanceCount,
  }
}

function buildOverallStats(groups: GroupSummary[], fallback: OverallStats | null): OverallStats | null {
  if (groups.length === 0) return fallback

  let totalEndpoints = 0
  let okCount = 0
  let errorCount = 0
  let maintenanceCount = 0

  for (const group of groups) {
    totalEndpoints += group.total_count
    okCount += group.ok_count
    errorCount += group.error_count
    maintenanceCount += group.maintenance_count
  }

  let overallStatus = 'OPERATIONAL'
  if (totalEndpoints > 0 && errorCount > 0) {
    overallStatus = errorCount * 2 < totalEndpoints ? 'DEGRADED' : 'OUTAGE'
  }

  return {
    total_endpoints: totalEndpoints,
    ok_count: okCount,
    error_count: errorCount,
    maintenance_count: maintenanceCount,
    overall_status: overallStatus,
  }
}

/** Tech-style decorative corner plus marker */
function CornerPlus({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      className={cn('absolute h-6 w-6 text-border', className)}
    >
      <line x1="12" y1="0" x2="12" y2="24" />
      <line x1="0" y1="12" x2="24" y2="12" />
    </svg>
  )
}

export default function Dashboard() {
  const { theme, toggle: toggleTheme } = useTheme()
  const [groups, setGroups] = useState<GroupSummary[]>([])
  const [stats, setStats] = useState<OverallStats | null>(null)
  const [announcement, setAnnouncement] = useState<GlobalAnnouncement | null>(null)
  const [dismissedAnnouncementKey, setDismissedAnnouncementKey] = useState<string | null>(() => readDismissedAnnouncementKey())
  const [loading, setLoading] = useState(true)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsReady, setDetailsReady] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [draggingGroupName, setDraggingGroupName] = useState<string | null>(null)
  const [dragOverGroupName, setDragOverGroupName] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [tagFilter, setTagFilter] = useState<TagFilter>('all')
  const [timeRange, setTimeRange] = useState<TimeRange>(1)
  const [updatedEndpoints, setUpdatedEndpoints] = useState<Map<string, Partial<EndpointWithStatus>>>(new Map())
  const [groupEndpoints, setGroupEndpoints] = useState<Map<string, EndpointWithStatus[]>>(new Map())
  const [endpointHistories, setEndpointHistories] = useState<Map<string, HistoryPoint[]>>(new Map())
  const loadSeqRef = useRef(0)
  const endpointHistoriesRef = useRef<Map<string, HistoryPoint[]>>(new Map())

  const loadData = useCallback(async (isDisposed?: () => boolean) => {
    const seq = loadSeqRef.current + 1
    loadSeqRef.current = seq

    setLoading(true)
    setDetailsLoading(true)
    setDetailsReady(false)
    setIsRefreshing(true)
    setUpdatedEndpoints(new Map())
    setGroupEndpoints(new Map())
    endpointHistoriesRef.current = new Map()
    setEndpointHistories(endpointHistoriesRef.current)

    try {
      const [groupsData, statsData, announcementData] = await Promise.all([
        fetchGroups(),
        fetchStats(),
        fetchAnnouncement().catch(() => null),
      ])
      if (isDisposed?.() || loadSeqRef.current !== seq) return

      const orderedGroups = applyGroupOrder(groupsData, readStoredGroupOrder())
      setGroups(orderedGroups)
      setStats(statsData)
      setAnnouncement(announcementData)
      setLoading(false)

      try {
        const tzOffsetMinutes = getHistoryTimezoneOffsetMinutes()
        const [allEndpoints, allHistories] = await Promise.all([
          fetchAllEndpoints(timeRange),
          fetchAllEndpointHistories(timeRange, tzOffsetMinutes),
        ])
        if (isDisposed?.() || loadSeqRef.current !== seq) return

        const endpointsByGroup = new Map<string, EndpointWithStatus[]>()
        for (const group of orderedGroups) {
          endpointsByGroup.set(group.group_name, [])
        }

        for (const endpoint of allEndpoints) {
          const current = endpointsByGroup.get(endpoint.group_name)
          if (current) {
            current.push(endpoint)
          } else {
            endpointsByGroup.set(endpoint.group_name, [endpoint])
          }
        }

        const historiesByEndpoint = new Map<string, HistoryPoint[]>()
        for (const [endpointId, history] of Object.entries(allHistories)) {
          historiesByEndpoint.set(endpointId, history)
        }

        setGroupEndpoints(endpointsByGroup)
        endpointHistoriesRef.current = historiesByEndpoint
        setEndpointHistories(historiesByEndpoint)
        setDetailsReady(true)
      } catch {
        if (isDisposed?.() || loadSeqRef.current !== seq) return

        const emptyGroups = new Map<string, EndpointWithStatus[]>()
        for (const group of orderedGroups) {
          emptyGroups.set(group.group_name, [])
        }
        setGroupEndpoints(emptyGroups)
        endpointHistoriesRef.current = new Map()
        setEndpointHistories(endpointHistoriesRef.current)
        setDetailsReady(false)
      }
    } catch {
      // API not available yet
    } finally {
      if (!isDisposed?.() && loadSeqRef.current === seq) {
        setLoading(false)
        setDetailsLoading(false)
        setIsRefreshing(false)
      }
    }
  }, [timeRange])

  useEffect(() => {
    let disposed = false
    void loadData(() => disposed)

    return () => {
      disposed = true
    }
  }, [loadData])

  useSSE('/api/v1/events', 'check_result', (data) => {
    const result = data as {
      endpoint_id?: string
      status?: string
      latency_ms?: number | null
      ping_ms?: number | null
      checked_at?: string
      error_message?: string | null
    }
    if (!result.endpoint_id || !result.status) return

    const endpointId = result.endpoint_id
    const checkedAt = result.checked_at || new Date().toISOString()
    const tzOffsetMinutes = getHistoryTimezoneOffsetMinutes()
    const incomingPoint: HistoryPoint = {
      status: result.status,
      latency_ms: result.latency_ms ?? null,
      checked_at: checkedAt,
      error_message: result.error_message ?? null,
      response_body: null,
    }
    const existingHistory = endpointHistoriesRef.current.get(endpointId) || []
    const nextHistory = mergeRealtimeHistoryPoint(existingHistory, incomingPoint, timeRange, tzOffsetMinutes)
    const nextHistories = new Map(endpointHistoriesRef.current)
    nextHistories.set(endpointId, nextHistory)
    endpointHistoriesRef.current = nextHistories
    setEndpointHistories(nextHistories)

    const isMaintenance = result.status === 'maintenance'
    const historySummary = summarizeHistory(nextHistory)

    setUpdatedEndpoints((prev) => {
      const next = new Map(prev)
      next.set(endpointId, {
        latest_status: result.status,
        latest_latency_ms: isMaintenance ? null : result.latency_ms ?? null,
        latest_ping_ms: isMaintenance ? null : result.ping_ms ?? null,
        is_maintenance: isMaintenance,
        ...historySummary,
      })
      return next
    })
  })

  const persistGroupOrder = useCallback(async (orderedGroups: GroupSummary[]) => {
    const order = orderedGroups.map((group) => group.group_name)
    writeStoredGroupOrder(order)

    try {
      const res = await authFetch('/api/v1/admin/groups/order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order }),
      })
      if (!res.ok) {
        // ignore; local order is still applied
      }
    } catch {
      // ignore; local order is still applied
    }
  }, [])

  const onGroupDragStart = useCallback((e: DragEvent<HTMLSpanElement>, groupName: string) => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', groupName)
    setDraggingGroupName(groupName)
  }, [])

  const onGroupDragEnd = useCallback(() => {
    setDraggingGroupName(null)
    setDragOverGroupName(null)
  }, [])

  const onGroupDragOver = useCallback((e: DragEvent<HTMLDivElement>, groupName: string) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverGroupName(groupName)
  }, [])

  const onGroupDrop = useCallback((e: DragEvent<HTMLDivElement>, targetGroupName: string) => {
    e.preventDefault()
    const sourceGroupName = e.dataTransfer.getData('text/plain')
    setDragOverGroupName(null)
    setDraggingGroupName(null)

    if (!sourceGroupName || sourceGroupName === targetGroupName) return

    setGroups((prev) => {
      const next = moveGroup(prev, sourceGroupName, targetGroupName)
      void persistGroupOrder(next)
      return next
    })
  }, [persistGroupOrder])

  const mergedGroupEndpoints = new Map<string, EndpointWithStatus[]>()
  for (const [groupName, endpoints] of groupEndpoints) {
    mergedGroupEndpoints.set(
      groupName,
      endpoints.map((endpoint) => mergeEndpointUpdate(endpoint, updatedEndpoints.get(endpoint.id))),
    )
  }

  const liveGroups = groups.map((group) => {
    if (!detailsReady) return group
    const endpoints = mergedGroupEndpoints.get(group.group_name) || []
    return {
      ...group,
      ...summarizeGroupEndpoints(endpoints),
    }
  })

  const liveStats = detailsReady ? buildOverallStats(liveGroups, stats) : stats
  const announcementKey = announcement ? buildAnnouncementKey(announcement) : null
  const activeAnnouncement = announcement && announcement.enabled && announcement.message.trim() !== '' && announcementKey !== dismissedAnnouncementKey
    ? announcement
    : null

  const filteredGroups = liveGroups
    .filter((group) => {
      if (searchQuery && !group.group_name.toLowerCase().includes(searchQuery.toLowerCase())) return false
      if (tagFilter !== 'all') {
        const tags = group.tag ? group.tag.split(',').map((t) => t.trim()).filter(Boolean) : []
        const hasMatchingTag = tags.some((t) => getTagLabel(t) === tagFilter)
        if (!hasMatchingTag) return false
      }
      return true
    })

  return (
    <div className="relative py-8 md:py-16">
      {/* Corner decorative markers */}
      <CornerPlus className="fixed left-4 top-4 md:left-8 md:top-8" />
      <CornerPlus className="fixed right-4 top-4 md:right-8 md:top-8" />
      <CornerPlus className="fixed bottom-4 left-4 md:bottom-8 md:left-8" />
      <CornerPlus className="fixed bottom-4 right-4 md:bottom-8 md:right-8" />

      <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-3 sm:gap-8 sm:px-6 lg:px-12">
        {activeAnnouncement && (
          <section className="relative z-10">
            <div className="relative w-full rounded-3xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-left backdrop-blur-sm sm:px-6 sm:py-5">
              <button
                type="button"
                onClick={() => {
                  const nextKey = announcementKey ?? buildAnnouncementKey(activeAnnouncement)
                  setDismissedAnnouncementKey(nextKey)
                  writeDismissedAnnouncementKey(nextKey)
                }}
                className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-amber-500/20 bg-background/70 text-muted-foreground transition-colors hover:border-amber-500/40 hover:bg-background hover:text-foreground"
                aria-label="关闭公告"
                title="关闭公告"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="flex items-start gap-3 sm:gap-4">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-500">
                  <Megaphone className="h-4 w-4" />
                </div>
                <div className="space-y-1.5 pr-8">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.24em] text-amber-600 dark:text-amber-300">
                    {activeAnnouncement.title.trim() || '系统公告'}
                  </div>
                  <p className="whitespace-pre-line text-sm leading-6 text-foreground/90 sm:text-[15px]">
                    {activeAnnouncement.message}
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}

        <Header
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          theme={theme}
          onToggleTheme={toggleTheme}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
          tagFilter={tagFilter}
          onTagFilterChange={setTagFilter}
          stats={liveStats}
          onRefresh={loadData}
          isRefreshing={isRefreshing}
        />

        <div className="relative z-10 min-h-[50vh]">
          {loading ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border/50 bg-muted/20 py-20 text-center">
              <div className="mb-4 rounded-full bg-muted/50 p-4">
                <Activity className="h-8 w-8 text-muted-foreground animate-pulse" />
              </div>
              <h3 className="text-lg font-semibold">加载中...</h3>
              <p className="text-muted-foreground">正在获取监控数据</p>
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border/50 bg-muted/20 py-20 text-center">
              <div className="mb-4 rounded-full bg-muted/50 p-4">
                <Search className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold">{searchQuery ? '没有找到匹配的分组' : '尚无监控目标'}</h3>
              <p className="text-muted-foreground">{searchQuery ? '尝试使用其他关键词筛选' : '请配置检查端点以开始监控'}</p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-4 rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
                >
                  清除筛选
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredGroups.map((group) => (
                <div
                  key={group.group_name}
                  onDragOver={(e) => onGroupDragOver(e, group.group_name)}
                  onDrop={(e) => onGroupDrop(e, group.group_name)}
                  className={cn(
                    dragOverGroupName === group.group_name && 'rounded-3xl ring-2 ring-primary/30',
                    draggingGroupName === group.group_name && 'opacity-60',
                  )}
                >
                  <GroupCard
                    group={group}
                    timeRange={timeRange}
                    endpoints={mergedGroupEndpoints.get(group.group_name) || []}
                    histories={endpointHistories}
                    loading={detailsLoading && !groupEndpoints.has(group.group_name)}
                    dragHandleProps={{
                      draggable: true,
                      onMouseDown: (e) => e.stopPropagation(),
                      onClick: (e) => e.stopPropagation(),
                      onDragStart: (e) => onGroupDragStart(e, group.group_name),
                      onDragEnd: onGroupDragEnd,
                      className: 'cursor-grab active:cursor-grabbing',
                      title: '拖动排序',
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="mt-16 border-t border-border/40">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col items-center justify-between gap-4 px-3 py-6 sm:flex-row sm:px-6 lg:px-12">
          <div className="text-sm text-muted-foreground">
            &copy; {new Date().getFullYear()} Check CX. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  )
}
