type SSECallback = (data: unknown) => void

export class SSEManager {
  private url: string
  private eventSource: EventSource | null = null
  private subscribers: Map<string, Set<SSECallback>> = new Map()
  private listeners: Map<string, (event: MessageEvent) => void> = new Map()
  private reconnectAttempt = 0
  private maxReconnectDelay = 30000
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null

  constructor(url: string) {
    this.url = url
  }

  connect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.eventSource) {
      this.eventSource.close()
      this.eventSource = null
    }
    this.listeners.clear()

    this.eventSource = new EventSource(this.url)

    this.eventSource.onopen = () => {
      this.reconnectAttempt = 0
    }

    this.eventSource.onmessage = (event) => {
      const payload = this.parsePayload(event.data)
      this.dispatch('message', payload)
    }

    this.eventSource.onerror = () => {
      this.eventSource?.close()
      this.eventSource = null
      this.listeners.clear()
      this.scheduleReconnect()
    }

    for (const eventType of this.subscribers.keys()) {
      if (eventType === '*') continue
      this.attachListener(eventType)
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempt), this.maxReconnectDelay)
    this.reconnectAttempt++
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
  }

  private parsePayload(data: string): unknown {
    if (!data) return null
    try {
      return JSON.parse(data)
    } catch {
      return data
    }
  }

  private dispatch(eventType: string, payload: unknown) {
    const callbacks = this.subscribers.get(eventType)
    if (callbacks) {
      callbacks.forEach((cb) => cb(payload))
    }
    const wildcardCallbacks = this.subscribers.get('*')
    if (wildcardCallbacks) {
      wildcardCallbacks.forEach((cb) => cb({ type: eventType, data: payload }))
    }
  }

  private attachListener(eventType: string) {
    if (!this.eventSource) return
    if (this.listeners.has(eventType)) return

    const handler = (event: MessageEvent) => {
      const payload = this.parsePayload(event.data)
      this.dispatch(eventType, payload)
    }
    this.listeners.set(eventType, handler)
    this.eventSource.addEventListener(eventType, handler as EventListener)
  }

  private detachListener(eventType: string) {
    const handler = this.listeners.get(eventType)
    if (handler && this.eventSource) {
      this.eventSource.removeEventListener(eventType, handler as EventListener)
    }
    this.listeners.delete(eventType)
  }

  subscribe(event: string, callback: SSECallback) {
    if (!this.subscribers.has(event)) {
      this.subscribers.set(event, new Set())
    }
    this.subscribers.get(event)!.add(callback)
    if (this.eventSource && event !== '*') {
      this.attachListener(event)
    }
  }

  unsubscribe(event: string, callback: SSECallback) {
    const callbacks = this.subscribers.get(event)
    if (!callbacks) return

    callbacks.delete(callback)
    if (callbacks.size === 0) {
      this.subscribers.delete(event)
      if (event !== '*') {
        this.detachListener(event)
      }
    }
  }

  disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.eventSource) {
      this.eventSource.close()
      this.eventSource = null
    }
    this.listeners.clear()
    this.subscribers.clear()
  }
}
