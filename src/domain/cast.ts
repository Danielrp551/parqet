import type { RawCell } from './raw-table'
import type { ColumnSpec, TypedValue } from './types'
import type { InferenceConfig } from './config'
import { isNullToken } from './config'
import { parseNumericString, parseDateString } from './parse-values'

export type CastErrorReason = 'parse_failed' | 'out_of_range' | 'not_integer' | 'excel_error'

export type CastOutcome =
  | { status: 'value'; value: Exclude<TypedValue, null> }
  | { status: 'null' }
  | { status: 'error'; reason: CastErrorReason; message: string }

const INT32_MIN = -2147483648
const INT32_MAX = 2147483647
const INT64_MIN = -(2n ** 63n)
const INT64_MAX = 2n ** 63n - 1n
const DAY_MS = 86_400_000

/**
 * Castea una celda cruda al tipo objetivo del `ColumnSpec`. Devuelve el valor
 * tipado listo para el encoder (int64→bigint, decimal→number, date/timestamp→Date),
 * un null intencional, o un error localizable. Determinista: solo depende de la
 * celda, el spec y la config.
 */
export function castCell(cell: RawCell, spec: ColumnSpec, config: InferenceConfig): CastOutcome {
  if (cell.kind === 'empty' || cell.value === null) return { status: 'null' }
  if (cell.kind === 'string' && isNullToken(cell.value as string, config)) return { status: 'null' }

  if (cell.kind === 'error') {
    if (spec.type === 'string') return { status: 'value', value: String(cell.value) }
    return { status: 'error', reason: 'excel_error', message: `Error de Excel: ${String(cell.value)}` }
  }

  switch (spec.type) {
    case 'string':
      return { status: 'value', value: cellToString(cell) }
    case 'boolean':
      return castBoolean(cell, config)
    case 'int32':
      return castInteger(cell, config, 32)
    case 'int64':
      return castInteger(cell, config, 64)
    case 'float64':
    case 'decimal':
      return castFloat(cell, config)
    case 'date':
      return castDate(cell, config, false)
    case 'timestamp':
      return castDate(cell, config, true)
  }
}

function cellToString(cell: RawCell): string {
  if (cell.value instanceof Date) return cell.value.toISOString()
  if (cell.text !== undefined) return cell.text
  return String(cell.value)
}

function castBoolean(cell: RawCell, config: InferenceConfig): CastOutcome {
  if (cell.kind === 'boolean') return { status: 'value', value: cell.value as boolean }
  if (cell.kind === 'number') {
    if (cell.value === 1) return { status: 'value', value: true }
    if (cell.value === 0) return { status: 'value', value: false }
    return err('parse_failed', `No es booleano: ${String(cell.value)}`)
  }
  if (cell.kind === 'string') {
    const s = (cell.value as string).trim().toLowerCase()
    if (config.trueTokensCast.includes(s)) return { status: 'value', value: true }
    if (config.falseTokensCast.includes(s)) return { status: 'value', value: false }
  }
  return err('parse_failed', `No es booleano: ${String(cell.value)}`)
}

function castInteger(cell: RawCell, config: InferenceConfig, bits: 32 | 64): CastOutcome {
  let big: bigint
  if (cell.kind === 'number') {
    if (!Number.isInteger(cell.value)) return err('not_integer', `No es entero: ${String(cell.value)}`)
    big = BigInt(cell.value as number)
  } else if (cell.kind === 'string') {
    let s = (cell.value as string).trim()
    if (config.thousandsSep) s = s.split(config.thousandsSep).join('')
    if (!/^[+-]?\d+$/.test(s)) {
      // ¿quizá es decimal? entonces "no es entero"
      const n = parseNumericString(cell.value as string, config)
      if (n !== null) return err('not_integer', `No es entero: ${String(cell.value)}`)
      return err('parse_failed', `No es número: ${String(cell.value)}`)
    }
    big = BigInt(s)
  } else {
    return err('parse_failed', `No es entero: ${String(cell.value)}`)
  }

  if (bits === 32) {
    if (big < BigInt(INT32_MIN) || big > BigInt(INT32_MAX)) {
      return err('out_of_range', `Fuera de rango int32: ${big.toString()}`)
    }
    return { status: 'value', value: Number(big) }
  }
  if (big < INT64_MIN || big > INT64_MAX) {
    return err('out_of_range', `Fuera de rango int64: ${big.toString()}`)
  }
  return { status: 'value', value: big }
}

function castFloat(cell: RawCell, config: InferenceConfig): CastOutcome {
  if (cell.kind === 'number') return { status: 'value', value: cell.value as number }
  if (cell.kind === 'string') {
    const n = parseNumericString(cell.value as string, config)
    if (n !== null) return { status: 'value', value: n }
  }
  return err('parse_failed', `No es número: ${String(cell.value)}`)
}

function castDate(cell: RawCell, config: InferenceConfig, withTime: boolean): CastOutcome {
  if (cell.kind === 'date') {
    const d = cell.value as Date
    return { status: 'value', value: withTime ? d : truncateToUtcDay(d) }
  }
  if (cell.kind === 'string') {
    const parsed = parseDateString(cell.value as string, config)
    if (parsed) {
      return { status: 'value', value: withTime ? parsed.date : truncateToUtcDay(parsed.date) }
    }
  }
  return err('parse_failed', `No es fecha: ${String(cell.value)}`)
}

function truncateToUtcDay(d: Date): Date {
  return new Date(Math.floor(d.getTime() / DAY_MS) * DAY_MS)
}

function err(reason: CastErrorReason, message: string): CastOutcome {
  return { status: 'error', reason, message }
}

export interface CastPreview {
  convert: number
  toNull: number
  error: number
  total: number
}

/** Cuenta cómo quedaría una columna con el tipo elegido (para preview en vivo). */
export function previewColumn(cells: RawCell[], spec: ColumnSpec, config: InferenceConfig): CastPreview {
  let convert = 0
  let toNull = 0
  let error = 0
  for (const cell of cells) {
    const out = castCell(cell, spec, config)
    if (out.status === 'value') convert++
    else if (out.status === 'null') toNull++
    else error++
  }
  return { convert, toNull, error, total: cells.length }
}
