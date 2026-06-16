import type * as XLSX from 'xlsx'
import type { RawCell, RawTable } from '../../domain/raw-table'
import { EMPTY_CELL } from '../../domain/raw-table'
import { buildRawTable } from '../../domain/build-raw-table'
import { detectHeader } from '../../domain/detect-header'

export interface XlsxParseOptions {
  /** Máximo de filas de datos por hoja para la muestra. */
  maxRows?: number
}

type DenseSheet = XLSX.WorkSheet & { '!data'?: XLSX.CellObject[][] }

/**
 * Parsea un workbook XLSX/XLS a una `RawTable` por hoja.
 *
 * SheetJS se carga PEREZOSAMENTE (dynamic import): así no pesa en el bundle del
 * worker para quienes solo abren CSV. Por eso la función es asíncrona.
 */
export async function parseXlsxBuffer(buf: ArrayBuffer, opts: XlsxParseOptions = {}): Promise<RawTable[]> {
  const XLSXmod = await import('xlsx')
  const wb = XLSXmod.read(new Uint8Array(buf), {
    type: 'array',
    cellDates: true, // fechas como Date, no como serial
    cellNF: true, // conserva el formato numérico en cell.z
    sheetStubs: true, // celdas vacías visibles como stubs (t:'z')
    dense: true, // mejor rendimiento y acceso por [r][c]
  })

  const wbWarnings: string[] = []
  if (wb.Workbook?.WBProps?.date1904) {
    wbWarnings.push('El libro usa el sistema de fechas 1904; convertido a UTC.')
  }

  const decodeRange = XLSXmod.utils.decode_range
  return wb.SheetNames.map((name) =>
    sheetToRawTable(wb.Sheets[name] as DenseSheet | undefined, name, opts, [...wbWarnings], decodeRange),
  )
}

function sheetToRawTable(
  ws: DenseSheet | undefined,
  sheetName: string,
  opts: XlsxParseOptions,
  warnings: string[],
  decodeRange: typeof XLSX.utils.decode_range,
): RawTable {
  // ws undefined: SheetJS NO pudo parsear la hoja (su XML interno supera el
  // límite de string de V8 ~512 MB). No es una hoja vacía: es ILEGIBLE.
  if (!ws) {
    return { ...buildRawTable([], sheetName, { maxRows: opts.maxRows, warnings }), unreadable: true }
  }
  if (!ws['!ref']) {
    return buildRawTable([], sheetName, { maxRows: opts.maxRows, warnings })
  }

  const range = decodeRange(ws['!ref'])
  const data = ws['!data'] ?? []

  if (ws['!merges']?.length) {
    warnings.push(
      `La hoja tiene ${ws['!merges'].length} celda(s) combinada(s); solo se conserva el valor superior-izquierdo.`,
    )
  }

  const lastRow = range.e.r
  const rowLimit = opts.maxRows ? Math.min(lastRow, range.s.r + opts.maxRows + 16) : lastRow
  const preTruncated = rowLimit < lastRow

  const grid: RawCell[][] = []
  for (let r = range.s.r; r <= rowLimit; r++) {
    const srcRow = data[r] ?? []
    const row: RawCell[] = []
    for (let c = range.s.c; c <= range.e.c; c++) {
      row.push(toRawCell(srcRow[c]))
    }
    grid.push(row)
  }

  return buildRawTable(grid, sheetName, { maxRows: opts.maxRows, warnings, preTruncated })
}

export interface XlsxStreamReader {
  sheetNames: string[]
  /**
   * Recorre las filas de DATOS (cabecera saltada) de una hoja como RawCell[],
   * SIN construir una grilla completa en memoria — apto para hojas enormes.
   */
  streamSheet(index: number, onRow: (cells: RawCell[]) => void): { columnCount: number; rowCount: number }
}

/**
 * Abre un workbook XLSX para EXPORTACIÓN por streaming. El workbook se mantiene
 * en memoria (SheetJS no es realmente streameable), pero:
 *  - si se pasan `sheets`, parsea SOLO esas hojas (clave: un libro de 282 MB con
 *    varias hojas no debe parsearse entero para exportar una sola), y
 *  - usa opciones mínimas (sin cellNF/sheetStubs, que solo sirven a la inferencia)
 *    para reducir memoria y tiempo de parseo.
 * Las filas se castean y vuelcan una a una, sin duplicar las celdas en una RawTable.
 */
export async function openXlsx(buf: ArrayBuffer, sheets?: string[]): Promise<XlsxStreamReader> {
  const XLSXmod = await import('xlsx')
  const wb = XLSXmod.read(new Uint8Array(buf), {
    type: 'array',
    dense: true,
    cellDates: true,
    ...(sheets && sheets.length ? { sheets } : {}),
  })
  const decodeRange = XLSXmod.utils.decode_range

  return {
    sheetNames: wb.SheetNames,
    streamSheet(index, onRow) {
      const name = wb.SheetNames[index]
      const ws = wb.Sheets[name] as DenseSheet | undefined
      if (!ws) {
        throw new Error(
          `No se pudo leer la hoja "${name}": es demasiado grande para el lector de Excel del navegador (su XML interno supera ~512 MB). Usa la versión CSV o .xlsb.`,
        )
      }
      if (!ws['!ref']) return { columnCount: 0, rowCount: 0 }
      const range = decodeRange(ws['!ref'])
      const data = ws['!data'] ?? []
      const colStart = range.s.c
      const colEnd = range.e.c

      const readRow = (r: number): RawCell[] => {
        const src = data[r] ?? []
        const row: RawCell[] = []
        for (let c = colStart; c <= colEnd; c++) row.push(toRawCell(src[c]))
        return row
      }

      // Detecta la cabecera con las primeras filas (mismo criterio que la muestra).
      const scan: RawCell[][] = []
      const scanEnd = Math.min(range.e.r, range.s.r + 15)
      for (let r = range.s.r; r <= scanEnd; r++) scan.push(readRow(r))
      const dataStart = range.s.r + detectHeader(scan).dataStartRow

      let count = 0
      for (let r = dataStart; r <= range.e.r; r++) {
        onRow(readRow(r))
        count++
      }
      return { columnCount: colEnd - colStart + 1, rowCount: count }
    },
  }
}

function toRawCell(cell: XLSX.CellObject | undefined): RawCell {
  if (!cell || cell.t === 'z' || cell.v === undefined || cell.v === null) {
    return EMPTY_CELL
  }
  const numFmt = typeof cell.z === 'string' ? cell.z : undefined
  switch (cell.t) {
    case 'b':
      return { kind: 'boolean', value: !!cell.v, text: cell.w, numFmt }
    case 'n':
      return { kind: 'number', value: Number(cell.v), text: cell.w, numFmt }
    case 'd': {
      const value = cell.v instanceof Date ? cell.v : new Date(cell.v as string | number)
      return { kind: 'date', value, text: cell.w, numFmt }
    }
    case 'e':
      return { kind: 'error', value: cell.w ?? String(cell.v) }
    case 's':
    default:
      return { kind: 'string', value: String(cell.v), text: cell.w !== String(cell.v) ? cell.w : undefined }
  }
}
