import type { RawCell, RawTable } from './raw-table'
import type { TargetType, DecimalOptions, ColumnSpec } from './types'
import type { InferenceConfig } from './config'
import { isNullToken } from './config'
import {
  parseNumericString,
  parseDateString,
  isLeadingZeroCode,
  isLongDigitString,
  fractionDigits,
  integerDigits,
} from './parse-values'

const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

export type ColumnState = 'confident' | 'ambiguous' | 'mixed' | 'undetected' | 'empty'

export interface ColumnProfile {
  name: string
  index: number
  suggestedType: TargetType
  decimal?: DecimalOptions
  nullable: boolean
  /** 0..1 */
  confidence: number
  state: ColumnState
  nullCount: number
  nonNullCount: number
  coverage: Partial<Record<TargetType, number>>
  sample: string[]
}

const SPECIFICS: TargetType[] = ['boolean', 'date', 'timestamp', 'int32', 'int64', 'float64']
const SPECIFICITY: Record<string, number> = {
  boolean: 6,
  date: 5,
  timestamp: 4,
  int32: 3,
  int64: 2,
  float64: 1,
}

/** Conjunto de TargetType específicos que una celda satisface (string es implícito). */
export function classifyCell(cell: RawCell, config: InferenceConfig): Set<TargetType> {
  const out = new Set<TargetType>()
  if (cell.kind === 'empty' || cell.kind === 'error' || cell.value === null) return out
  if (cell.kind === 'boolean') {
    out.add('boolean')
    return out
  }
  if (cell.kind === 'number') {
    addNumeric(out, cell.value as number)
    return out
  }
  if (cell.kind === 'date') {
    out.add('date')
    out.add('timestamp')
    return out
  }

  const s = (cell.value as string).trim()
  if (s === '' || isNullToken(s, config)) return out

  const lower = s.toLowerCase()
  if (config.trueTokensInfer.includes(lower) || config.falseTokensInfer.includes(lower)) {
    out.add('boolean')
    return out
  }
  if (isLeadingZeroCode(s) || isLongDigitString(s)) return out // proteger códigos -> solo texto

  const n = parseNumericString(s, config)
  if (n !== null) addNumeric(out, n)

  const d = parseDateString(s, config)
  if (d) {
    if (d.hasTime) out.add('timestamp')
    else {
      out.add('date')
      out.add('timestamp')
    }
  }
  return out
}

function addNumeric(out: Set<TargetType>, n: number): void {
  if (Number.isInteger(n)) {
    if (n >= INT32_MIN && n <= INT32_MAX) out.add('int32')
    out.add('int64')
  }
  out.add('float64')
}

/** Infiere el perfil de una columna a partir de sus celdas (la muestra). */
export function inferColumn(
  cells: RawCell[],
  name: string,
  index: number,
  config: InferenceConfig,
): ColumnProfile {
  const total = cells.length
  const nonNull: RawCell[] = []
  let nullCount = 0
  for (const c of cells) {
    if (isNullCell(c, config)) nullCount++
    else nonNull.push(c)
  }
  const nonNullCount = nonNull.length
  const sample = nonNull.slice(0, 3).map(cellSampleText)
  const nullable = nullCount > 0

  if (nonNullCount === 0) {
    return mk(name, index, 'string', undefined, true, 0, 'empty', nullCount, 0, {}, sample)
  }

  const counts: Record<string, number> = {}
  for (const cell of nonNull) {
    for (const t of classifyCell(cell, config)) counts[t] = (counts[t] ?? 0) + 1
  }
  const coverage: Partial<Record<TargetType, number>> = {}
  for (const t of SPECIFICS) coverage[t] = (counts[t] ?? 0) / nonNullCount

  // Cabecera que indica código -> texto, sin importar el contenido numérico.
  if (config.codeHeaderRegex.test(name)) {
    return mk(name, index, 'string', undefined, nullable, 0.9, 'confident', nullCount, nonNullCount, coverage, sample)
  }

  const ranked = SPECIFICS.filter((t) => (coverage[t] ?? 0) > 0).sort(
    (a, b) => coverage[b]! - coverage[a]! || SPECIFICITY[b] - SPECIFICITY[a],
  )
  const best = ranked[0]
  const bestCov = best ? coverage[best]! : 0
  const currencyHint = config.currencyHeaderRegex.test(name) || hasCurrencyFormat(nonNull)

  if (best && bestCov >= config.mixedThreshold) {
    let suggested = best
    let decimal: DecimalOptions | undefined
    if (best === 'float64' && currencyHint) {
      suggested = 'decimal'
      decimal = suggestDecimal(nonNull, config)
    }
    const state: ColumnState = familyAmbiguity(coverage, config) ? 'ambiguous' : 'confident'
    const confidence = adjustConfidence(bestCov, nonNull)
    return mk(name, index, suggested, decimal, nullable, confidence, state, nullCount, nonNullCount, coverage, sample)
  }

  if (best && bestCov >= 0.5) {
    return mk(name, index, 'string', undefined, nullable, bestCov, 'mixed', nullCount, nonNullCount, coverage, sample)
  }

  const nullFraction = total > 0 ? nullCount / total : 0
  if (nullFraction >= config.sparseNullFraction) {
    return mk(name, index, 'string', undefined, nullable, 0.2, 'undetected', nullCount, nonNullCount, coverage, sample)
  }
  // texto libre legítimo
  return mk(name, index, 'string', undefined, nullable, 0.85, 'confident', nullCount, nonNullCount, coverage, sample)
}

/** Infiere los perfiles de todas las columnas de una hoja (transpone la muestra). */
export function inferSheet(table: RawTable, config: InferenceConfig): ColumnProfile[] {
  const profiles: ColumnProfile[] = []
  for (let c = 0; c < table.columnCount; c++) {
    const cells = table.rows.map((row) => row[c] ?? { kind: 'empty' as const, value: null })
    profiles.push(inferColumn(cells, table.header[c] ?? `Columna ${c + 1}`, c, config))
  }
  return profiles
}

/** Convierte un perfil (o un override) en el ColumnSpec que consume el encoder. */
export function profileToSpec(profile: ColumnProfile): ColumnSpec {
  return {
    name: profile.name,
    type: profile.suggestedType,
    nullable: profile.nullable,
    ...(profile.decimal ? { decimal: profile.decimal } : {}),
  }
}

// --- helpers -----------------------------------------------------------------

function isNullCell(c: RawCell, config: InferenceConfig): boolean {
  if (c.kind === 'empty' || c.value === null) return true
  if (c.kind === 'string' && isNullToken(c.value as string, config)) return true
  return false
}

function familyAmbiguity(coverage: Partial<Record<TargetType, number>>, config: InferenceConfig): boolean {
  const numeric = Math.max(coverage.int32 ?? 0, coverage.int64 ?? 0, coverage.float64 ?? 0)
  const temporal = Math.max(coverage.date ?? 0, coverage.timestamp ?? 0)
  const bool = coverage.boolean ?? 0
  const strong = [numeric, temporal, bool].filter((c) => c >= config.mixedThreshold)
  return strong.length >= 2
}

function adjustConfidence(bestCov: number, nonNull: RawCell[]): number {
  const native = nonNull.filter((c) => c.kind === 'number' || c.kind === 'date' || c.kind === 'boolean').length
  const nativeFraction = native / nonNull.length
  let conf = bestCov
  if (nativeFraction > 0.8) conf += 0.05
  else if (nativeFraction < 0.2) conf -= 0.1
  return Math.max(0, Math.min(1, conf))
}

function hasCurrencyFormat(cells: RawCell[]): boolean {
  return cells.some((c) => typeof c.numFmt === 'string' && /[$€£¥]/.test(c.numFmt))
}

function suggestDecimal(cells: RawCell[], config: InferenceConfig): DecimalOptions {
  let scale = 0
  let intDigits = 1
  for (const c of cells) {
    const n =
      c.kind === 'number'
        ? (c.value as number)
        : c.kind === 'string'
          ? parseNumericString(c.value as string, config)
          : null
    if (n === null) continue
    scale = Math.max(scale, fractionDigits(n))
    intDigits = Math.max(intDigits, integerDigits(n))
  }
  scale = Math.min(scale, 6)
  const precision = Math.min(intDigits + scale, 38)
  return { precision: Math.max(precision, scale + 1), scale }
}

function cellSampleText(c: RawCell): string {
  if (c.value instanceof Date) return c.value.toISOString().slice(0, 19).replace('T', ' ')
  if (c.text !== undefined) return c.text
  return String(c.value)
}

function mk(
  name: string,
  index: number,
  suggestedType: TargetType,
  decimal: DecimalOptions | undefined,
  nullable: boolean,
  confidence: number,
  state: ColumnState,
  nullCount: number,
  nonNullCount: number,
  coverage: Partial<Record<TargetType, number>>,
  sample: string[],
): ColumnProfile {
  return { name, index, suggestedType, decimal, nullable, confidence, state, nullCount, nonNullCount, coverage, sample }
}
