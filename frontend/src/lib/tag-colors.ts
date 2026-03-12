export function parseTagList(tags?: string | null): string[] {
  if (!tags) return []
  return tags.split(',').map((tag) => tag.trim()).filter(Boolean)
}

/** Known tag → display label mapping */
const TAG_LABEL_MAP: Record<string, string> = {
  commercial: '商业',
  business: '商业',
  '商业': '商业',
  public: '公益',
  free: '公益',
  '公益': '公益',
}

/** Known tag → color class mapping */
const TAG_COLOR_MAP: Record<string, string> = {
  '商业': 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400',
  '公益': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400',
}

const FALLBACK_COLORS = [
  'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400',
  'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400',
  'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400',
  'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400',
  'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-400',
]

function hashTag(value: string) {
  let hash = 0
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

/** Resolve a raw tag value to its display label */
export function getTagLabel(tag: string): string {
  return TAG_LABEL_MAP[tag.toLowerCase()] ?? TAG_LABEL_MAP[tag] ?? tag
}

/** Get the color class for a tag (uses label-based mapping first, then hash fallback) */
export function getTagColorClass(tag: string): string {
  const label = getTagLabel(tag)
  if (TAG_COLOR_MAP[label]) return TAG_COLOR_MAP[label]
  const index = hashTag(tag) % FALLBACK_COLORS.length
  return FALLBACK_COLORS[index]
}
