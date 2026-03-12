import { useEffect, useRef } from 'react'
import { SSEManager } from '../lib/sse'

export function useSSE(url: string, event: string, callback: (data: unknown) => void) {
  const managerRef = useRef<SSEManager | null>(null)
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  }, [callback])

  useEffect(() => {
    const manager = new SSEManager(url)
    managerRef.current = manager

    const handler = (data: unknown) => {
      callbackRef.current(data)
    }

    manager.subscribe(event, handler)
    manager.connect()

    return () => {
      manager.disconnect()
      managerRef.current = null
    }
  }, [url, event])
}
