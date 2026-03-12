export const DEFAULT_SITE_TITLE = 'Check-CX'

const SITE_TITLE_UPDATED_EVENT = 'checkcx:site-title-updated'

export function normalizeSiteTitle(value?: string | null): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed === '' ? DEFAULT_SITE_TITLE : trimmed
}

export function applySiteTitle(value?: string | null) {
  if (typeof document === 'undefined') return
  document.title = normalizeSiteTitle(value)
}

export function emitSiteTitleUpdate(value?: string | null) {
  if (typeof window === 'undefined') return
  const title = normalizeSiteTitle(value)
  applySiteTitle(title)
  window.dispatchEvent(new CustomEvent<string>(SITE_TITLE_UPDATED_EVENT, { detail: title }))
}

export function subscribeSiteTitleUpdates(listener: (title: string) => void) {
  if (typeof window === 'undefined') {
    return () => {}
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<string>
    listener(normalizeSiteTitle(customEvent.detail))
  }

  window.addEventListener(SITE_TITLE_UPDATED_EVENT, handler)
  return () => window.removeEventListener(SITE_TITLE_UPDATED_EVENT, handler)
}
