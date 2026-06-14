import { useApp } from '../state/store'
import { dict, type StringKey } from './strings'

/** Hook de traducción ligado al locale del store. */
export function useI18n(): { t: (key: StringKey) => string; locale: 'es' | 'en' } {
  const locale = useApp((s) => s.locale)
  return {
    locale,
    t: (key) => dict[locale][key],
  }
}
