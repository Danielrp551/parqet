import type { Locale } from '../i18n/strings'

/** Formatea bytes a una cadena legible (KB/MB/GB) según el locale. */
export function formatBytes(bytes: number, locale: Locale = 'es'): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const nf = new Intl.NumberFormat(locale === 'es' ? 'es' : 'en', { maximumFractionDigits: 1 })
  return `${nf.format(value)} ${units[unit]}`
}
