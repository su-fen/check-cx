import { useState, useMemo, type HTMLAttributes } from 'react'
import { ChevronDown, ExternalLink, GripVertical } from 'lucide-react'
import * as Collapsible from '@radix-ui/react-collapsible'
import { Link } from 'react-router-dom'
import type { GroupSummary, EndpointWithStatus, HistoryPoint, TimeRange } from '../types'
import { Badge } from './StatusBadge'
import { parseTagList, getTagColorClass, getTagLabel } from '../lib/tag-colors'
import { cn } from '../lib/utils'
import EndpointRow from './EndpointRow'

interface GroupCardProps {
  group: GroupSummary
  timeRange: TimeRange
  endpoints?: EndpointWithStatus[]
  histories?: Map<string, HistoryPoint[]>
  loading?: boolean
  dragHandleProps?: HTMLAttributes<HTMLSpanElement>
}

export default function GroupCard({
  group,
  timeRange,
  endpoints = [],
  histories = new Map(),
  loading = false,
  dragHandleProps,
}: GroupCardProps) {
  const [open, setOpen] = useState(false)

  const tags = useMemo(() => parseTagList(group.tag), [group.tag])
  const groupDetailPath = useMemo(() => `/group/${encodeURIComponent(group.group_name)}`, [group.group_name])
  const websiteURL = group.website_url?.trim()

  const gridColsClass = useMemo(() => {
    if (endpoints.length > 4) {
      return 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
    }
    return 'grid-cols-1 md:grid-cols-2'
  }, [endpoints.length])

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <div className="rounded-3xl border bg-white/30 p-4 backdrop-blur-sm dark:bg-black/10 sm:p-6">
        <div className="flex items-center justify-between gap-3 sm:gap-4">
          {dragHandleProps && (
            <span
              {...dragHandleProps}
              className={cn(
                'flex-shrink-0 p-2 text-muted-foreground transition-colors hover:text-foreground',
                dragHandleProps.className,
              )}
            >
              <GripVertical className="h-5 w-5" />
            </span>
          )}

          <Collapsible.Trigger asChild>
            <button className="group/trigger flex flex-1 min-w-0 items-center gap-3 text-left transition hover:opacity-80 focus-visible:outline-none sm:gap-4">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-black/5 transition-colors dark:bg-white/10 dark:ring-white/10 sm:h-10 sm:w-10">
                <ChevronDown className={cn(
                  'h-4 w-4 text-foreground transition-transform duration-200 sm:h-5 sm:w-5',
                  open && 'rotate-180',
                )} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <h2 className="truncate text-lg font-bold tracking-tight text-foreground sm:text-2xl">
                    {group.group_name}
                  </h2>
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
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  {group.ok_count > 0 && (
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                      {group.ok_count} 正常
                    </span>
                  )}
                  {group.error_count > 0 && (
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                      {group.error_count} 异常
                    </span>
                  )}
                  {group.maintenance_count > 0 && (
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                      {group.maintenance_count} 维护
                    </span>
                  )}
                </div>
              </div>
            </button>
          </Collapsible.Trigger>

          {websiteURL && (
            <a
              href={websiteURL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted/50 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-10 sm:w-10"
              title="打开分组外链"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}

          <Link
            to={groupDetailPath}
            className="group flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-foreground px-3 text-xs font-semibold text-background transition-all hover:bg-foreground/90 sm:h-10 sm:px-5 sm:text-sm"
          >
            <span>详情</span>
            <ExternalLink className="h-3.5 w-3.5 opacity-70" />
          </Link>
        </div>

        <Collapsible.Content>
          <div className="mt-4">
            {loading ? (
              <div className="py-8 text-center text-sm text-muted-foreground">加载中...</div>
            ) : endpoints.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">暂无端点</div>
            ) : (
              <div className={`grid gap-6 ${gridColsClass}`}>
                {endpoints.map((ep) => (
                  <EndpointRow
                    key={ep.id}
                    endpoint={ep}
                    history={histories.get(ep.id) || []}
                    timeRange={timeRange}
                  />
                ))}
              </div>
            )}
          </div>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  )
}
