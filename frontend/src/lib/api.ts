import type {
  GlobalAnnouncement,
  GroupDetailResponse,
  GroupSummary,
  EndpointWithStatus,
  HistoryPoint,
  OverallStats,
  PublicSiteSettings,
  TimeRange,
} from '../types'
import { getHistoryTimezoneOffsetMinutes, trimTrailingEmptyHistoryPoints } from './history'

const BASE = '/api/v1'
const inflightGetRequests = new Map<string, Promise<unknown>>()

export class APIError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'APIError'
    this.status = status
  }
}

function buildRequestKey(path: string, init?: RequestInit): string | null {
  const method = (init?.method ?? 'GET').toUpperCase()
  if (method !== 'GET') return null

  const headers = new Headers(init?.headers)
  const normalizedHeaders = Array.from(headers.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}:${value}`)
    .join('|')

  return `${method} ${BASE}${path} ${init?.credentials ?? 'same-origin'} ${normalizedHeaders}`
}

async function executeRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init)
  if (!res.ok) {
    let message = `API error: ${res.status} ${res.statusText}`
    try {
      const data = await res.json() as { error?: string }
      if (typeof data.error === 'string' && data.error.trim() !== '') {
        message = data.error
      }
    } catch {
      // ignore
    }
    throw new APIError(res.status, message)
  }
  return res.json()
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const key = buildRequestKey(path, init)
  if (!key) {
    return executeRequest<T>(path, init)
  }

  const inflight = inflightGetRequests.get(key)
  if (inflight) {
    return inflight as Promise<T>
  }

  // Dashboard 在 React StrictMode 开发态会经历一次模拟 mount，复用相同 GET 可避免初始化接口重复打到后端。
  const requestPromise = executeRequest<T>(path, init).finally(() => {
    if (inflightGetRequests.get(key) === requestPromise) {
      inflightGetRequests.delete(key)
    }
  })
  inflightGetRequests.set(key, requestPromise)
  return requestPromise
}

function buildHistoryQuery(days: TimeRange, tzOffsetMinutes: number = getHistoryTimezoneOffsetMinutes()): string {
  const params = new URLSearchParams({
    days: String(days),
    tz_offset_minutes: String(tzOffsetMinutes),
  })
  return params.toString()
}

function normalizeHistoryRecord(record: Record<string, HistoryPoint[]>): Record<string, HistoryPoint[]> {
  return Object.fromEntries(
    Object.entries(record).map(([endpointId, points]) => [endpointId, trimTrailingEmptyHistoryPoints(points)]),
  )
}

export function fetchGroups(): Promise<GroupSummary[]> {
  return request<GroupSummary[]>('/groups')
}

export function fetchGroupDetail(
  groupName: string,
  days: TimeRange = 7,
  tzOffsetMinutes: number = getHistoryTimezoneOffsetMinutes(),
): Promise<GroupDetailResponse> {
  return request<GroupDetailResponse>(
    `/groups/${encodeURIComponent(groupName)}?${buildHistoryQuery(days, tzOffsetMinutes)}`,
  ).then((data) => ({
    ...data,
    histories: normalizeHistoryRecord(data.histories),
  }))
}

export function fetchGroupEndpoints(groupName: string, days: TimeRange = 7): Promise<EndpointWithStatus[]> {
  return request<EndpointWithStatus[]>(`/groups/${encodeURIComponent(groupName)}/endpoints?days=${days}`)
}

export function fetchAllEndpoints(days: TimeRange = 7): Promise<EndpointWithStatus[]> {
  return request<EndpointWithStatus[]>(`/endpoints?days=${days}`)
}

export function fetchEndpointHistory(endpointId: string, days: TimeRange = 7, tzOffsetMinutes: number = getHistoryTimezoneOffsetMinutes()): Promise<HistoryPoint[]> {
  return request<HistoryPoint[]>(`/endpoints/${endpointId}/history?${buildHistoryQuery(days, tzOffsetMinutes)}`)
    .then(trimTrailingEmptyHistoryPoints)
}

export function fetchGroupHistories(groupName: string, days: TimeRange = 7, tzOffsetMinutes: number = getHistoryTimezoneOffsetMinutes()): Promise<Record<string, HistoryPoint[]>> {
  return request<Record<string, HistoryPoint[]>>(`/groups/${encodeURIComponent(groupName)}/history?${buildHistoryQuery(days, tzOffsetMinutes)}`)
    .then(normalizeHistoryRecord)
}

export function fetchAllEndpointHistories(days: TimeRange = 7, tzOffsetMinutes: number = getHistoryTimezoneOffsetMinutes()): Promise<Record<string, HistoryPoint[]>> {
  return request<Record<string, HistoryPoint[]>>(`/endpoint-histories?${buildHistoryQuery(days, tzOffsetMinutes)}`)
    .then(normalizeHistoryRecord)
}

export function fetchStats(): Promise<OverallStats> {
  return request<OverallStats>('/stats')
}

export function fetchAnnouncement(): Promise<GlobalAnnouncement> {
  return request<GlobalAnnouncement>('/announcement')
}

export function fetchPublicSiteSettings(): Promise<PublicSiteSettings> {
  return request<PublicSiteSettings>('/site-settings')
}
