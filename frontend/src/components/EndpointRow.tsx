import { Zap, Radio } from 'lucide-react'
import { Icon } from '@iconify/react'
import type { EndpointWithStatus, HistoryPoint, TimeRange } from '../types'
import { Badge, getStatusBadgeProps } from './StatusBadge'
import AvailabilityDisplay from './AvailabilityDisplay'
import HistoryChart from './HistoryChart'
import { cn } from '../lib/utils'

function EndpointIcon({ type }: { type: string }) {
  const normalizedType = type.toLowerCase()

  if (normalizedType.startsWith('anthropic')) {
    return <Icon icon="material-icon-theme:claude" width={26} height={26} className="text-foreground/80" />
  }
  if (normalizedType.startsWith('openai')) {
    return <Icon icon="hugeicons:chat-gpt" width={26} height={26} className="text-foreground/80" />
  }
  if (normalizedType.startsWith('gemini')) {
    return <Icon icon="vscode-icons:file-type-gemini" width={26} height={26} className="text-foreground/80" />
  }
  return <Icon icon="lucide:bot" width={26} height={26} className="text-foreground/80" />
}

const PROVIDER_LABEL: Record<string, string> = {
  openai: 'OpenAI',
  openai_chat: 'OpenAI',
  openai_responses: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
}

/** Tech-style decorative corner plus marker */
function CornerPlus({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      className={cn('absolute h-4 w-4 text-muted-foreground/40', className)}
    >
      <line x1="12" y1="0" x2="12" y2="24" />
      <line x1="0" y1="12" x2="24" y2="12" />
    </svg>
  )
}

const formatLatency = (value: number | null | undefined) =>
  typeof value === 'number' ? `${value} ms` : '—'

interface EndpointRowProps {
  endpoint: EndpointWithStatus
  history: HistoryPoint[]
  timeRange: TimeRange
}

export default function EndpointRow({ endpoint, history, timeRange }: EndpointRowProps) {
  const status = endpoint.latest_status || 'unknown'
  const isMaintenance = endpoint.is_maintenance || status === 'maintenance'
  const badgeProps = getStatusBadgeProps(status)
  const providerLabel = PROVIDER_LABEL[endpoint.type.toLowerCase()] || endpoint.type

  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-border/40 bg-background/40 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:shadow-primary/5 hover:border-primary/20">
      {/* Decorative markers */}
      <CornerPlus className="left-2 top-2 opacity-0 transition-opacity group-hover:opacity-100" />
      <CornerPlus className="right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100" />

      <div className="flex-1 p-4 sm:p-5">
        {/* Header: Icon + Name + Badge */}
        <div className="mb-4 flex items-start justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-white/80 to-white/20 shadow-sm ring-1 ring-black/5 transition-transform group-hover:scale-105 dark:from-white/10 dark:to-white/5 dark:ring-white/10 sm:h-12 sm:w-12 sm:rounded-2xl">
              <div className="scale-75 sm:scale-100">
                <EndpointIcon type={endpoint.type} />
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex-1 truncate text-base font-bold leading-none tracking-tight text-foreground sm:text-lg">
                  {endpoint.name}
                </h3>
                <Badge
                  variant={badgeProps.variant}
                  className="shrink-0 whitespace-nowrap rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider shadow-sm backdrop-blur-md sm:px-2.5 sm:py-1 sm:text-xs"
                >
                  {badgeProps.label}
                </Badge>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 font-medium text-muted-foreground/80">
                  {providerLabel}
                </span>
                <span className="break-all font-mono opacity-60">{endpoint.model}</span>
              </div>
            </div>
          </div>
        </div>

        {isMaintenance ? (
          <div className="flex items-center justify-center rounded-lg border border-dashed border-blue-500/30 bg-blue-500/5 p-4 text-xs text-blue-500">
            维护中 · 已暂停时间线采集
          </div>
        ) : (
          <>
            {/* Metrics Grid */}
            <div className="mb-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-muted/30 p-3 transition-colors group-hover:bg-muted/50">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Zap className="h-3.5 w-3.5" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider">对话延迟</span>
                </div>
                <div className="mt-1 font-mono text-lg font-medium leading-none text-foreground">
                  {formatLatency(endpoint.latest_latency_ms)}
                </div>
              </div>

              <div className="rounded-xl bg-muted/30 p-3 transition-colors group-hover:bg-muted/50">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Radio className="h-3.5 w-3.5" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider">端点 PING</span>
                </div>
                <div className="mt-1 font-mono text-lg font-medium leading-none text-foreground">
                  {formatLatency(endpoint.latest_ping_ms)}
                </div>
              </div>
            </div>

            {/* Availability */}
            <div className="space-y-3 border-t border-border/30 pt-4">
              <AvailabilityDisplay
                days={timeRange}
                percent={endpoint.availability}
                successCount={endpoint.success_checks}
                totalCount={endpoint.total_checks}
                isMaintenance={isMaintenance}
              />
            </div>
          </>
        )}
      </div>

      {/* Timeline Section */}
      <div className="border-t border-border/40 bg-muted/10 px-5 py-4">
        <HistoryChart points={history} timeRange={timeRange} />
      </div>
    </div>
  )
}
