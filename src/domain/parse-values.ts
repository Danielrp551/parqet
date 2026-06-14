import type { InferenceConfig } from './config'

/**
 * Parsers de bajo nivel compartidos por la inferencia (clasificación) y el
 * casting. Operan sobre strings crudos y respetan el locale (separadores).
 */

const NUMERIC_BODY_RE = /^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/

/** Código con cero a la izquierda (zip/SKU): "007". El "0" solo NO cuenta. */
export function isLeadingZeroCode(s: string): boolean {
  return /^0\d+$/.test(s)
}

/** Cadena de dígitos demasiado larga para representar sin perder precisión. */
export function isLongDigitString(s: string): boolean {
  return /^\d{16,}$/.test(s.replace(/^[+-]/, ''))
}

/**
 * Parsea un string numérico respetando separadores de miles/decimal, símbolos de
 * moneda, porcentaje y negativos entre paréntesis (contabilidad). Devuelve el
 * número o null si no es numérico.
 */
export function parseNumericString(s: string, config: InferenceConfig): number | null {
  let v = s.trim()
  if (v === '') return null

  let percent = false
  if (v.endsWith('%')) {
    percent = true
    v = v.slice(0, -1).trim()
  }

  // símbolos de moneda comunes
  v = v.replace(/[$€£¥₡₱]/g, '').trim()

  // negativo contable: (1,234.50)
  let neg = false
  if (/^\(.*\)$/.test(v)) {
    neg = true
    v = v.slice(1, -1).trim()
  }

  if (config.thousandsSep) v = v.split(config.thousandsSep).join('')
  if (config.decimalSep !== '.') v = v.split(config.decimalSep).join('.')

  if (!NUMERIC_BODY_RE.test(v)) return null
  let n = Number(v)
  if (!Number.isFinite(n)) return null
  if (neg) n = -n
  if (percent) n = n / 100
  return n
}

export interface ParsedDate {
  date: Date
  hasTime: boolean
}

/**
 * Parsea fechas: ISO (YYYY-MM-DD[THH:MM[:SS]]) y con barras/guiones
 * (DD/MM/YYYY o MM/DD/YYYY según `config.dateOrder`). Siempre en UTC.
 */
export function parseDateString(s: string, config: InferenceConfig): ParsedDate | null {
  const v = s.trim()
  if (v === '') return null

  // ISO: 2026-04-11 o 2026-04-11T09:30[:00]
  const iso = /^(\d{4})-(\d{2})-(\d{2})([ T](\d{2}):(\d{2})(:(\d{2}))?)?$/.exec(v)
  if (iso) {
    const [, y, mo, d, , hh, mm, , ss] = iso
    const hasTime = hh !== undefined
    const date = new Date(
      Date.UTC(+y, +mo - 1, +d, hasTime ? +hh : 0, hasTime ? +mm : 0, ss ? +ss : 0),
    )
    if (!validParts(date, +y, +mo - 1, +d)) return null
    return { date, hasTime }
  }

  // dd/mm/yyyy o mm/dd/yyyy (también con guiones), año de 2 o 4 dígitos
  const slash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(v)
  if (slash) {
    const a = +slash[1]
    const b = +slash[2]
    let y = +slash[3]
    if (y < 100) y += y < 70 ? 2000 : 1900
    const day = config.dateOrder === 'dmy' ? a : b
    const month = config.dateOrder === 'dmy' ? b : a
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    const date = new Date(Date.UTC(y, month - 1, day))
    if (!validParts(date, y, month - 1, day)) return null
    return { date, hasTime: false }
  }

  return null
}

function validParts(date: Date, y: number, m: number, d: number): boolean {
  return date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d
}

/** Cuenta dígitos decimales de un número (para sugerir scale). */
export function fractionDigits(n: number): number {
  if (Number.isInteger(n)) return 0
  const s = Math.abs(n).toString()
  const dot = s.indexOf('.')
  if (dot < 0) return 0
  return s.length - dot - 1
}

/** Cuenta dígitos enteros de un número (para sugerir precision). */
export function integerDigits(n: number): number {
  const i = Math.floor(Math.abs(n))
  return i === 0 ? 1 : Math.floor(Math.log10(i)) + 1
}
