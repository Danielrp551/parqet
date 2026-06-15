import { useRef } from 'react'
import { useApp } from '../state/store'
import { DEFAULT_CONFIG } from '../domain/config'
import { validateSheet, type SheetValidation } from '../domain/validate'
import type { SheetDraft } from '../domain/schema-draft'

const EMPTY: SheetValidation = {
  columns: [],
  cellMarks: new Map(),
  blockingColumns: 0,
  warnColumns: 0,
  totalCoercedToNull: 0,
  ready: true,
}

/**
 * Valida todas las hojas, pero memoiza POR HOJA con un WeakMap cuyo key es la
 * referencia del `SheetDraft`. Al editar una columna, el store reemplaza SOLO el
 * draft de esa hoja (las demás conservan su referencia), así que únicamente la
 * hoja editada se revalida; el resto sale del cache. Esto evita recalcular todas
 * las hojas en cada pulsación.
 */
export function useAllValidations(): SheetValidation[] {
  const analysis = useApp((s) => s.analysis)
  const drafts = useApp((s) => s.drafts)
  const cache = useRef(new WeakMap<SheetDraft, SheetValidation>())

  if (!analysis) return []

  return analysis.sheets.map((sheet, i) => {
    const draft = drafts[i]
    if (!draft) return EMPTY
    const cached = cache.current.get(draft)
    if (cached) return cached
    const validation = validateSheet(sheet.table, draft, DEFAULT_CONFIG)
    cache.current.set(draft, validation)
    return validation
  })
}
