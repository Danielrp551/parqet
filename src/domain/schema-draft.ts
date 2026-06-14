import type { TargetType, DecimalOptions, ColumnSpec } from './types'
import type { ColumnProfile } from './inference'
import type { AnalyzedWorkbook } from './analysis'

/** Qué hacer con las celdas que no se pueden castear al tipo elegido. */
export type OnErrorPolicy = 'coerceNull' | 'keepString' | 'abort'

/** Estado editable por el usuario de una columna (fuente de verdad del export). */
export interface ColumnDraft {
  name: string
  index: number
  type: TargetType
  nullable: boolean
  decimal?: DecimalOptions
  included: boolean
  /** Política ante celdas no parseables. Por defecto 'coerceNull'. */
  onError: OnErrorPolicy
}

export interface SheetDraft {
  included: boolean
  columns: ColumnDraft[]
}

export const DEFAULT_DECIMAL: DecimalOptions = { precision: 18, scale: 2 }

export function draftFromProfile(p: ColumnProfile): ColumnDraft {
  return {
    name: p.name,
    index: p.index,
    type: p.suggestedType,
    nullable: p.nullable,
    decimal: p.decimal,
    included: true,
    onError: 'coerceNull',
  }
}

export function draftsFromAnalysis(a: AnalyzedWorkbook): SheetDraft[] {
  return a.sheets.map((s) => ({
    included: true,
    columns: s.profiles.map(draftFromProfile),
  }))
}

export function draftToSpec(d: ColumnDraft): ColumnSpec {
  return {
    name: d.name,
    type: d.type,
    nullable: d.nullable,
    ...(d.type === 'decimal' ? { decimal: d.decimal ?? DEFAULT_DECIMAL } : {}),
  }
}

/** Columnas incluidas de una hoja como ColumnSpec[] (lo que se exporta). */
export function effectiveSpecs(sheet: SheetDraft): ColumnSpec[] {
  return sheet.columns.filter((c) => c.included).map(draftToSpec)
}
