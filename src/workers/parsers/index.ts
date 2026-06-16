import type { ParsedWorkbook } from '../../domain/raw-table'
import { parseCsvFile } from './csv'
import { parseXlsxBuffer } from './xlsx'
import { readXlsxSampleStreaming, xlsxMaxSheetBytes, XLSX_STREAM_THRESHOLD } from './xlsx-stream'

/** Filas de muestra por hoja para preview + inferencia. */
export const SAMPLE_ROWS = 1000

export { parseCsvText, parseCsvFile, decodeCsvBuffer, streamCsvFile } from './csv'
export { parseXlsxBuffer, openXlsx, type XlsxStreamReader } from './xlsx'
export { openXlsxStreaming, readXlsxSampleStreaming, xlsxMaxSheetBytes, XLSX_STREAM_THRESHOLD } from './xlsx-stream'

/** ¿Es un .xlsx/.xlsm (OOXML basado en ZIP+XML)? .xlsb/.xls NO lo son. */
function isOoxml(file: File): boolean {
  const n = file.name.toLowerCase()
  return n.endsWith('.xlsx') || n.endsWith('.xlsm')
}

/**
 * ¿Conviene el lector por streaming para este .xlsx? Solo si alguna hoja, sin
 * inflarla, supera el umbral (donde SheetJS reventaría contra el límite de
 * string). Cualquier fallo al inspeccionar → SheetJS (camino probado).
 */
export function shouldStreamXlsx(file: File, data: Uint8Array): boolean {
  if (!isOoxml(file)) return false
  try {
    return xlsxMaxSheetBytes(data) >= XLSX_STREAM_THRESHOLD
  } catch {
    return false
  }
}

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
  const data = new Uint8Array(buf)
  const sheets = shouldStreamXlsx(file, data)
    ? readXlsxSampleStreaming(data, { maxRows })
    : await parseXlsxBuffer(buf, { maxRows })
  const warnings = [...new Set(sheets.flatMap((s) => s.warnings))]
  return { fileName: file.name, source: 'xlsx', sheets, warnings }
}
