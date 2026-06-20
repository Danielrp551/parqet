import type { RawCell, RawTable } from './raw-table'
import { EMPTY_CELL } from './raw-table'
import { detectHeader } from './detect-header'

export interface BuildOptions {
  /** Máximo de filas de datos a conservar (muestra). 0/undefined = todas. */
  maxRows?: number
  /** Avisos previos (de la extracción). */
  warnings?: string[]
  /** Indica si la fuente ya estaba truncada antes de construir (streaming). */
  preTruncated?: boolean
}

/**
 * Construye una `RawTable` a partir de un grid de celdas crudas: detecta la
 * cabecera, normaliza el ancho de las filas y aplica el tope de muestra.
 */
export function buildRawTable(grid: RawCell[][], sheetName: string, opts: BuildOptions = {}): RawTable {
  const warnings = [...(opts.warnings ?? [])]
  const detection = detectHeader(grid)

  // OJO: nada de `Math.max(0, ...grid.map(...))`: con el archivo completo
  // (maxRows:0) la grilla tiene cientos de miles de filas y el spread como
  // argumentos revienta con "Maximum call stack size exceeded". Bucle, no spread.
  let maxRowWidth = 0
  for (const r of grid) if (r.length > maxRowWidth) maxRowWidth = r.length
  const columnCount = Math.max(detection.headers.length, maxRowWidth)

  const headers = padHeaders(detection.headers, columnCount)

  let dataRows = grid.slice(detection.dataStartRow)
  let truncated = opts.preTruncated ?? false
  if (opts.maxRows && dataRows.length > opts.maxRows) {
    dataRows = dataRows.slice(0, opts.maxRows)
    truncated = true
  }

  const rows = dataRows.map((row) => normalizeRow(row, columnCount))

  return {
    sheetName,
    header: headers,
    rows,
    columnCount,
    rowCount: rows.length,
    headerRowIndex: detection.headerRowIndex,
    truncated,
    warnings,
  }
}

function padHeaders(headers: string[], columnCount: number): string[] {
  const out = headers.slice(0, columnCount)
  for (let i = out.length; i < columnCount; i++) out.push(`Columna ${i + 1}`)
  return out
}

function normalizeRow(row: RawCell[], columnCount: number): RawCell[] {
  if (row.length === columnCount) return row
  if (row.length > columnCount) return row.slice(0, columnCount)
  const out = row.slice()
  while (out.length < columnCount) out.push(EMPTY_CELL)
  return out
}
