import type { RawCell } from './raw-table'
import { isRowEmpty } from './raw-table'

export interface HeaderDetection {
  /** Índice 0-based de la fila de cabecera en el grid original; -1 si sintética. */
  headerRowIndex: number
  /** Primera fila de DATOS en el grid original. */
  dataStartRow: number
  /** Encabezados derivados (uno por columna). */
  headers: string[]
}

const NUMERIC_RE = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2})?/
const SLASH_DATE_RE = /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/
const BOOL_RE = /^(true|false|yes|no|s[ií]|y|n|t|f|0|1)$/i

/**
 * Heurística de detección de fila de cabecera, CONSCIENTE DEL CONTENIDO (clave
 * para CSV, donde toda celda es string): una celda "parece valor" si su contenido
 * luce numérico/fecha/booleano; "parece etiqueta" si es texto que no luce valor.
 *
 * 1. Salta filas iniciales vacías.
 * 2. La primera fila no vacía es candidata.
 * 3. Es cabecera si es mayormente etiquetas Y la fila siguiente "parece datos"
 *    (cambia a valor en alguna columna, o es bastante menos textual).
 * 4. Si no, encabezados sintéticos (Columna 1..N) y esa fila ya son datos.
 */
export function detectHeader(grid: RawCell[][], maxScan = 15): HeaderDetection {
  let start = 0
  while (start < grid.length && isRowEmpty(grid[start])) start++

  if (start >= grid.length) {
    return { headerRowIndex: -1, dataStartRow: grid.length, headers: [] }
  }

  const scanned = grid.slice(start, start + maxScan)
  const colCount = Math.max(0, ...scanned.map((r) => r.length))
  const candidate = grid[start]
  const next = grid[start + 1]

  const candidateLabelScore = labelScore(candidate)
  const looksLikeHeader =
    candidateLabelScore >= 0.6 &&
    (!next || rowTurnsToData(candidate, next) || labelScore(next) < candidateLabelScore - 0.1)

  if (looksLikeHeader) {
    return { headerRowIndex: start, dataStartRow: start + 1, headers: deriveHeaders(candidate, colCount) }
  }
  return { headerRowIndex: -1, dataStartRow: start, headers: syntheticHeaders(colCount) }
}

/** Fracción de celdas no vacías que "parecen etiqueta". */
function labelScore(row: RawCell[]): number {
  const nonEmpty = row.filter((c) => c.kind !== 'empty')
  if (nonEmpty.length === 0) return 0
  const labels = nonEmpty.filter(isLabelLike).length
  return labels / nonEmpty.length
}

/** ¿Alguna columna donde la cabecera parece etiqueta y la fila siguiente parece valor? */
function rowTurnsToData(header: RawCell[], next: RawCell[]): boolean {
  const n = Math.min(header.length, next.length)
  for (let i = 0; i < n; i++) {
    if (isLabelLike(header[i]) && isValueLike(next[i])) return true
  }
  return false
}

function isValueLike(cell: RawCell): boolean {
  if (cell.kind === 'number' || cell.kind === 'date' || cell.kind === 'boolean') return true
  if (cell.kind === 'string') return looksLikeValue(cell.value as string)
  return false
}

function isLabelLike(cell: RawCell): boolean {
  if (cell.kind !== 'string') return false
  return !looksLikeValue(cell.value as string)
}

function looksLikeValue(s: string): boolean {
  const v = s.trim()
  if (v === '') return false
  return NUMERIC_RE.test(v) || ISO_DATE_RE.test(v) || SLASH_DATE_RE.test(v) || BOOL_RE.test(v)
}

function deriveHeaders(row: RawCell[], colCount: number): string[] {
  const used = new Map<string, number>()
  const out: string[] = []
  for (let i = 0; i < colCount; i++) {
    const cell = row[i]
    let name = cell ? rawText(cell).trim() : ''
    if (!name) name = `Columna ${i + 1}`
    if (used.has(name)) {
      const count = (used.get(name) ?? 1) + 1
      used.set(name, count)
      name = `${name} (${count})`
    } else {
      used.set(name, 1)
    }
    out.push(name)
  }
  return out
}

function syntheticHeaders(colCount: number): string[] {
  return Array.from({ length: colCount }, (_, i) => `Columna ${i + 1}`)
}

function rawText(cell: RawCell): string {
  if (cell.kind === 'empty' || cell.value === null) return ''
  if (cell.text !== undefined) return cell.text
  if (cell.value instanceof Date) return cell.value.toISOString()
  return String(cell.value)
}
