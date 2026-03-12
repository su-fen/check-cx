import { RefreshCw } from 'lucide-react'
import type { OverallStats } from '../types'

interface StatusOverviewProps {
  stats: OverallStats | null
  onRefresh: () => void
}

export default function StatusOverview({ stats, onRefresh }: StatusOverviewProps) {
  const getOverallStatus = () => {
    if (!stats) return { label: '加载中...', dotColor: 'bg-gray-400' }
    if (stats.overall_status === 'OPERATIONAL') return { label: '所有系统正常运行', dotColor: 'bg-st-green' }
    if (stats.overall_status === 'DEGRADED') return { label: '部分服务降级', dotColor: 'bg-st-yellow' }
    if (stats.overall_status === 'OUTAGE') return { label: '服务中断', dotColor: 'bg-st-red' }
    if (stats.error_count === 0) return { label: '所有系统正常运行', dotColor: 'bg-st-green' }
    if (stats.error_count < stats.total_endpoints / 2) return { label: '部分服务降级', dotColor: 'bg-st-yellow' }
    return { label: '服务中断', dotColor: 'bg-st-red' }
  }

  const status = getOverallStatus()

  return (
    <div className="flex items-center justify-between bg-card border border-border rounded-xl px-5 py-3.5">
      <div className="flex items-center gap-2.5">
        <span className={`w-2.5 h-2.5 rounded-full ${status.dotColor} animate-pulse`} />
        <span className="text-[15px] font-semibold text-t-primary">{status.label}</span>
      </div>
      <div className="flex items-center gap-5">
        <div className="flex items-center gap-5">
          {stats && stats.ok_count > 0 && (
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-t-secondary">
              <span className="w-1.5 h-1.5 rounded-full bg-st-green" />
              {stats.ok_count} 正常
            </span>
          )}
          {stats && stats.error_count > 0 && (
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-t-secondary">
              <span className="w-1.5 h-1.5 rounded-full bg-st-red" />
              {stats.error_count} 异常
            </span>
          )}
          {stats && stats.maintenance_count > 0 && (
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-t-secondary">
              <span className="w-1.5 h-1.5 rounded-full bg-st-yellow" />
              {stats.maintenance_count} 维护
            </span>
          )}
        </div>
        <button
          onClick={onRefresh}
          className="flex items-center gap-1.5 text-xs font-medium text-t-secondary border border-border rounded-md px-3 py-1.5 hover:bg-search transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          刷新
        </button>
      </div>
    </div>
  )
}
