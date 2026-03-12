import { Activity, Github, Sun, Moon, Search, X, RefreshCcw } from 'lucide-react'
import { cn } from '../../lib/utils'
import { TIME_RANGE_OPTIONS } from '../../lib/history'
import type { TimeRange, OverallStats } from '../../types'

export type TagFilter = 'all' | '商业' | '公益'

const TAG_FILTER_OPTIONS: { value: TagFilter; label: string }[] = [
  { value: 'all', label: '默认' },
  { value: '商业', label: '商业' },
  { value: '公益', label: '公益' },
]

interface HeaderProps {
  searchQuery: string
  onSearchChange: (query: string) => void
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  timeRange: TimeRange
  onTimeRangeChange: (range: TimeRange) => void
  tagFilter: TagFilter
  onTagFilterChange: (filter: TagFilter) => void
  stats: OverallStats | null
  onRefresh: () => void
  isRefreshing?: boolean
}

export default function Header({
  searchQuery,
  onSearchChange,
  theme,
  onToggleTheme,
  timeRange,
  onTimeRangeChange,
  tagFilter,
  onTagFilterChange,
  stats,
  onRefresh,
  isRefreshing = false,
}: HeaderProps) {
  const getOverallStatusLabel = () => {
    if (!stats) return 'Loading'
    if (stats.overall_status === 'OPERATIONAL' || stats.error_count === 0) return 'Operational'
    if (stats.overall_status === 'DEGRADED') return 'Degraded'
    return 'Outage'
  }

  const getOverallDotColor = () => {
    if (!stats || stats.overall_status === 'OPERATIONAL' || stats.error_count === 0) return 'bg-green-500'
    if (stats.overall_status === 'DEGRADED') return 'bg-amber-500'
    return 'bg-red-500'
  }

  return (
    <header className="relative z-10 mb-8 flex flex-col justify-between gap-6 sm:mb-12 sm:gap-8 lg:flex-row lg:items-end">
      <div className="space-y-4">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-foreground text-background sm:h-8 sm:w-8">
            <Activity className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </div>
          <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground sm:text-sm">
            System Status
          </span>
          <div className="h-3 w-[1px] bg-border/60 sm:h-4" />
          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground sm:text-xs"
          >
            <Github className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            <span>GitHub</span>
          </a>
          <div className="h-3 w-[1px] bg-border/60 sm:h-4" />
          <button
            onClick={onToggleTheme}
            className="relative flex h-9 w-9 items-center justify-center rounded-full border border-border/40 bg-background/60 backdrop-blur-sm transition-all hover:bg-background/80"
            title={theme === 'light' ? '切换到暗色模式' : '切换到亮色模式'}
          >
            {theme === 'light' ? (
              <Sun className="h-[1.2rem] w-[1.2rem]" />
            ) : (
              <Moon className="h-[1.2rem] w-[1.2rem]" />
            )}
          </button>
        </div>

        <h1 className="max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl md:text-6xl">
          AI SERVICES <br />
          <span className="text-muted-foreground">INTELLIGENCE MONITOR</span>
        </h1>

        <div className="flex max-w-2xl flex-col gap-2 text-[11px] text-muted-foreground sm:text-sm md:text-base">
          <p className="leading-relaxed">
            <span className="block whitespace-nowrap tracking-[-0.01em]">
              实时追踪各大 AI 模型对话接口的可用性、延迟与官方服务状态。
            </span>
            <br />
            Advanced performance metrics for next-gen intelligence.
          </p>
        </div>
      </div>

      <div className="flex w-full flex-col items-start gap-3 sm:gap-4 lg:items-end">
        <div className="relative w-full sm:w-64 lg:w-72">
          <input
            type="text"
            placeholder="搜索分组..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-10 w-full rounded-full border border-border/60 bg-background/50 pl-10 pr-10 text-sm backdrop-blur-sm transition-colors placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Tag Filter */}
        <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/50 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span className="pl-1">分组</span>
          <div className="flex items-center gap-1 rounded-full bg-muted/30 p-0.5">
            {TAG_FILTER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => onTagFilterChange(option.value)}
                className={cn(
                  'rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors',
                  tagFilter === option.value
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {/* Time Range Selector */}
        <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/50 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span className="pl-1">可用性区间</span>
          <div className="flex items-center gap-1 rounded-full bg-muted/30 p-0.5">
            {TIME_RANGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => onTimeRangeChange(option.value)}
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

        {/* Status Pill */}
        <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/50 px-4 py-1.5 backdrop-blur-sm">
          <span className="relative flex h-2.5 w-2.5">
            <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-75', getOverallDotColor())} />
            <span className={cn('relative inline-flex h-2.5 w-2.5 rounded-full', getOverallDotColor())} />
          </span>
          <span className="text-xs font-semibold uppercase tracking-wider">{getOverallStatusLabel()}</span>
        </div>

        {/* Stats summary + Refresh */}
        {stats && (
          <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
            {stats.ok_count > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                {stats.ok_count} 正常
              </span>
            )}
            {stats.error_count > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                {stats.error_count} 异常
              </span>
            )}
            {stats.maintenance_count > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                {stats.maintenance_count} 维护
              </span>
            )}
            <span className="opacity-30">|</span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className={cn(
                'flex items-center gap-1.5 rounded-full border border-border/60 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:border-border/80 hover:text-foreground',
                isRefreshing && 'cursor-not-allowed opacity-60',
              )}
            >
              <RefreshCcw className={cn('h-3 w-3', isRefreshing && 'animate-spin')} />
              刷新
            </button>
          </div>
        )}
      </div>
    </header>
  )
}
