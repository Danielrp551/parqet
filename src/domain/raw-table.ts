/**
 * Modelo "crudo" intermedio entre el archivo de origen y la inferencia de tipos.
 *
 * La extracción es FIEL: preserva el tipo de origen de cada celda (la celda es la
 * verdad) sin interpretar todavía. La inferencia (Fase 3) y el casting (Fase 4)
 * operan sobre esto. Para archivos grandes, una `RawTable` solo contiene una
 * MUESTRA acotada de filas (para preview e inferencia); la conversión completa
 * re-procesa el archivo por streaming (Fase 5).
 */

export type RawCellKind = 'string' | 'number' | 'boolean' | 'date' | 'error' | 'empty'

export interface RawCell {
  kind: RawCellKind
  /**
   * Valor crudo fiel:
   * - string  -> string
   * - number  -> number
   * - boolean -> boolean
   * - date    -> Date (de Excel con cellDates; UTC)
   * - error   -> string (código de error de Excel, p. ej. "#DIV/0!")
   * - empty   -> null
   */
  value: string | number | boolean | Date | null
  /** Texto formateado tal como se ve (Excel `cell.w`). Solo si difiere del valor. */
  text?: string
  /** Formato numérico de Excel (`cell.z`): pista de fecha/moneda/porcentaje. */
  numFmt?: string
}

export interface RawTable {
  /** Nombre de la hoja (o del archivo, para CSV). */
  sheetName: string
  /** Encabezados (uno por columna). Derivados de la fila de cabecera o sintéticos. */
  header: string[]
  /** Filas de datos (sin la cabecera), cada una con `columnCount` celdas. */
  rows: RawCell[][]
  /** Número de columnas. */
  columnCount: number
  /** Filas de datos incluidas en esta muestra. */
  rowCount: number
  /** Índice 0-based de la fila usada como cabecera en el grid original; -1 si es sintética. */
  headerRowIndex: number
  /** `true` si la muestra fue truncada (hay más filas en el archivo). */
  truncated: boolean
  /** Avisos de extracción (epoch 1904, merges, encoding/delimitador, etc.). */
  warnings: string[]
  /**
   * `true` si la hoja NO se pudo leer (p. ej. su XML interno supera el límite de
   * string de V8 ~512 MB). No es una hoja vacía: es ilegible y hay que avisarlo.
   */
  unreadable?: boolean
}

export interface ParsedWorkbook {
  fileName: string
  source: 'csv' | 'xlsx'
  /** Una `RawTable` por hoja (CSV = 1). */
  sheets: RawTable[]
  warnings: string[]
}

// --- Constructores de celdas ---------------------------------------------------

export const EMPTY_CELL: RawCell = { kind: 'empty', value: null }

export function stringCell(value: string): RawCell {
  return value === '' ? EMPTY_CELL : { kind: 'string', value }
}

export function isRowEmpty(row: RawCell[]): boolean {
  return row.every((c) => c.kind === 'empty')
}

/** Texto visible de una celda (para mostrar en preview). */
export function cellText(cell: RawCell): string {
  if (cell.kind === 'empty' || cell.value === null) return ''
  if (cell.text !== undefined) return cell.text
  if (cell.value instanceof Date) return cell.value.toISOString()
  return String(cell.value)
}
