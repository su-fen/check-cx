interface LatencyDisplayProps {
  label: string
  value: number | null
}

export default function LatencyDisplay({ label, value }: LatencyDisplayProps) {
  const getColor = () => {
    if (value === null || value === undefined) return 'text-t-tertiary'
    if (value < 1000) return 'text-t-primary'
    if (value < 3000) return 'text-st-yellow'
    return 'text-st-red'
  }

  return (
    <div className="flex-1 min-w-0">
      <div className="text-[11px] font-medium text-t-tertiary">{label}</div>
      <div className={`text-base font-semibold ${getColor()}`}>
        {value == null ? '--' : `${value} ms`}
      </div>
    </div>
  )
}
