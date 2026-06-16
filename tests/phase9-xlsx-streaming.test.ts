import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { parquetReadObjects } from 'hyparquet'
import { parseXlsxBuffer } from '../src/workers/parsers/xlsx'
import { readXlsxSampleStreaming, openXlsxStreaming, xlsxMaxSheetBytes } from '../src/workers/parsers/xlsx-stream'
import {
  colFromRef,
  excelSerialToDate,
  parseRels,
  parseSharedStrings,
  parseStyles,
  parseWorkbook,
  resolveSheetPath,
  unescapeXml,
} from '../src/workers/parsers/xlsx-ooxml'
import { StreamingSheetEncoder } from '../src/domain/stream-export'
import { createOpfsParquetSink, type SyncAccessHandleLike } from '../src/workers/opfs-parquet-writer'
import { DEFAULT_CONFIG } from '../src/domain/config'
import type { ColumnDraft } from '../src/domain/schema-draft'
import type { TargetType } from '../src/domain/types'
import type { RawCell } from '../src/domain/raw-table'

// --- helpers (espejo de phase8) ----------------------------------------------

function makeFakeSyncHandle(): SyncAccessHandleLike & { bytes(): Uint8Array } {
  let buf = new Uint8Array(1024)
  let size = 0
  const ensureCap = (n: number) => {
    if (n > buf.length) {
      const nb = new Uint8Array(Math.max(buf.length * 2, n))
      nb.set(buf)
      buf = nb
    }
  }
  return {
    write(data: ArrayBufferView, opts?: { at?: number }) {
      const at = opts?.at ?? size
      const b = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      ensureCap(at + b.length)
      buf.set(b, at)
      size = Math.max(size, at + b.length)
      return b.length
    },
    flush() {},
    close() {},
    truncate(n: number) {
      size = n
    },
    getSize() {
      return size
    },
    bytes() {
      return buf.slice(0, size)
    },
  }
}

function toAsyncBuffer(ab: ArrayBuffer) {
  return { byteLength: ab.byteLength, slice: (s: number, e?: number) => ab.slice(s, e) }
}

function col(name: string, index: number, type: TargetType, onError: ColumnDraft['onError']): ColumnDraft {
  return { name, index, type, nullable: true, included: true, onError }
}

/** Construye un .xlsx en memoria y devuelve sus bytes. */
function writeXlsx(rows: unknown[][], sheetName = 'Hoja', opts: XLSX.WritingOptions = {}): Uint8Array {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true })
  XLSX.utils.book_append_sheet(wb, ws, sheetName)
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true, ...opts })
  return out instanceof Uint8Array ? out : new Uint8Array(out as ArrayLike<number>)
}

// --- funciones puras ----------------------------------------------------------

describe('Fase 9 — utilidades OOXML puras', () => {
  it('unescapeXml decodifica entidades nombradas y numéricas', () => {
    expect(unescapeXml('a &amp; b &lt;c&gt; &quot;q&quot; &#65;&#x42;')).toBe('a & b <c> "q" AB')
    expect(unescapeXml('sin entidades')).toBe('sin entidades')
  })

  it('colFromRef traduce la columna de una referencia', () => {
    expect(colFromRef('A1')).toBe(0)
    expect(colFromRef('Z9')).toBe(25)
    expect(colFromRef('AA1')).toBe(26)
    expect(colFromRef('AI1')).toBe(34)
  })

  it('excelSerialToDate respeta el bug bisiesto de 1900 y el sistema 1904', () => {
    expect(excelSerialToDate(1, false).toISOString().slice(0, 10)).toBe('1900-01-01')
    expect(excelSerialToDate(59, false).toISOString().slice(0, 10)).toBe('1900-02-28')
    expect(excelSerialToDate(61, false).toISOString().slice(0, 10)).toBe('1900-03-01')
    expect(excelSerialToDate(44197, false).toISOString().slice(0, 10)).toBe('2021-01-01')
    expect(excelSerialToDate(0, true).toISOString().slice(0, 10)).toBe('1904-01-01')
  })

  it('parseSharedStrings concatena runs y respeta vacíos', () => {
    const xml = '<sst><si><t>alpha</t></si><si><r><t>be</t></r><r><t>ta</t></r></si><si><t></t></si></sst>'
    expect(parseSharedStrings(xml)).toEqual(['alpha', 'beta', ''])
  })

  it('parseStyles marca como fecha los estilos builtin y los formatos custom', () => {
    const xml = `<styleSheet>
      <numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
      <cellXfs count="3">
        <xf numFmtId="0"/>
        <xf numFmtId="14"/>
        <xf numFmtId="164"/>
      </cellXfs></styleSheet>`
    const { dateXfs } = parseStyles(xml)
    expect(dateXfs.has(0)).toBe(false) // General
    expect(dateXfs.has(1)).toBe(true) // builtin 14
    expect(dateXfs.has(2)).toBe(true) // custom dd/mm/yyyy
  })

  it('parseWorkbook + parseRels + resolveSheetPath enlazan hoja → path', () => {
    const wbXml =
      '<workbook><workbookPr date1904="1"/><sheets><sheet name="Uno" sheetId="1" r:id="rId1"/></sheets></workbook>'
    const wb = parseWorkbook(wbXml)
    expect(wb.sheets).toEqual([{ name: 'Uno', rid: 'rId1' }])
    expect(wb.date1904).toBe(true)

    const rels =
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
    expect(resolveSheetPath(parseRels(rels).get('rId1')!)).toBe('xl/worksheets/sheet1.xml')
    expect(resolveSheetPath('/xl/worksheets/sheet5.xml')).toBe('xl/worksheets/sheet5.xml')
  })
})

// --- cross-validación contra SheetJS -----------------------------------------

describe('Fase 9 — lector por streaming vs SheetJS (mismos valores)', () => {
  const rows = [
    ['Name', 'Age', 'Active', 'Joined', 'Code'],
    ['Alice', 30, true, new Date(Date.UTC(2026, 0, 15, 12)), '007'],
    ['Bob', 25, false, new Date(Date.UTC(2026, 1, 20, 12)), '012'],
    ['Cira', 41, true, new Date(Date.UTC(2025, 11, 1, 12)), '130'],
  ]

  for (const sst of [true, false]) {
    it(`coincide en cabecera, tipos y valores (bookSST=${sst})`, async () => {
      const bytes = writeXlsx(rows, 'People', { bookSST: sst })
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      const sheetjs = (await parseXlsxBuffer(ab))[0]
      const stream = readXlsxSampleStreaming(bytes)[0]

      expect(stream.sheetName).toBe(sheetjs.sheetName)
      expect(stream.header).toEqual(sheetjs.header)
      expect(stream.columnCount).toBe(sheetjs.columnCount)
      expect(stream.rowCount).toBe(sheetjs.rowCount)

      for (let r = 0; r < sheetjs.rows.length; r++) {
        const a = stream.rows[r]
        const b = sheetjs.rows[r]
        expect(a.map((c) => c.kind)).toEqual(b.map((c) => c.kind))
        for (let c = 0; c < b.length; c++) {
          if (b[c].value instanceof Date) {
            expect((a[c].value as Date).getTime()).toBe((b[c].value as Date).getTime())
          } else {
            expect(a[c].value).toEqual(b[c].value)
          }
        }
      }
    })
  }

  it('preserva ceros a la izquierda y detecta fechas como Date', () => {
    const stream = readXlsxSampleStreaming(writeXlsx(rows, 'People', { bookSST: true }))[0]
    expect(stream.rows[0][4].value).toBe('007')
    expect(stream.rows[0][3].kind).toBe('date')
    expect((stream.rows[0][3].value as Date).getUTCFullYear()).toBe(2026)
  })
})

// --- casos borde --------------------------------------------------------------

describe('Fase 9 — casos borde y export por streaming', () => {
  it('rellena huecos internos de celdas dispersas (igual que SheetJS)', async () => {
    const rows = [
      ['name', 'score', 'note'],
      ['x', 10, 'z'], // fila de datos clara → se detecta la cabecera
      ['p', null, 'q'], // celda B3 ausente en el XML
    ]
    const bytes = writeXlsx(rows, 'Gaps')
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const sheetjs = (await parseXlsxBuffer(ab))[0]
    const stream = readXlsxSampleStreaming(bytes)[0]
    expect(stream.headerRowIndex).toBe(0)
    expect(stream.rows[1].map((c) => c.kind)).toEqual(sheetjs.rows[1].map((c) => c.kind))
    expect(stream.rows[1][1].kind).toBe('empty')
    expect(stream.rows[1][0].value).toBe('p')
    expect(stream.rows[1][2].value).toBe('q')
  })

  it('genera cabeceras sintéticas cuando la primera fila ya son datos', () => {
    const stream = readXlsxSampleStreaming(writeXlsx([[1, 2, 3], [4, 5, 6]], 'Nums'))[0]
    expect(stream.headerRowIndex).toBe(-1)
    expect(stream.header).toEqual(['Columna 1', 'Columna 2', 'Columna 3'])
    expect(stream.rowCount).toBe(2)
    expect(stream.rows[0][0].value).toBe(1)
  })

  it('xlsxMaxSheetBytes devuelve el tamaño descomprimido de la hoja', () => {
    const bytes = writeXlsx([['a'], [1], [2], [3]], 'S')
    const size = xlsxMaxSheetBytes(bytes)
    expect(size).toBeGreaterThan(0)
  })

  it('openXlsxStreaming salta la cabecera y exporta a Parquet con round-trip', async () => {
    const bytes = writeXlsx(
      [
        ['id', 'name', 'amount'],
        [1, 'Alice', 12.5],
        [2, 'Bob', 9.99],
        [3, 'Carol', 7],
      ],
      'Data',
    )
    const reader = openXlsxStreaming(bytes)
    expect(reader.sheetNames).toEqual(['Data'])

    const seen: RawCell[][] = []
    reader.streamSheet(0, (r) => seen.push(r))
    expect(seen).toHaveLength(3)
    expect(seen[0].map((c) => c.value)).toEqual([1, 'Alice', 12.5])

    const columns = [
      col('id', 0, 'int32', 'coerceNull'),
      col('name', 1, 'string', 'coerceNull'),
      col('amount', 2, 'float64', 'coerceNull'),
    ]
    const handle = makeFakeSyncHandle()
    const sink = createOpfsParquetSink(handle, 64)
    const encoder = new StreamingSheetEncoder(columns, sink, DEFAULT_CONFIG, 'SNAPPY', undefined, 2)
    openXlsxStreaming(bytes).streamSheet(0, (r) => encoder.pushRawRow(r))
    encoder.finish()
    handle.close()

    expect(encoder.totalRows).toBe(3)
    const out = handle.bytes()
    const ab = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
    const back = (await parquetReadObjects({ file: toAsyncBuffer(ab) })) as Record<string, unknown>[]
    expect(back).toHaveLength(3)
    expect(back[0].id).toBe(1)
    expect(back[1].name).toBe('Bob')
    expect(back[2].amount).toBeCloseTo(7, 5)
  })
})
