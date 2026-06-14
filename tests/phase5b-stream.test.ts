import { describe, it, expect } from 'vitest'
import { parquetReadObjects } from 'hyparquet'
import type { ColumnDraft } from '../src/domain/schema-draft'
import type { TargetType } from '../src/domain/types'
import { DEFAULT_CONFIG } from '../src/domain/config'
import { StreamingSheetEncoder } from '../src/domain/stream-export'
import { createOpfsParquetSink, type SyncAccessHandleLike } from '../src/workers/opfs-parquet-writer'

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

function col(name: string, index: number, type: TargetType, onError: ColumnDraft['onError']): ColumnDraft {
  return { name, index, type, nullable: true, included: true, onError }
}

function toAsyncBuffer(ab: ArrayBuffer) {
  return { byteLength: ab.byteLength, slice: (s: number, e?: number) => ab.slice(s, e) }
}

describe('Fase 5b — exportación por streaming', () => {
  it('castea por chunks, vuelca a OPFS y hace round-trip (memoria acotada)', async () => {
    const columns = [
      col('id', 0, 'int32', 'coerceNull'),
      col('name', 1, 'string', 'coerceNull'),
      col('amt', 2, 'float64', 'coerceNull'),
    ]
    const rows = [
      ['1', 'a', '1.5'],
      ['2', 'b', '2.5'],
      ['x', 'c', 'bad'], // id y amt inválidos -> null
      ['4', 'd', '4.5'],
    ]

    const handle = makeFakeSyncHandle()
    const sink = createOpfsParquetSink(handle, 64) // chunk minúsculo => muchos flush
    const encoder = new StreamingSheetEncoder(columns, sink, DEFAULT_CONFIG, 'SNAPPY', 2) // 2 filas por group
    for (const r of rows) encoder.pushStringRow(r)
    encoder.finish()
    handle.close()

    expect(encoder.totalRows).toBe(4)

    const bytes = handle.bytes()
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const out = (await parquetReadObjects({ file: toAsyncBuffer(ab) })) as Record<string, unknown>[]

    expect(out).toHaveLength(4)
    expect(out.map((r) => r.id ?? null)).toEqual([1, 2, null, 4])
    expect(out.map((r) => r.name)).toEqual(['a', 'b', 'c', 'd'])
    expect(out[0].amt).toBeCloseTo(1.5, 5)
    expect(out[2].amt ?? null).toBeNull()
    expect(out[3].amt).toBeCloseTo(4.5, 5)
  })
})
