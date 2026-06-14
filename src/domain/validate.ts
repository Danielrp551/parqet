import type { RawCell, RawTable } from './raw-table'
import type { TargetType, TypedValue, ColumnSpec } from './types'
import type { InferenceConfig } from './config'
import { castCell, type CastErrorReason } from './cast'
import { draftToSpec, type ColumnDraft, type SheetDraft } from './schema-draft'

export type ColumnStatus = 'ok' | 'warn' | 'error'
export type ErrorReason = CastErrorReason | 'null_in_non_nullable'

export interface CellError {
  rowIndex: number
  columnIndex: number
  column: string
  rawText: string
  targetType: TargetType
  reason: ErrorReason
  message: string
}

/** Resultado completo del casteo de una columna (incluye valores: para exportar). */
export interface ColumnCast {
  columnIndex: number
  name: string
  values: TypedValue[]
  effectiveType: TargetType
  effectiveNullable: boolean
  errors: CellError[]
  coercedToNull: number
  nullCount: number
  status: ColumnStatus
}

const SAMPLE_ERRORS = 8

/**
 * Castea una columna entera aplicando la política de error del draft.
 * - keepString: degrada toda la columna a texto (no se pierde valor).
 * - coerceNull: las celdas no parseables → null (warn).
 * - abort: las celdas no parseables se reportan como error bloqueante.
 */
export function castColumn(
  cells: RawCell[],
  draft: ColumnDraft,
  columnIndex: number,
  config: InferenceConfig,
): ColumnCast {
  const policy = draft.onError

  if (policy === 'keepString') {
    const spec: ColumnSpec = { name: draft.name, type: 'string', nullable: true }
    const values: TypedValue[] = []
    let nullCount = 0
    for (const cell of cells) {
      const out = castCell(cell, spec, config)
      if (out.status === 'value') values.push(out.value)
      else {
        values.push(null)
        nullCount++
      }
    }
    return {
      columnIndex,
      name: draft.name,
      values,
      effectiveType: 'string',
      effectiveNullable: true,
      errors: [],
      coercedToNull: 0,
      nullCount,
      status: 'ok',
    }
  }

  const spec = draftToSpec(draft)
  const values: TypedValue[] = []
  const errors: CellError[] = []
  let coercedToNull = 0
  let nullCount = 0
  let effectiveNullable = draft.nullable

  for (let r = 0; r < cells.length; r++) {
    const cell = cells[r]
    const out = castCell(cell, spec, config)

    if (out.status === 'value') {
      values.push(out.value)
      continue
    }

    if (out.status === 'null') {
      values.push(null)
      nullCount++
      if (!spec.nullable) {
        if (policy === 'abort') {
          errors.push(mkErr(r, columnIndex, draft, cell, 'null_in_non_nullable', 'Nulo en columna no-anulable'))
        } else {
          effectiveNullable = true // coerceNull auto-habilita nullable
        }
      }
      continue
    }

    // error de casteo
    values.push(null)
    nullCount++
    effectiveNullable = true
    if (policy === 'coerceNull') coercedToNull++
    errors.push(mkErr(r, columnIndex, draft, cell, out.reason, out.message))
  }

  const status: ColumnStatus = errors.length === 0 ? 'ok' : policy === 'abort' ? 'error' : 'warn'

  return {
    columnIndex,
    name: draft.name,
    values,
    effectiveType: draft.type,
    effectiveNullable,
    errors,
    coercedToNull,
    nullCount,
    status,
  }
}

// --- Validación a nivel hoja (resúmenes + marcas de celda, sin retener valores) ---

export interface ColumnValidation {
  columnIndex: number
  name: string
  status: ColumnStatus
  errorCount: number
  coercedToNull: number
  nullCount: number
  effectiveType: TargetType
  sampleErrors: CellError[]
}

export interface SheetValidation {
  columns: ColumnValidation[]
  /** Marca por celda "row:col" → severidad, para resaltar en el preview. */
  cellMarks: Map<string, ColumnStatus>
  blockingColumns: number
  warnColumns: number
  totalCoercedToNull: number
  /** No hay errores bloqueantes (lista para exportar). */
  ready: boolean
}

/** Valida todas las columnas INCLUIDAS de una hoja sobre su muestra. */
export function validateSheet(
  table: RawTable,
  draft: SheetDraft,
  config: InferenceConfig,
): SheetValidation {
  const columns: ColumnValidation[] = []
  const cellMarks = new Map<string, ColumnStatus>()
  let blockingColumns = 0
  let warnColumns = 0
  let totalCoercedToNull = 0

  for (let c = 0; c < draft.columns.length; c++) {
    const col = draft.columns[c]
    if (!col.included) {
      columns.push({
        columnIndex: c,
        name: col.name,
        status: 'ok',
        errorCount: 0,
        coercedToNull: 0,
        nullCount: 0,
        effectiveType: col.type,
        sampleErrors: [],
      })
      continue
    }

    const cells = table.rows.map((row) => row[c] ?? { kind: 'empty' as const, value: null })
    const cast = castColumn(cells, col, c, config)

    if (cast.status === 'error') blockingColumns++
    else if (cast.status === 'warn') warnColumns++
    totalCoercedToNull += cast.coercedToNull

    for (const e of cast.errors) cellMarks.set(`${e.rowIndex}:${e.columnIndex}`, cast.status)

    columns.push({
      columnIndex: c,
      name: col.name,
      status: cast.status,
      errorCount: cast.errors.length,
      coercedToNull: cast.coercedToNull,
      nullCount: cast.nullCount,
      effectiveType: cast.effectiveType,
      sampleErrors: cast.errors.slice(0, SAMPLE_ERRORS),
    })
  }

  return {
    columns,
    cellMarks,
    blockingColumns,
    warnColumns,
    totalCoercedToNull,
    ready: blockingColumns === 0,
  }
}

function mkErr(
  rowIndex: number,
  columnIndex: number,
  draft: ColumnDraft,
  cell: RawCell,
  reason: ErrorReason,
  message: string,
): CellError {
  return {
    rowIndex,
    columnIndex,
    column: draft.name,
    rawText: cellRawText(cell),
    targetType: draft.type,
    reason,
    message,
  }
}

function cellRawText(cell: RawCell): string {
  if (cell.kind === 'empty' || cell.value === null) return ''
  if (cell.text !== undefined) return cell.text
  if (cell.value instanceof Date) return cell.value.toISOString()
  return String(cell.value)
}
