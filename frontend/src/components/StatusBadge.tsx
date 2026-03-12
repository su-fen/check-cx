import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'text-foreground',
        success: 'border-transparent bg-emerald-500 text-white shadow-emerald-500/25',
        warning: 'border-transparent bg-amber-500 text-white shadow-amber-500/25',
        danger: 'border-transparent bg-rose-500 text-white shadow-rose-500/25',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { badgeVariants }

// Status mapping for endpoint statuses
const STATUS_BADGE_MAP: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' | 'secondary' }> = {
  ok: { label: '正常', variant: 'success' },
  degraded: { label: '延迟', variant: 'warning' },
  error: { label: '异常', variant: 'danger' },
  timeout: { label: '超时', variant: 'danger' },
  auth_error: { label: '鉴权失败', variant: 'danger' },
  rate_limited: { label: '限流', variant: 'warning' },
  upstream_error: { label: '上游错误', variant: 'danger' },
  bad_request: { label: '请求错误', variant: 'danger' },
  bad_response: { label: '响应异常', variant: 'danger' },
  not_found: { label: '未找到', variant: 'danger' },
  maintenance: { label: '维护中', variant: 'secondary' },
  unknown: { label: '未知', variant: 'secondary' },
}

export function getStatusBadgeProps(status: string) {
  return STATUS_BADGE_MAP[status] || STATUS_BADGE_MAP.unknown!
}

// Status dot colors for timeline segments
export const STATUS_DOT_COLOR: Record<string, string> = {
  ok: 'bg-emerald-500',
  degraded: 'bg-amber-500',
  error: 'bg-rose-500',
  timeout: 'bg-rose-500',
  auth_error: 'bg-rose-500',
  rate_limited: 'bg-orange-500',
  upstream_error: 'bg-rose-500',
  bad_request: 'bg-rose-500',
  bad_response: 'bg-orange-500',
  not_found: 'bg-rose-500',
  maintenance: 'bg-blue-500',
  unknown: 'bg-gray-400',
}

export function getStatusDotColor(status: string) {
  return STATUS_DOT_COLOR[status] || STATUS_DOT_COLOR.unknown
}
