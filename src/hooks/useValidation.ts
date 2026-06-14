import { useMemo } from 'react'
import { useApp } from '../state/store'
import { DEFAULT_CONFIG } from '../domain/config'
import { validateSheet, type SheetValidation } from '../domain/validate'

const EMPTY: SheetValidation = {
  columns: [],
  cellMarks: new Map(),
  blockingColumns: 0,
  warnColumns: 0,
  totalCoercedToNull: 0,
  ready: true,
}

/** Valida todas las hojas (memoizado). Se recalcula al editar cualquier draft. */
export function useAllValidations(): SheetValidation[] {
  const analysis = useApp((s) => s.analysis)
  const drafts = useApp((s) => s.drafts)
  return useMemo(() => {
    if (!analysis) return []
    return analysis.sheets.map((s, i) =>
      drafts[i] ? validateSheet(s.table, drafts[i], DEFAULT_CONFIG) : EMPTY,
    )
  }, [analysis, drafts])
}
