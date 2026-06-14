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

/** Clases Tailwind (estáticas) de la píldora por categoría. */
export const PILL_CLASS: Record<TypeCategory, string> = {
  numeric: 'bg-sky-100 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  temporal:
    'bg-violet-100 text-violet-700 border-violet-300 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
  boolean:
    'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  text: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700',
}

/** Clases Tailwind del badge de estado de columna. */
export const STATE_CLASS: Record<ColumnState, string> = {
  confident: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  ambiguous: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  mixed: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  undetected: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  empty: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400',
}
