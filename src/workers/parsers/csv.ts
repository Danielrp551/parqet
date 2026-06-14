import Papa from 'papaparse'
import type { RawCell, RawTable } from '../../domain/raw-table'
import { stringCell } from '../../domain/raw-table'
import { buildRawTable } from '../../domain/build-raw-table'

export interface CsvParseOptions {
  /** Máximo de filas de datos para la muestra (preview/inferencia). */
  maxRows?: number
  /** Delimitador forzado; por defecto autodetección de PapaParse. */
  delimiter?: string
  /** Nombre de la hoja (por defecto el nombre del archivo). */
  sheetName?: string
}

const DELIM_NAMES: Record<string, string> = {
  ',': 'coma',
  ';': 'punto y coma',
  '\t': 'tabulación',
  '|': 'barra vertical',
}

/** Quita el BOM y decodifica como UTF-8. */
export function decodeCsvBuffer(buf: ArrayBuffer): string {
  let bytes = new Uint8Array(buf)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bytes = bytes.subarray(3)
  }
  return new TextDecoder('utf-8').decode(bytes)
}

/** Parsea texto CSV completo (o una porción) a una `RawTable`. */
export function parseCsvText(text: string, opts: CsvParseOptions = {}): RawTable {
  const preview = opts.maxRows ? opts.maxRows + 1 : 0 // +1 por la posible cabecera
  const result = Papa.parse<string[]>(text, {
    delimiter: opts.delimiter ?? '',
    dynamicTyping: false,
    skipEmptyLines: 'greedy',
    preview,
  })

  return resultToRawTable(result, opts)
}

function resultToRawTable(result: Papa.ParseResult<string[]>, opts: CsvParseOptions): RawTable {
  const warnings: string[] = []
  const delim = result.meta.delimiter
  if (delim && DELIM_NAMES[delim]) warnings.push(`Delimitador detectado: ${DELIM_NAMES[delim]}.`)
  for (const err of result.errors.slice(0, 3)) {
    warnings.push(`CSV: ${err.message} (fila ${(err.row ?? 0) + 1}).`)
  }

  const grid: RawCell[][] = result.data.map((row) => row.map((field) => stringCell(field)))
  const preTruncated = !!opts.maxRows && grid.length >= opts.maxRows + 1

  return buildRawTable(grid, opts.sheetName ?? 'CSV', { maxRows: opts.maxRows, warnings, preTruncated })
}

/**
 * Lee un `File` CSV por STREAMING (modo chunk de PapaParse), invocando `onRow`
 * por cada fila sin cargar el archivo completo en memoria. Para la conversión de
 * archivos grandes (objetivo 2 GB).
 */
export function streamCsvFile(
  file: File,
  onRow: (fields: string[]) => void,
  opts: { delimiter?: string } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      delimiter: opts.delimiter ?? '',
      dynamicTyping: false,
      skipEmptyLines: 'greedy',
      chunk: (result) => {
        for (const row of result.data) onRow(row)
      },
      complete: () => resolve(),
      error: (err) => reject(err),
    })
  })
}

/**
 * Parsea un `File` CSV en el navegador leyendo SOLO lo necesario para la muestra
 * (PapaParse `preview`), sin cargar el archivo entero. Para la conversión
 * completa de archivos grandes se usará el modo `chunk` (Fase 5).
 */
export function parseCsvFile(file: File, opts: CsvParseOptions = {}): Promise<RawTable> {
  const preview = opts.maxRows ? opts.maxRows + 1 : 0
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      delimiter: opts.delimiter ?? '',
      dynamicTyping: false,
      skipEmptyLines: 'greedy',
      preview,
      complete: (result) => resolve(resultToRawTable(result, { ...opts, sheetName: opts.sheetName ?? file.name })),
      error: (err) => reject(err),
    })
  })
}
