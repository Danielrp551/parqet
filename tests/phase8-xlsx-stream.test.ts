import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { parquetReadObjects } from 'hyparquet'
import { openXlsx } from '../src/workers/parsers/xlsx'
import { StreamingSheetEncoder } from '../src/domain/stream-export'
import { createOpfsParquetSink, type SyncAccessHandleLike } from '../src/workers/opfs-parquet-writer'
import { DEFAULT_CONFIG } from '../src/domain/config'
import type { ColumnDraft } from '../src/domain/schema-draft'
import type { TargetType } from '../src/domain/types'
import type { RawCell } from '../src/domain/raw-table'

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

function buildWorkbook(): ArrayBuffer {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(
    [
      ['id', 'name', 'amount'],
      [1, 'Alice', 12.5],
      [2, 'Bob', 9.99],
      [3, 'Carol', 7],
    ],
    { cellDates: true },
  )
  XLSX.utils.book_append_sheet(wb, ws, 'Data')
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })
  const u8 = out instanceof Uint8Array ? out : new Uint8Array(out as ArrayLike<number>)
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
}

describe('Fase 8 — exportación XLSX por streaming', () => {
  it('streamSheet salta la cabecera y recorre las filas de datos', async () => {
    const reader = await openXlsx(buildWorkbook())
    expect(reader.sheetNames).toEqual(['Data'])
    const rows: RawCell[][] = []
    const info = reader.streamSheet(0, (r) => rows.push(r))
    expect(info.rowCount).toBe(3)
    expect(rows[0].map((c) => c.value)).toEqual([1, 'Alice', 12.5])
  })

  it('exporta una hoja XLSX por streaming (sink OPFS) con round-trip correcto', async () => {
    const reader = await openXlsx(buildWorkbook())
    const columns = [
      col('id', 0, 'int32', 'coerceNull'),
      col('name', 1, 'string', 'coerceNull'),
      col('amount', 2, 'float64', 'coerceNull'),
    ]
    const handle = makeFakeSyncHandle()
    const sink = createOpfsParquetSink(handle, 64)
    const encoder = new StreamingSheetEncoder(columns, sink, DEFAULT_CONFIG, 'SNAPPY', undefined, 2)
    reader.streamSheet(0, (r) => encoder.pushRawRow(r))
    encoder.finish()
    handle.close()

    expect(encoder.totalRows).toBe(3)
    const bytes = handle.bytes()
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const out = (await parquetReadObjects({ file: toAsyncBuffer(ab) })) as Record<string, unknown>[]
    expect(out).toHaveLength(3)
    expect(out[0].id).toBe(1)
    expect(out[1].name).toBe('Bob')
    expect(out[2].amount).toBeCloseTo(7, 5)
  })
})
