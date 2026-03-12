import type { TimeRange } from '../types'
import { TIME_RANGE_OPTIONS } from '../lib/history'

interface FilterBarProps {
  activeTag: string
  onTagChange: (tag: string) => void
  timeRange: TimeRange
  onTimeRangeChange: (range: TimeRange) => void
}

const tags = [
  { label: '全部', value: '' },
  { label: '异常', value: 'disconnected' },
  { label: '公益', value: 'public' },
  { label: '商业', value: 'commercial' },
]

function PillButton({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
        active
          ? 'bg-btn-active text-btn-active-text'
          : 'bg-btn-inactive text-t-secondary border border-border hover:border-t-tertiary'
      }`}
    >
      {children}
    </button>
  )
}

export default function FilterBar({
  activeTag,
  onTagChange,
  timeRange,
  onTimeRangeChange,
}: FilterBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-2">
        {tags.map((tag) => (
          <PillButton key={tag.value} active={activeTag === tag.value} onClick={() => onTagChange(tag.value)}>
            {tag.label}
          </PillButton>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-t-tertiary">时间:</span>
        {TIME_RANGE_OPTIONS.map((range) => (
          <PillButton key={range.value} active={timeRange === range.value} onClick={() => onTimeRangeChange(range.value)}>
            {range.label}
          </PillButton>
        ))}
      </div>
    </div>
  )
}
