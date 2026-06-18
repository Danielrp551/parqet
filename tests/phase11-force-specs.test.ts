import { describe, it, expect } from 'vitest'
import { parquetMetadataAsync, parquetReadObjects } from 'hyparquet'
import { exportSheet } from '../src/domain/export'
import { forcedSpec, StreamingSheetEncoder } from '../src/domain/stream-export'
import { createOpfsParquetSink, type SyncAccessHandleLike } from '../src/workers/opfs-parquet-writer'
import { DEFAULT_CONFIG } from '../src/domain/config'
import type { ColumnDraft } from '../src/domain/schema-draft'
import type { RawCell, RawTable } from '../src/domain/raw-table'
import { EMPTY_CELL } from '../src/domain/raw-table'

function draft(name: string, index: number, type: ColumnDraft['type'], extra: Partial<ColumnDraft> = {}): ColumnDraft {
  return { name, index, type, nullable: false, included: true, onError: 'coerceNull', ...extra }
}

function numCell(v: number | null): RawCell {
  return v === null ? EMPTY_CELL : { kind: 'number', value: v }
}

function table(values: (number | null)[]): RawTable {
  return {
    sheetName: 'D',
    header: ['n'],
    rows: values.map((v) => [numCell(v)]),
    columnCount: 1,
    rowCount: values.length,
    headerRowIndex: 0,
    truncated: false,
    warnings: [],
  }
}

function fakeSink(): SyncAccessHandleLike & { bytes(): Uint8Array } {
  let buf = new Uint8Array(1024)
  let size = 0
  const cap = (n: number) => {
    if (n > buf.length) {
      const nb = new Uint8Array(Math.max(buf.length * 2, n))
      nb.set(buf)
      buf = nb
    }
  }
  return {
    write(d: ArrayBufferView, o?: { at?: number }) {
      const at = o?.at ?? size
      const b = new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
      cap(at + b.length)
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

async function repetitionOf(ab: ArrayBuffer, col: string): Promise<string | undefined> {
  const meta = await parquetMetadataAsync(toAsyncBuffer(ab))
  return meta.schema.find((s) => s.name === col)?.repetition_type
}

describe('Fase 11 — forceSpecs: esquema byte-idéntico', () => {
  it('forcedSpec deriva el tipo del draft pero SIEMPRE OPTIONAL', () => {
    expect(forcedSpec(draft('a', 0, 'int64'))).toMatchObject({ type: 'int64', nullable: true })
    expect(forcedSpec(draft('b', 0, 'int64', { onError: 'abort', nullable: false }))).toMatchObject({ nullable: true })
    expect(forcedSpec(draft('c', 0, 'int64', { onError: 'keepString' }))).toMatchObject({ type: 'string', nullable: true })
  })

  it('SIN forceSpecs, una columna sin nulos sale REQUIRED y con nulos OPTIONAL (la divergencia)', async () => {
    const cols = [draft('n', 0, 'int64')]
    const noNulls = exportSheet(table([1, 2, 3]), cols, DEFAULT_CONFIG, 'SNAPPY')
    const withNull = exportSheet(table([1, null, 3]), cols, DEFAULT_CONFIG, 'SNAPPY')
    expect(await repetitionOf(noNulls.bytes, 'n')).toBe('REQUIRED')
    expect(await repetitionOf(withNull.bytes, 'n')).toBe('OPTIONAL')
  })

  it('CON forceSpecs, el esquema es OPTIONAL e IDÉNTICO haya o no nulos', async () => {
    const cols = [draft('n', 0, 'int64')]
    const fs = [forcedSpec(cols[0])]
    const a = exportSheet(table([1, 2, 3]), cols, DEFAULT_CONFIG, 'SNAPPY', undefined, fs)
    const b = exportSheet(table([1, null, 3]), cols, DEFAULT_CONFIG, 'SNAPPY', undefined, fs)
    expect(await repetitionOf(a.bytes, 'n')).toBe('OPTIONAL')
    expect(await repetitionOf(b.bytes, 'n')).toBe('OPTIONAL')

    // valores correctos (el null se conserva como null)
    const rows = (await parquetReadObjects({ file: toAsyncBuffer(b.bytes) })) as Record<string, unknown>[]
    expect(rows.map((r) => (typeof r.n === 'bigint' ? Number(r.n) : r.n))).toEqual([1, null, 3])
  })

  it('memoria y streaming producen el MISMO esquema con los mismos forceSpecs', async () => {
    const cols = [draft('n', 0, 'int64')]
    const fs = [forcedSpec(cols[0])]

    const mem = exportSheet(table([1, 2, 3]), cols, DEFAULT_CONFIG, 'SNAPPY', undefined, fs)

    const sink = fakeSink()
    const enc = new StreamingSheetEncoder(cols, createOpfsParquetSink(sink, 64), DEFAULT_CONFIG, 'SNAPPY', undefined, 2, fs)
    for (const v of [1, 2, 3]) enc.pushRawRow([numCell(v)])
    enc.finish()
    sink.close()
    const streamBytes = sink.bytes()
    const streamAb = streamBytes.buffer.slice(streamBytes.byteOffset, streamBytes.byteOffset + streamBytes.byteLength)

    expect(await repetitionOf(mem.bytes, 'n')).toBe('OPTIONAL')
    expect(await repetitionOf(streamAb, 'n')).toBe('OPTIONAL')
  })
})
