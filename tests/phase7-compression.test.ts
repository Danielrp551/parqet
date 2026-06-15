import { describe, it, expect, beforeAll } from 'vitest'
import { parquetReadObjects } from 'hyparquet'
import { compressors as readCompressors } from 'hyparquet-compressors'
import { init as zstdInit, compress as zstdCompress } from '@bokuweb/zstd-wasm'
import { buildCompressors } from '../src/domain/compressors'
import { encodeParquetBuffer } from '../src/domain/parquet-encode'
import type { ColumnSpec, TypedValue } from '../src/domain/types'

const specs: ColumnSpec[] = [
  { name: 'id', type: 'int64', nullable: false },
  { name: 'name', type: 'string', nullable: true },
  { name: 'amount', type: 'float64', nullable: true },
  { name: 'day', type: 'date', nullable: false },
]

function columns(): TypedValue[][] {
  const N = 300
  const id: TypedValue[] = []
  const name: TypedValue[] = []
  const amount: TypedValue[] = []
  const day: TypedValue[] = []
  for (let i = 0; i < N; i++) {
    id.push(BigInt(i))
    name.push(i % 5 === 0 ? null : `row-${i}-texto-repetido`)
    amount.push(i % 7 === 0 ? null : i * 1.5)
    day.push(new Date(Date.UTC(2026, 0, 1 + (i % 28))))
  }
  return [id, name, amount, day]
}

function toAsyncBuffer(ab: ArrayBuffer) {
  return { byteLength: ab.byteLength, slice: (s: number, e?: number) => ab.slice(s, e) }
}

beforeAll(async () => {
  await zstdInit()
})

describe('Fase 7 — compresión', () => {
  it('buildCompressors: GZIP siempre presente; ZSTD si se inyecta; guardrail lanza', () => {
    expect(typeof buildCompressors('GZIP').GZIP).toBe('function')
    const z = buildCompressors('ZSTD', { zstd: (b) => b, zstdLevel: 3 })
    expect(typeof z.ZSTD).toBe('function')
    // Pedir ZSTD sin inyectar el compresor → debe lanzar (anti-corrupción).
    expect(() => buildCompressors('ZSTD')).toThrow()
  })

  it('round-trip GZIP con todos los tipos', async () => {
    const buf = encodeParquetBuffer({
      specs,
      columns: columns(),
      codec: 'GZIP',
      compressors: buildCompressors('GZIP'),
    })
    const rows = (await parquetReadObjects({
      file: toAsyncBuffer(buf),
      compressors: readCompressors,
    })) as Record<string, unknown>[]
    expect(rows).toHaveLength(300)
    expect(rows[1].id).toBe(1n)
    expect(rows[1].name).toBe('row-1-texto-repetido')
    expect(rows[0].name ?? null).toBeNull()
    expect(rows[2].amount).toBeCloseTo(3, 5)
    expect(rows[1].day).toBeInstanceOf(Date)
  })

  it('round-trip ZSTD con @bokuweb/zstd-wasm', async () => {
    const compressors = buildCompressors('ZSTD', { zstd: (b, l) => zstdCompress(b, l), zstdLevel: 3 })
    const buf = encodeParquetBuffer({ specs, columns: columns(), codec: 'ZSTD', compressors })
    const rows = (await parquetReadObjects({
      file: toAsyncBuffer(buf),
      compressors: readCompressors,
    })) as Record<string, unknown>[]
    expect(rows).toHaveLength(300)
    expect(rows[10].id).toBe(10n)
    expect(rows[11].name).toBe('row-11-texto-repetido')
    expect(rows[0].name ?? null).toBeNull()
  })

  it('ZSTD produce un archivo más chico que sin comprimir', () => {
    const zc = buildCompressors('ZSTD', { zstd: (b, l) => zstdCompress(b, l), zstdLevel: 3 })
    const zstdBuf = encodeParquetBuffer({ specs, columns: columns(), codec: 'ZSTD', compressors: zc })
    const rawBuf = encodeParquetBuffer({ specs, columns: columns(), codec: 'UNCOMPRESSED' })
    expect(zstdBuf.byteLength).toBeLessThan(rawBuf.byteLength)
  })
})
