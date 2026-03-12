import type { HistoryPoint, TimeRange } from '../types'

export const TIME_RANGE_OPTIONS: Array<{ value: TimeRange; label: string }> = [
  { value: 1, label: '当天' },
  { value: 7, label: '7天' },
  { value: 30, label: '30天' },
]

const HISTORY_LIMIT_BY_RANGE: Record<TimeRange, number> = {
  1: 48,
  7: 14,
  30: 30,
}

const HISTORY_STATUS_LABELS: Record<string, string> = {
  ok: '正常',
  degraded: '降级',
  error: '错误',
  timeout: '超时',
  auth_error: '鉴权失败',
  rate_limited: '限流',
  upstream_error: '上游错误',
  bad_request: '请求错误',
  bad_response: '响应异常',
  not_found: '未找到',
  maintenance: '维护',
  unknown: '未知',
}

const HISTORY_BAR_CLASS_NAMES: Record<string, string> = {
  ok: 'bg-green-500',
  degraded: 'bg-amber-500',
  rate_limited: 'bg-orange-500',
  error: 'bg-red-500',
  timeout: 'bg-red-500',
  auth_error: 'bg-red-500',
  upstream_error: 'bg-red-500',
  bad_request: 'bg-red-500',
  bad_response: 'bg-red-500',
  not_found: 'bg-red-500',
  maintenance: 'bg-gray-400',
  unknown: 'bg-gray-200/80',
}

const HISTORY_STATUS_COLORS: Record<string, string> = {
  ok: '#22c55e',
  degraded: '#f59e0b',
  rate_limited: '#f97316',
  error: '#ef4444',
  timeout: '#ef4444',
  auth_error: '#ef4444',
  upstream_error: '#ef4444',
  bad_request: '#ef4444',
  bad_response: '#ef4444',
  not_found: '#ef4444',
  maintenance: '#9ca3af',
  unknown: '#d4d4d8',
}

const HISTORY_SUCCESS_RATE_COLORS = {
  ok: '#22c55e',
  degraded: '#f59e0b',
  error: '#ef4444',
  empty: '#d4d4d8',
}

const SUCCESS_STATUSES = new Set(['ok', 'degraded'])

export function getTimeRangeLabel(range: TimeRange): string {
  return TIME_RANGE_OPTIONS.find((option) => option.value === range)?.label || `${range}天`
}

export function getHistoryPointLimit(range: TimeRange): number {
  return HISTORY_LIMIT_BY_RANGE[range]
}

export function getHistoryStatusLabel(status?: string): string {
  if (!status) return HISTORY_STATUS_LABELS.unknown
  return HISTORY_STATUS_LABELS[status] || status
}

export function getHistoryBarClassName(status?: string): string {
  if (!status) return HISTORY_BAR_CLASS_NAMES.unknown
  return HISTORY_BAR_CLASS_NAMES[status] || HISTORY_BAR_CLASS_NAMES.unknown
}

export function getHistoryTimezoneOffsetMinutes(): number {
  return new Date().getTimezoneOffset()
}

export function formatHistoryCheckedAt(checkedAt: string): string {
  if (!checkedAt) return '--'

  const value = new Date(checkedAt)
  if (Number.isNaN(value.getTime())) return checkedAt

  return value.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  })
}

export function formatHistoryBucketRange(bucketStart?: string, bucketEnd?: string): string {
  if (!bucketStart || !bucketEnd) return '--'

  const start = new Date(bucketStart)
  const end = new Date(bucketEnd)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '--'

  const sameDay = start.getFullYear() === end.getFullYear()
    && start.getMonth() === end.getMonth()
    && start.getDate() === end.getDate()

  if (sameDay) {
    return `${start.toLocaleDateString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
    })} ${start.toLocaleTimeString('zh-CN', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    })} - ${end.toLocaleTimeString('zh-CN', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    })}`
  }

  return `${formatHistoryCheckedAt(bucketStart)} - ${formatHistoryCheckedAt(bucketEnd)}`
}

export function formatHistoryLatency(latencyMs: number | null): string {
  return latencyMs == null ? '--' : `${latencyMs}ms`
}

export function formatHistorySuccessRate(rate?: number | null): string {
  if (rate == null || Number.isNaN(rate)) return '--'
  const digits = rate % 1 === 0 ? 0 : 1
  return `${rate.toFixed(digits)}%`
}

export function getHistoryStatusColor(status?: string): string {
  if (!status) return HISTORY_STATUS_COLORS.unknown
  return HISTORY_STATUS_COLORS[status] || HISTORY_STATUS_COLORS.unknown
}

export function getHistorySuccessRateColor(rate?: number | null, isEmpty?: boolean): string {
  if (isEmpty) return HISTORY_SUCCESS_RATE_COLORS.empty
  if (rate == null || Number.isNaN(rate)) return HISTORY_SUCCESS_RATE_COLORS.empty
  if (rate >= 99) return HISTORY_SUCCESS_RATE_COLORS.ok
  if (rate >= 95) return HISTORY_SUCCESS_RATE_COLORS.degraded
  return HISTORY_SUCCESS_RATE_COLORS.error
}

export function isHistorySuccessStatus(status?: string): boolean {
  return SUCCESS_STATUSES.has(status || '')
}

function isEmptyHistoryBucket(point?: HistoryPoint): boolean {
  if (!point) return true
  return Boolean(point.is_empty) || (point.sample_count ?? 0) === 0
}

export function trimTrailingEmptyHistoryPoints(points: HistoryPoint[]): HistoryPoint[] {
  let end = points.length
  while (end > 0 && isEmptyHistoryBucket(points[end - 1])) {
    end -= 1
  }

  return end === points.length ? points : points.slice(0, end)
}

function getHistoryBucketDurationMs(point?: HistoryPoint): number | null {
  if (!point?.bucket_start || !point?.bucket_end) return null
  const start = new Date(point.bucket_start).getTime()
  const end = new Date(point.bucket_end).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null
  return end - start
}

function getDefaultBucketDurationMs(range: TimeRange): number {
  switch (range) {
    case 1:
      return 5 * 60 * 1000
    case 7:
      return 12 * 60 * 60 * 1000
    case 30:
      return 24 * 60 * 60 * 1000
    default:
      return 24 * 60 * 60 * 1000
  }
}

function createEmptyBucket(startMs: number, endMs: number): HistoryPoint {
  return {
    status: 'unknown',
    latency_ms: null,
    checked_at: new Date(endMs).toISOString(),
    error_message: null,
    response_body: null,
    bucket_start: new Date(startMs).toISOString(),
    bucket_end: new Date(endMs).toISOString(),
    sample_count: 0,
    success_count: 0,
    success_rate: null,
    is_empty: true,
  }
}

function buildBucketFromEvent(point: HistoryPoint, startMs: number): HistoryPoint {
  const success = isHistorySuccessStatus(point.status)
  const checkedAt = new Date(point.checked_at).toISOString()
  return {
    status: point.status,
    latency_ms: success ? point.latency_ms ?? null : null,
    checked_at: checkedAt,
    error_message: success ? null : point.error_message ?? null,
    response_body: null,
    bucket_start: new Date(startMs).toISOString(),
    bucket_end: checkedAt,
    sample_count: 1,
    success_count: success ? 1 : 0,
    success_rate: success ? 100 : 0,
    is_empty: false,
  }
}

function resolveRealtimeBucketWindow(
  checkedAt: string,
  timeRange: TimeRange,
  tzOffsetMinutes: number,
  referenceDurationMs: number,
): { startMs: number, endMs: number } | null {
  const checkedAtMs = new Date(checkedAt).getTime()
  if (!Number.isFinite(checkedAtMs)) return null

  if (timeRange === 1) {
    const durationMs = referenceDurationMs || getDefaultBucketDurationMs(timeRange)
    const startMs = Math.floor(checkedAtMs / durationMs) * durationMs
    return { startMs, endMs: startMs + durationMs }
  }

  const shiftMs = -tzOffsetMinutes * 60 * 1000
  const localMs = checkedAtMs + shiftMs
  const localDate = new Date(localMs)
  const year = localDate.getUTCFullYear()
  const month = localDate.getUTCMonth()
  const day = localDate.getUTCDate()

  if (timeRange === 7) {
    const hour = localDate.getUTCHours()
    const localStartMs = Date.UTC(year, month, day, hour >= 12 ? 12 : 0, 0, 0, 0)
    const startMs = localStartMs - shiftMs
    return { startMs, endMs: startMs + 12 * 60 * 60 * 1000 }
  }

  const localStartMs = Date.UTC(year, month, day, 0, 0, 0, 0)
  const startMs = localStartMs - shiftMs
  return { startMs, endMs: startMs + 24 * 60 * 60 * 1000 }
}

function resolveLocalDayWindow(checkedAt: string, tzOffsetMinutes: number): { startMs: number, endMs: number } | null {
  const checkedAtMs = new Date(checkedAt).getTime()
  if (!Number.isFinite(checkedAtMs)) return null

  const shiftMs = -tzOffsetMinutes * 60 * 1000
  const localMs = checkedAtMs + shiftMs
  const localDate = new Date(localMs)
  const startMs = Date.UTC(
    localDate.getUTCFullYear(),
    localDate.getUTCMonth(),
    localDate.getUTCDate(),
    0,
    0,
    0,
    0,
  ) - shiftMs

  return {
    startMs,
    endMs: startMs + 24 * 60 * 60 * 1000,
  }
}

function mergeBucket(existing: HistoryPoint, incoming: HistoryPoint, startMs: number): HistoryPoint {
  if (existing.is_empty || (existing.sample_count ?? 0) === 0) {
    return buildBucketFromEvent(incoming, startMs)
  }

  const success = isHistorySuccessStatus(incoming.status)
  const previousSampleCount = existing.sample_count ?? 0
  const previousSuccessCount = existing.success_count ?? 0
  const nextSampleCount = previousSampleCount + 1
  const nextSuccessCount = previousSuccessCount + (success ? 1 : 0)

  let nextLatency = existing.latency_ms ?? null
  if (success && incoming.latency_ms != null) {
    if (previousSuccessCount > 0 && existing.latency_ms != null) {
      nextLatency = Math.round(((existing.latency_ms * previousSuccessCount) + incoming.latency_ms) / nextSuccessCount)
    } else {
      nextLatency = incoming.latency_ms
    }
  }

  const checkedAt = new Date(incoming.checked_at).toISOString()

  return {
    status: incoming.status,
    latency_ms: nextLatency,
    checked_at: checkedAt,
    error_message: success ? existing.error_message ?? null : incoming.error_message ?? existing.error_message ?? null,
    response_body: null,
    bucket_start: new Date(startMs).toISOString(),
    bucket_end: checkedAt,
    sample_count: nextSampleCount,
    success_count: nextSuccessCount,
    success_rate: (nextSuccessCount * 100) / nextSampleCount,
    is_empty: false,
  }
}

export function mergeRealtimeHistoryPoint(
  points: HistoryPoint[],
  incoming: HistoryPoint,
  timeRange: TimeRange,
  tzOffsetMinutes: number,
): HistoryPoint[] {
  if (timeRange === 1) {
    const dayWindow = resolveLocalDayWindow(incoming.checked_at, tzOffsetMinutes)
    if (!dayWindow) return points

    const success = isHistorySuccessStatus(incoming.status)
    const nextPoint: HistoryPoint = {
      ...incoming,
      bucket_start: incoming.checked_at,
      bucket_end: incoming.checked_at,
      sample_count: 1,
      success_count: success ? 1 : 0,
      success_rate: success ? 100 : 0,
      is_empty: false,
    }

    return points
      .filter((point) => {
        const checkedAtMs = new Date(point.checked_at).getTime()
        return Number.isFinite(checkedAtMs) && checkedAtMs >= dayWindow.startMs && checkedAtMs < dayWindow.endMs
      })
      .concat(nextPoint)
      .sort((left, right) => new Date(left.checked_at).getTime() - new Date(right.checked_at).getTime())
      .slice(-getHistoryPointLimit(timeRange))
  }

  const pointLimit = getHistoryPointLimit(timeRange)
  const normalized = points.slice(-pointLimit)
  const referenceDurationMs = getHistoryBucketDurationMs(normalized[normalized.length - 1]) ?? getDefaultBucketDurationMs(timeRange)
  const bucketWindow = resolveRealtimeBucketWindow(
    incoming.checked_at,
    timeRange,
    tzOffsetMinutes,
    referenceDurationMs,
  )

  if (!bucketWindow) return normalized
  const { startMs } = bucketWindow
  const next = normalized.map((point) => ({ ...point }))

  if (next.length === 0) {
    return [buildBucketFromEvent(incoming, startMs)]
  }

  while (next.length > 0) {
    const last = next[next.length - 1]
    const lastStartMs = last.bucket_start ? new Date(last.bucket_start).getTime() : NaN
    if (!Number.isFinite(lastStartMs) || lastStartMs >= startMs) break
    next.push(createEmptyBucket(lastStartMs + referenceDurationMs, lastStartMs + referenceDurationMs * 2))
  }

  while (next.length > pointLimit) {
    next.shift()
  }

  const targetIndex = next.findIndex((point) => point.bucket_start && new Date(point.bucket_start).getTime() === startMs)
  if (targetIndex === -1) {
    return next
  }

  next[targetIndex] = mergeBucket(next[targetIndex], incoming, startMs)
  return next
}
