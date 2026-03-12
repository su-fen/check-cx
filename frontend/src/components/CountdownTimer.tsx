import { useState, useEffect } from 'react'

interface CountdownTimerProps {
  nextCheckTime: string
}

export default function CountdownTimer({ nextCheckTime }: CountdownTimerProps) {
  const [remaining, setRemaining] = useState('')

  useEffect(() => {
    const update = () => {
      const diff = new Date(nextCheckTime).getTime() - Date.now()
      if (diff <= 0) {
        setRemaining('0m 00s')
        return
      }
      const mins = Math.floor(diff / 60000)
      const secs = Math.floor((diff % 60000) / 1000)
      setRemaining(`${mins}m ${secs.toString().padStart(2, '0')}s`)
    }

    update()
    const interval = setInterval(update, 1000)
    return () => clearInterval(interval)
  }, [nextCheckTime])

  return (
    <div className="text-[10px] text-gray-400 uppercase tracking-wide">
      Next Update in <span className="font-mono font-medium text-gray-600">{remaining}</span>
    </div>
  )
}
