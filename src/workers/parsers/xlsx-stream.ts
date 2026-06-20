/**
 * Lector de .xlsx por STREAMING para hojas gigantes.
 *
 * SheetJS lee el XML de cada hoja como un ÚNICO string; si ese XML supera el
 * límite de string de V8 (~512 MB) falla y la hoja sale ilegible (caso real:
 * un archivo de 104 MB cuyo `sheet1.xml` descomprime a ~869 MB). Aquí, en su
 * lugar, descomprimimos la hoja por TROZOS con `fflate` y la parseamos fila a
 * fila con `WorksheetParser` (ver `xlsx-ooxml.ts`): la memoria queda acotada y
 * desaparece el límite de string.
 *
 * Las partes pequeñas (workbook, relaciones, sharedStrings, styles) sí caben en
 * memoria y se leen enteras; solo la hoja se streamea.
 */

import { Unzip, UnzipInflate } from 'fflate'
import type { RawCell, RawTable } from '../../domain/raw-table'
import { buildRawTable } from '../../domain/build-raw-table'
import { detectHeader } from '../../domain/detect-header'
import {
  parseRels,
  parseSharedStrings,
  parseStyles,
  parseWorkbook,
  resolveSheetPath,
  WorksheetParser,
} from './xlsx-ooxml'
import type { XlsxStreamReader } from './xlsx'

/**
 * Umbral de bytes (DESCOMPRIMIDOS) de una hoja para usar el lector por streaming.
 *
 * No basta con el límite de string de V8 (~512 MiB): SheetJS en modo denso usa
 * ~7-8× el tamaño descomprimido de la hoja (una hoja de 200 MB → ~1.4 GB), lo que
 * REVIENTA la pestaña por memoria mucho antes de los 512 MB. Por eso el umbral es
 * bajo: a partir de ~40 MiB de XML de hoja usamos el lector por streaming (memoria
 * acotada). Por debajo, SheetJS (rápido, mejor inferencia de formato, probado).
 */
export const XLSX_STREAM_THRESHOLD = 40 * 1024 * 1024

/** Trozo de fuente COMPRIMIDA a empujar por vez (mantiene acotada la salida). */
const PUSH_SLICE = 1 << 20

const WORKBOOK = 'xl/workbook.xml'
const WORKBOOK_RELS = 'xl/_rels/workbook.xml.rels'
const SHARED = 'xl/sharedStrings.xml'
const STYLES = 'xl/styles.xml'

function isWorksheet(name: string): boolean {
  return name.startsWith('xl/worksheets/') && name.endsWith('.xml')
}

/**
 * Tamaño descomprimido de la mayor hoja, SIN inflar nada (solo lee la estructura
 * del ZIP). Sirve para decidir si conviene el lector por streaming.
 */
export function xlsxMaxSheetBytes(data: Uint8Array): number {
  let max = 0
  const uz = new Unzip()
  uz.register(UnzipInflate)
  uz.onfile = (f) => {
    if (isWorksheet(f.name) && f.originalSize > max) max = f.originalSize
  }
  uz.push(data, true)
  return max
}

interface XlsxParts {
  sheets: { name: string; path: string; size: number }[]
  shared: string[]
  dateXfs: Set<number>
  date1904: boolean
}

/**
 * Una pasada por el ZIP: infla SOLO las partes pequeñas (workbook, rels, shared
 * strings, styles) y anota el tamaño de cada hoja sin inflarla.
 */
function collectParts(data: Uint8Array): XlsxParts {
  const wanted = new Set([WORKBOOK, WORKBOOK_RELS, SHARED, STYLES])
  const chunks = new Map<string, Uint8Array[]>()
  const sizes = new Map<string, number>()

  const uz = new Unzip()
  uz.register(UnzipInflate)
  uz.onfile = (f) => {
    if (wanted.has(f.name)) {
      const acc: Uint8Array[] = []
      chunks.set(f.name, acc)
      f.ondata = (err, chunk) => {
        if (!err && chunk.length) acc.push(chunk)
      }
      f.start()
    } else if (isWorksheet(f.name)) {
      sizes.set(f.name, f.originalSize) // sin start(): no se infla
    }
  }
  uz.push(data, true)

  const text = (name: string): string => decodeParts(chunks.get(name))
  const wb = parseWorkbook(text(WORKBOOK))
  const rels = parseRels(text(WORKBOOK_RELS))
  const shared = chunks.has(SHARED) ? parseSharedStrings(text(SHARED)) : []
  const { dateXfs } = parseStyles(text(STYLES))

  const sheets = wb.sheets.map((s) => {
    const path = resolveSheetPath(rels.get(s.rid) ?? '')
    return { name: s.name, path, size: sizes.get(path) ?? 0 }
  })
  return { sheets, shared, dateXfs, date1904: wb.date1904 }
}

function decodeParts(parts: Uint8Array[] | undefined): string {
  if (!parts || parts.length === 0) return ''
  const td = new TextDecoder()
  if (parts.length === 1) return td.decode(parts[0])
  let len = 0
  for (const p of parts) len += p.length
  const all = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    all.set(p, o)
    o += p.length
  }
  return td.decode(all)
}

/** Descomprime una entrada por trozos y se los entrega al `WorksheetParser`. */
function streamWorksheet(data: Uint8Array, path: string, parser: WorksheetParser): void {
  const td = new TextDecoder()
  const uz = new Unzip()
  uz.register(UnzipInflate)
  uz.onfile = (f) => {
    if (f.name !== path) return
    f.ondata = (err, chunk, final) => {
      if (err) throw err
      if (chunk.length) parser.feed(td.decode(chunk, { stream: true }))
      if (final) {
        parser.feed(td.decode())
        parser.end()
      }
    }
    f.start()
  }
  for (let i = 0; i < data.length; i += PUSH_SLICE) {
    if (parser.stopped) break
    uz.push(data.subarray(i, Math.min(i + PUSH_SLICE, data.length)), i + PUSH_SLICE >= data.length)
  }
}

const HEADER_SCAN = 16

/**
 * Lee una MUESTRA (para preview/inferencia) por streaming: una `RawTable` por
 * hoja con, a lo sumo, `maxRows` filas de datos. Solo descomprime lo necesario.
 */
export function readXlsxSampleStreaming(data: Uint8Array, opts: { maxRows?: number } = {}): RawTable[] {
  const parts = collectParts(data)
  const maxRows = opts.maxRows ?? 0
  const limit = maxRows ? maxRows + HEADER_SCAN : Infinity

  return parts.sheets.map((sheet) => {
    if (!sheet.path) return buildRawTable([], sheet.name, { maxRows })
    const grid: RawCell[][] = []
    const parser = new WorksheetParser(parts.shared, parts.dateXfs, parts.date1904, (cells) => {
      grid.push(cells.slice())
      if (grid.length >= limit) return false // muestreo: parar temprano
    })
    streamWorksheet(data, sheet.path, parser)
    return buildRawTable(grid, sheet.name, { maxRows })
  })
}

/**
 * Abre el libro para EXPORTACIÓN por streaming. Mismo contrato que `openXlsx`
 * (SheetJS) pero sin el límite de string: `streamSheet` detecta la cabecera con
 * las primeras filas y emite solo las filas de DATOS, una a una.
 */
export function openXlsxStreaming(data: Uint8Array): XlsxStreamReader {
  const parts = collectParts(data)
  return {
    sheetNames: parts.sheets.map((s) => s.name),
    streamSheet(index, onRow) {
      const sheet = parts.sheets[index]
      if (!sheet || !sheet.path) return { columnCount: 0, rowCount: 0 }

      const buffered: RawCell[][] = []
      let emitting = false
      let count = 0
      let columnCount = 0

      const flushHeader = () => {
        const dataStart = detectHeader(buffered).dataStartRow
        for (let r = dataStart; r < buffered.length; r++) {
          columnCount = Math.max(columnCount, buffered[r].length)
          onRow(buffered[r])
          count++
        }
        buffered.length = 0
        emitting = true
      }

      const parser = new WorksheetParser(parts.shared, parts.dateXfs, parts.date1904, (cells) => {
        if (emitting) {
          columnCount = Math.max(columnCount, cells.length)
          onRow(cells)
          count++
          return
        }
        buffered.push(cells.slice())
        if (buffered.length >= HEADER_SCAN) flushHeader()
      })
      streamWorksheet(data, sheet.path, parser)

      // Hoja con menos de HEADER_SCAN filas: la cabecera no se resolvió aún.
      if (!emitting && buffered.length > 0) flushHeader()
      return { columnCount, rowCount: count }
    },
  }
}
