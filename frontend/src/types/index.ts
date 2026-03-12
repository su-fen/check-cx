export interface GroupSummary {
  group_name: string
  tag: string
  website_url: string
  total_count: number
  ok_count: number
  error_count: number
  maintenance_count: number
}

export interface EndpointWithStatus {
  id: string
  name: string
  type: string
  model: string
  endpoint_url: string
  group_name: string
  enabled: boolean
  is_maintenance: boolean
  latest_status: string
  latest_latency_ms: number | null
  latest_ping_ms: number | null
  availability: number
  total_checks: number
  success_checks: number
}

export interface HistoryPoint {
  status: string
  latency_ms: number | null
  checked_at: string
  error_message?: string | null
  response_body?: string | null
  bucket_start?: string
  bucket_end?: string
  sample_count?: number
  success_count?: number
  success_rate?: number | null
  is_empty?: boolean
}

export interface OverallStats {
  total_endpoints: number
  ok_count: number
  error_count: number
  maintenance_count: number
  overall_status: string
}

export interface GroupDetailResponse {
  group: GroupSummary
  endpoints: EndpointWithStatus[]
  histories: Record<string, HistoryPoint[]>
  last_updated: string | null
  poll_interval_minutes: number
  poll_interval_label: string
}

export interface GlobalAnnouncement {
  enabled: boolean
  title: string
  message: string
}

export interface PublicSiteSettings {
  site_title: string
}

export type TimeRange = 1 | 7 | 30
