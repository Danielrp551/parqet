import type { TargetType } from '../domain/types'
import type { ColumnState } from '../domain/inference'
import type { Locale } from '../i18n/strings'

export type TypeCategory = 'numeric' | 'temporal' | 'boolean' | 'text'

interface TypeMeta {
  type: TargetType
  category: TypeCategory
  es: string
  en: string
}

export const TYPE_META: TypeMeta[] = [
  { type: 'int32', category: 'numeric', es: 'Entero (32 bits)', en: 'Integer (32-bit)' },
  { type: 'int64', category: 'numeric', es: 'Entero (64 bits)', en: 'Integer (64-bit)' },
  { type: 'float64', category: 'numeric', es: 'Decimal (float)', en: 'Float' },
  { type: 'decimal', category: 'numeric', es: 'Decimal exacto', en: 'Decimal' },
  { type: 'date', category: 'temporal', es: 'Fecha', en: 'Date' },
  { type: 'timestamp', category: 'temporal', es: 'Fecha y hora', en: 'Datetime' },
  { type: 'boolean', category: 'boolean', es: 'Booleano', en: 'Boolean' },
  { type: 'string', category: 'text', es: 'Texto', en: 'Text' },
]

const BY_TYPE: Record<TargetType, TypeMeta> = Object.fromEntries(
  TYPE_META.map((m) => [m.type, m]),
) as Record<TargetType, TypeMeta>

export function typeLabel(type: TargetType, locale: Locale): string {
  const m = BY_TYPE[type]
  return locale === 'es' ? m.es : m.en
}

export function typeCategory(type: TargetType): TypeCategory {
  return BY_TYPE[type].category
}

export const CATEGORY_ORDER: { category: TypeCategory; es: string; en: string }[] = [
  { category: 'numeric', es: 'Numérico', en: 'Numeric' },
  { category: 'temporal', es: 'Temporal', en: 'Temporal' },
  { category: 'boolean', es: 'Booleano', en: 'Boolean' },
  { category: 'text', es: 'Texto', en: 'Text' },
]

/** Clases Tailwind (estáticas) de la píldora por categoría — paleta terrosa. */
export const PILL_CLASS: Record<TypeCategory, string> = {
  numeric: 'bg-steel/10 text-steel border-steel/30 dark:bg-steel/15 dark:text-steel-soft dark:border-steel-soft/30',
  temporal: 'bg-pine/10 text-pine border-pine/30 dark:bg-pine/15 dark:text-pine-soft dark:border-pine-soft/30',
  boolean: 'bg-ochre/10 text-ochre border-ochre/30 dark:bg-ochre/15 dark:text-ochre-soft dark:border-ochre-soft/30',
  text: 'bg-stone-200/60 text-stone-600 border-stone-300 dark:bg-stone-800/70 dark:text-stone-300 dark:border-stone-700',
}

/** Color del punto de categoría (para el dot de cada tipo en el menú). */
export const PILL_DOT: Record<TypeCategory, string> = {
  numeric: 'bg-steel',
  temporal: 'bg-pine',
  boolean: 'bg-ochre',
  text: 'bg-stone-400',
}

/** Clases Tailwind del badge de estado de columna — paleta terrosa. */
export const STATE_CLASS: Record<ColumnState, string> = {
  confident: 'bg-pine/12 text-pine dark:bg-pine/15 dark:text-pine-soft',
  ambiguous: 'bg-ochre/12 text-ochre dark:bg-ochre/15 dark:text-ochre-soft',
  mixed: 'bg-ochre/12 text-ochre dark:bg-ochre/15 dark:text-ochre-soft',
  undetected: 'bg-brick/12 text-brick dark:bg-brick/15 dark:text-brick-soft',
  empty: 'bg-stone-200/60 text-stone-500 dark:bg-stone-800 dark:text-stone-400',
}
