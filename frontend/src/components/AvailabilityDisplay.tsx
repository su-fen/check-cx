interface AvailabilityDisplayProps {
  days: 1 | 7 | 30
  percent: number
  successCount: number
  totalCount: number
  isMaintenance?: boolean
}

const PERIOD_LABELS: Record<number, string> = {
  1: '1 天',
  7: '7 天',
  30: '30 天',
}

function getAvailabilityColorStyle(pct: number | null | undefined) {
  if (pct === null || pct === undefined) return undefined
  const clamped = Math.max(0, Math.min(100, pct))
  const hue = (clamped / 100) * 120
  return { color: `hsl(${hue} 80% 45%)` }
}

export default function AvailabilityDisplay({ days, percent, successCount, totalCount, isMaintenance }: AvailabilityDisplayProps) {
  const pctLabel = `${percent.toFixed(2)}%`

  if (isMaintenance) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-dashed border-blue-500/30 bg-blue-500/5 px-3 py-2">
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-500">
            可用性 ({PERIOD_LABELS[days]})
          </p>
          <p className="text-[10px] text-blue-500/70">
            {totalCount > 0 ? `维护前 ${successCount}/${totalCount} 成功` : '维护中 · 已暂停统计'}
          </p>
        </div>
        <span className="font-mono text-sm font-bold text-blue-500">{pctLabel}</span>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between rounded-lg bg-muted/30 px-3 py-2">
      <div className="space-y-1">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          可用性 ({PERIOD_LABELS[days]})
        </p>
        <p className="text-[10px] text-muted-foreground">
          {totalCount > 0 ? `${successCount}/${totalCount} 成功` : '暂无数据'}
        </p>
      </div>
      <span
        className="font-mono text-sm font-bold"
        style={getAvailabilityColorStyle(percent)}
      >
        {pctLabel}
      </span>
    </div>
  )
}
