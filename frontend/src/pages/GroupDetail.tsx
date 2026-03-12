import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ChevronLeft, ExternalLink, RefreshCcw } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import type { EndpointWithStatus, GroupDetailResponse, GroupSummary, HistoryPoint, TimeRange } from '../types'
import { APIError, fetchGroupDetail } from '../lib/api'
import { TIME_RANGE_OPTIONS, getHistoryTimezoneOffsetMinutes, isHistorySuccessStatus, mergeRealtimeHistoryPoint } from '../lib/history'
import { Badge } from '../components/StatusBadge'
import { getTagColorClass, getTagLabel, parseTagList } from '../lib/tag-colors'
import { cn } from '../lib/utils'
import EndpointRow from '../components/EndpointRow'
import { useSSE } from '../hooks/useSSE'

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

function getOverallStatus(group: Pick<GroupSummary, 'total_count' | 'error_count'> | null) {
  if (!group || group.total_count === 0 || group.error_count === 0) {
    return {
      label: 'Operational',
      dotColor: 'bg-green-500',
    }
  }

  if (group.error_count * 2 < group.total_count) {
    return {
      label: 'Degraded',
      dotColor: 'bg-amber-500',
    }
  }

  return {
    label: 'Outage',
    dotColor: 'bg-red-500',
  }
}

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

function GroupState({
  title,
  message,
  action,
}: {
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center rounded-3xl border border-dashed border-border/50 bg-muted/20 px-4 py-20 text-center sm:px-6">
      <div className="flex w-full max-w-xl flex-col items-center gap-3">
        <div className="rounded-full bg-muted/50 p-4">
          <Activity className="h-8 w-8 text-muted-foreground" />
        </div>
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="max-w-lg break-all text-muted-foreground">{message}</p>
        {action && <div className="flex w-full justify-center pt-2">{action}</div>}
      </div>
    </div>
  )
}

function resolveGroupName(rawGroupName?: string) {
  if (!rawGroupName) return ''
  try {
    return decodeURIComponent(rawGroupName)
  } catch {
    return rawGroupName
  }
}

export default function GroupDetail() {
  const { groupName: rawGroupName } = useParams()
  const groupName = useMemo(() => resolveGroupName(rawGroupName), [rawGroupName])
  const [timeRange, setTimeRange] = useState<TimeRange>(1)
  const [detail, setDetail] = useState<GroupDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const loadSeqRef = useRef(0)
  const detailRef = useRef<GroupDetailResponse | null>(null)
  const endpointIdsRef = useRef<Set<string>>(new Set())

  const applyDetail = useCallback((nextDetail: GroupDetailResponse | null) => {
    detailRef.current = nextDetail
    endpointIdsRef.current = new Set(nextDetail?.endpoints.map((endpoint) => endpoint.id) ?? [])
    setDetail(nextDetail)
  }, [])

  const loadDetail = useCallback(async (targetRange: TimeRange, options?: { keepContent?: boolean }) => {
    if (!groupName) {
      setNotFound(true)
      setLoading(false)
      applyDetail(null)
      return
    }

    const seq = loadSeqRef.current + 1
    loadSeqRef.current = seq

    if (!options?.keepContent) {
      setLoading(true)
    }
    setIsRefreshing(true)
    setErrorMessage(null)

    try {
      const tzOffsetMinutes = getHistoryTimezoneOffsetMinutes()
      const nextDetail = await fetchGroupDetail(groupName, targetRange, tzOffsetMinutes)
      if (loadSeqRef.current !== seq) return

      setNotFound(false)
      applyDetail(nextDetail)
    } catch (error) {
      if (loadSeqRef.current !== seq) return

      if (error instanceof APIError && error.status === 404) {
        setNotFound(true)
        setErrorMessage(null)
        applyDetail(null)
        return
      }

      setErrorMessage(error instanceof Error ? error.message : '分组详情加载失败，请稍后重试')
      if (!options?.keepContent) {
        applyDetail(null)
      }
    } finally {
      if (loadSeqRef.current === seq) {
        setLoading(false)
        setIsRefreshing(false)
      }
    }
  }, [applyDetail, groupName])

  useEffect(() => {
    void loadDetail(timeRange)
  }, [groupName, loadDetail, timeRange])

  useEffect(() => {
    if (!detail?.poll_interval_minutes || detail.poll_interval_minutes <= 0) {
      return
    }

    const timer = window.setInterval(() => {
      void loadDetail(timeRange, { keepContent: true })
    }, detail.poll_interval_minutes * 60 * 1000)

    return () => window.clearInterval(timer)
  }, [detail?.poll_interval_minutes, loadDetail, timeRange])

  useSSE('/api/v1/events', 'check_result', (data) => {
    if (!detailRef.current) return

    const result = data as {
      endpoint_id?: string
      status?: string
      latency_ms?: number | null
      ping_ms?: number | null
      checked_at?: string
      error_message?: string | null
    }

    if (!result.endpoint_id || !result.status || !endpointIdsRef.current.has(result.endpoint_id)) {
      return
    }

    const checkedAt = result.checked_at || new Date().toISOString()
    const tzOffsetMinutes = getHistoryTimezoneOffsetMinutes()
    const incomingPoint: HistoryPoint = {
      status: result.status,
      latency_ms: result.latency_ms ?? null,
      checked_at: checkedAt,
      error_message: result.error_message ?? null,
      response_body: null,
    }

    const currentDetail = detailRef.current
    const existingHistory = currentDetail.histories[result.endpoint_id] || []
    const nextHistory = mergeRealtimeHistoryPoint(existingHistory, incomingPoint, timeRange, tzOffsetMinutes)
    const isMaintenance = result.status === 'maintenance'
    const historySummary = summarizeHistory(nextHistory)

    const nextEndpoints = currentDetail.endpoints.map((endpoint) => {
      if (endpoint.id !== result.endpoint_id) return endpoint
      return {
        ...endpoint,
        latest_status: result.status!,
        latest_latency_ms: isMaintenance ? null : result.latency_ms ?? null,
        latest_ping_ms: isMaintenance ? null : result.ping_ms ?? null,
        is_maintenance: isMaintenance,
        ...historySummary,
      }
    })

    const nextDetail: GroupDetailResponse = {
      ...currentDetail,
      endpoints: nextEndpoints,
      histories: {
        ...currentDetail.histories,
        [result.endpoint_id]: nextHistory,
      },
      last_updated: checkedAt,
    }

    applyDetail(nextDetail)
  })

  const tags = useMemo(() => parseTagList(detail?.group.tag), [detail?.group.tag])

  const liveGroup = useMemo(() => {
    if (!detail?.group) return null
    return {
      ...detail.group,
      ...summarizeGroupEndpoints(detail.endpoints),
    }
  }, [detail])

  const overallStatus = useMemo(() => getOverallStatus(liveGroup), [liveGroup])

  const gridColsClass = useMemo(() => {
    const endpointCount = detail?.endpoints.length ?? 0
    if (endpointCount > 4) {
      return 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
    }
    return 'grid-cols-1 md:grid-cols-2'
  }, [detail?.endpoints.length])

  const websiteURL = detail?.group.website_url?.trim()

  return (
    <div className="relative py-8 md:py-16">
      <CornerPlus className="fixed left-4 top-4 md:left-8 md:top-8" />
      <CornerPlus className="fixed right-4 top-4 md:right-8 md:top-8" />
      <CornerPlus className="fixed bottom-4 left-4 md:bottom-8 md:left-8" />
      <CornerPlus className="fixed bottom-4 right-4 md:bottom-8 md:right-8" />

      <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-3 sm:gap-8 sm:px-6 lg:px-12">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border/40 bg-background/60 px-4 py-1.5 text-sm font-medium text-muted-foreground shadow-sm backdrop-blur-sm transition hover:border-border/80 hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          返回首页
        </Link>

        {loading ? (
          <GroupState title="加载中..." message="正在获取分组详情与历史数据" />
        ) : notFound ? (
          <GroupState
            title="分组不存在"
            message={`未找到分组「${groupName || '未知分组'}」`}
            action={(
              <Link
                to="/"
                className="rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
              >
                返回首页
              </Link>
            )}
          />
        ) : !detail ? (
          <GroupState
            title="加载失败"
            message={errorMessage || '分组详情加载失败，请稍后重试'}
            action={(
              <button
                type="button"
                onClick={() => void loadDetail(timeRange)}
                className="rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
              >
                重新加载
              </button>
            )}
          />
        ) : (
          <>
            <header className="relative z-10 mb-8 flex flex-col justify-between gap-6 sm:mb-12 sm:gap-8 lg:flex-row lg:items-end">
              <div className="space-y-4">
                <div className="flex items-center gap-2 sm:gap-3">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-foreground text-background sm:h-8 sm:w-8">
                    <Activity className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </div>
                  <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground sm:text-sm">
                    Group View
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl md:text-6xl">
                    {detail.group.group_name}
                  </h1>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {tags.map((tag, index) => (
                        <Badge
                          key={`${tag}-${index}`}
                          className={cn(
                            'border-transparent px-2.5 py-0.5 text-[11px] font-semibold',
                            getTagColorClass(tag),
                          )}
                        >
                          {getTagLabel(tag)}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {websiteURL && (
                    <a
                      href={websiteURL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center rounded-full bg-muted/50 p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      title="打开分组外链"
                    >
                      <ExternalLink className="h-5 w-5" />
                    </a>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {liveGroup && liveGroup.ok_count > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/10 px-2.5 py-0.5 text-xs font-medium text-green-700 dark:text-green-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                      {liveGroup.ok_count} 正常
                    </span>
                  )}
                  {liveGroup && liveGroup.error_count > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2.5 py-0.5 text-xs font-medium text-red-700 dark:text-red-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                      {liveGroup.error_count} 异常
                    </span>
                  )}
                  {liveGroup && liveGroup.maintenance_count > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">
                      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
                      {liveGroup.maintenance_count} 维护
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground/60">|</span>
                  <span className="text-xs text-muted-foreground">{liveGroup?.total_count ?? detail.endpoints.length} 个配置</span>
                </div>
              </div>

              <div className="flex flex-col items-start gap-4 lg:items-end">
                <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/50 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span className="pl-1">可用性区间</span>
                  <div className="flex items-center gap-1 rounded-full bg-muted/30 p-0.5">
                    {TIME_RANGE_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setTimeRange(option.value)}
                        className={cn(
                          'rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors',
                          timeRange === option.value
                            ? 'bg-foreground text-background'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/50 px-4 py-1.5 backdrop-blur-sm">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-75', overallStatus.dotColor)} />
                    <span className={cn('relative inline-flex h-2.5 w-2.5 rounded-full', overallStatus.dotColor)} />
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider">{overallStatus.label}</span>
                </div>

                <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
                  {detail.last_updated && (
                    <>
                      <span>更新于 {new Date(detail.last_updated).toLocaleString('zh-CN', { hour12: false })}</span>
                      <span className="opacity-30">|</span>
                    </>
                  )}
                  <span>{detail.poll_interval_label} 轮询</span>
                  <button
                    type="button"
                    onClick={() => void loadDetail(timeRange, { keepContent: true })}
                    disabled={isRefreshing}
                    className={cn(
                      'rounded-full border border-border/60 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:border-border/80 hover:text-foreground',
                      isRefreshing && 'cursor-not-allowed opacity-60',
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <RefreshCcw className={cn('h-3 w-3', isRefreshing && 'animate-spin')} />
                      刷新
                    </span>
                  </button>
                </div>
              </div>
            </header>

            {errorMessage && (
              <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {errorMessage}
              </div>
            )}

            {detail.endpoints.length === 0 ? (
              <GroupState title="该分组下暂无配置" message="当前分组存在，但还没有启用中的监控端点。" />
            ) : (
              <section className={`grid gap-6 ${gridColsClass}`}>
                {detail.endpoints.map((endpoint) => (
                  <EndpointRow
                    key={endpoint.id}
                    endpoint={endpoint}
                    history={detail.histories[endpoint.id] || []}
                    timeRange={timeRange}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
