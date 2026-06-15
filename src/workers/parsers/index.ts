import type { ParsedWorkbook } from '../../domain/raw-table'
import { parseCsvFile } from './csv'
import { parseXlsxBuffer } from './xlsx'

/** Filas de muestra por hoja para preview + inferencia. */
export const SAMPLE_ROWS = 1000

export { parseCsvText, parseCsvFile, decodeCsvBuffer, streamCsvFile } from './csv'
export { parseXlsxBuffer, openXlsx, type XlsxStreamReader } from './xlsx'

export function isCsvLike(file: File): boolean {
  const name = file.name.toLowerCase()
  return (
    name.endsWith('.csv') ||
    name.endsWith('.tsv') ||
    name.endsWith('.txt') ||
    file.type === 'text/csv' ||
    file.type === 'text/tab-separated-values'
  )
}

/**
 * Parsea un `File` a un `ParsedWorkbook` (una `RawTable` por hoja), tomando solo
 * una muestra acotada de filas. CSV se lee por streaming (preview); XLSX se lee
 * completo en memoria (el formato no es streameable; topa en ~1.048M filas).
 */
export async function parseFileToWorkbook(file: File, maxRows = SAMPLE_ROWS): Promise<ParsedWorkbook> {
  if (isCsvLike(file)) {
    const sheet = await parseCsvFile(file, { maxRows, sheetName: file.name })
    return { fileName: file.name, source: 'csv', sheets: [sheet], warnings: [...sheet.warnings] }
  }
  const buf = await file.arrayBuffer()
  const sheets = await parseXlsxBuffer(buf, { maxRows })
  const warnings = [...new Set(sheets.flatMap((s) => s.warnings))]
  return { fileName: file.name, source: 'xlsx', sheets, warnings }
}
