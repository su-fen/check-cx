import { useMemo } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import type { HistoryPoint, TimeRange } from '../types'
import { getStatusDotColor, Badge, getStatusBadgeProps } from './StatusBadge'
import { cn } from '../lib/utils'
import {
  formatHistoryCheckedAt,
  formatHistoryBucketRange,
  formatHistorySuccessRate,
  getHistoryPointLimit,
  getHistoryStatusLabel,
} from '../lib/history'

interface HistoryChartProps {
  points: HistoryPoint[]
  timeRange: TimeRange
}

const SEGMENT_LIMIT = 60

const formatLatency = (value: number | null | undefined) =>
  typeof value === 'number' ? `${value} ms` : '—'

function getPointStatus(point: HistoryPoint, timeRange: TimeRange): string {
  if (timeRange === 1) {
    return point.status || 'unknown'
  }
  if (point.is_empty || (point.sample_count ?? 0) === 0) return 'unknown'
  const rate = point.success_rate
  if (rate === null || rate === undefined) return point.status || 'unknown'
  if (rate >= 100) return 'ok'
  if (rate >= 80) return 'degraded'
  return 'error'
}

export default function HistoryChart({ points, timeRange }: HistoryChartProps) {
  const pointLimit = getHistoryPointLimit(timeRange)
  const isSingleRequest = timeRange === 1

  const segments = useMemo(() => {
    const visiblePoints = points.slice(-pointLimit)
    return Array.from({ length: SEGMENT_LIMIT }, (_, index) => {
      const pointIndex = visiblePoints.length - SEGMENT_LIMIT + index
      return pointIndex >= 0 ? visiblePoints[pointIndex] ?? null : null
    })
  }, [points, pointLimit])

  const segmentCount = useMemo(() => {
    return segments.filter((s) => s !== null).length
  }, [segments])

  if (points.length === 0) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-border/50 bg-muted/10 p-4 text-xs text-muted-foreground">
        NO DATA AVAILABLE
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        <span>{segmentCount <= 1 ? 'History (latest)' : `History (${segmentCount}pts)`}</span>
      </div>

      <Tooltip.Provider delayDuration={0} disableHoverableContent>
        <div className="relative h-8 w-full overflow-hidden rounded-sm bg-muted/20">
          <div className="flex h-full w-full gap-[2px] p-[2px]">
            {segments.map((segment, index) => {
              if (!segment) {
                return (
                  <div
                    key={`placeholder-${index}`}
                    className="flex-1 rounded-[1px] bg-muted/10"
                  />
                )
              }

              const status = getPointStatus(segment, timeRange)
              const dotColor = getStatusDotColor(status)
              const badgeProps = getStatusBadgeProps(status)

              return (
                <Tooltip.Root key={`seg-${index}`}>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      className={cn(
                        'relative block h-full w-full flex-1 rounded-[1px] transition-all duration-200',
                        dotColor,
                        'hover:opacity-80 hover:scale-y-110',
                      )}
                      aria-label={`${segment.checked_at} · ${getHistoryStatusLabel(status)}`}
                    />
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="top"
                      className="pointer-events-none z-50 w-64 space-y-3 rounded-xl border border-border/50 bg-background/95 p-4 shadow-xl backdrop-blur-xl"
                      sideOffset={5}
                    >
                      <div className="flex items-center justify-between border-b border-border/50 pb-2">
                        <Badge variant={badgeProps.variant} className="h-5 px-1.5 text-[10px]">
                          {badgeProps.label}
                        </Badge>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {isSingleRequest
                            ? formatHistoryCheckedAt(segment.checked_at)
                            : formatHistoryBucketRange(segment.bucket_start, segment.bucket_end)
                          }
                        </span>
                      </div>

                      <div className="grid gap-2 text-xs">
                        {isSingleRequest ? (
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground">Latency</span>
                            <span className="font-mono font-medium">{formatLatency(segment.latency_ms)}</span>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">成功率</span>
                              <span className="font-mono font-medium">{formatHistorySuccessRate(segment.success_rate ?? null)}</span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">成功 / 总数</span>
                              <span className="font-mono font-medium">{segment.success_count ?? 0} / {segment.sample_count ?? 0}</span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">平均延迟</span>
                              <span className="font-mono font-medium">{formatLatency(segment.latency_ms)}</span>
                            </div>
                          </>
                        )}
                      </div>

                      {segment.error_message && (
                        <div className="rounded bg-muted/30 p-2 text-[10px] text-muted-foreground break-words">
                          {segment.error_message}
                        </div>
                      )}
                      <Tooltip.Arrow className="fill-background/95" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              )
            })}
          </div>
        </div>
      </Tooltip.Provider>

      <div className="flex justify-between text-[9px] font-medium uppercase tracking-widest text-muted-foreground/50">
        <span>Past</span>
        <span>Now</span>
      </div>
    </div>
  )
}
