import { describe, it, expect } from 'vitest'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, rmSync } from 'node:fs'
import { parquetWriteBuffer, parquetWriteFile } from 'hyparquet-writer'
import { parquetReadObjects, asyncBufferFromFile } from 'hyparquet'

import type { ColumnSpec, TypedValue } from '../src/domain/types'
import { encodeParquetBuffer, encodeParquetToSink } from '../src/domain/parquet-encode'
import { buildSchema, decimalByteLength } from '../src/domain/parquet-schema'
import { createOpfsParquetSink, type SyncAccessHandleLike } from '../src/workers/opfs-parquet-writer'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Envuelve un ArrayBuffer en memoria como AsyncBuffer para hyparquet. */
function toAsyncBuffer(ab: ArrayBuffer) {
  return { byteLength: ab.byteLength, slice: (s: number, e?: number) => ab.slice(s, e) }
}

/** Handle OPFS falso, respaldado por un Uint8Array que crece. Síncrono, como el real. */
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
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      ensureCap(at + bytes.length)
      buf.set(bytes, at)
      size = Math.max(size, at + bytes.length)
      return bytes.length
    },
    flush() {},
    close() {},
    truncate(n: number) { size = n },
    getSize() { return size },
    bytes() { return buf.slice(0, size) },
  }
}

/** Normaliza un valor leído a algo comparable de forma estable. */
function comparable(v: unknown): unknown {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return `D:${v.getTime()}`
  if (typeof v === 'bigint') return `B:${v.toString()}`
  return v
}

// ---------------------------------------------------------------------------
// Datos sintéticos que cubren TODOS los TargetType + casos límite.
// ---------------------------------------------------------------------------

const N = 2500 // fuerza varios row groups con rowGroupSize=1000

const specs: ColumnSpec[] = [
  { name: 'flag', type: 'boolean', nullable: true },
  { name: 'small_int', type: 'int32', nullable: false },
  { name: 'big_id', type: 'int64', nullable: false }, // > 2^31: exige INT64/BigInt
  { name: 'amount', type: 'float64', nullable: true },
  { name: 'price', type: 'decimal', nullable: true, decimal: { precision: 12, scale: 2 } },
  { name: 'label', type: 'string', nullable: true },
  { name: 'day', type: 'date', nullable: false },
  { name: 'created_at', type: 'timestamp', nullable: false, timestampUnit: 'millis' },
  { name: 'maybe', type: 'string', nullable: true }, // columna 100% nula
]

const DAY_MS = 86_400_000
const baseDay = Date.UTC(2026, 0, 1) // 2026-01-01T00:00:00Z
const baseTs = Date.UTC(2026, 0, 1, 12, 30, 0)

function buildColumns(): TypedValue[][] {
  const flag: TypedValue[] = []
  const smallInt: TypedValue[] = []
  const bigId: TypedValue[] = []
  const amount: TypedValue[] = []
  const price: TypedValue[] = []
  const label: TypedValue[] = []
  const day: TypedValue[] = []
  const createdAt: TypedValue[] = []
  const maybe: TypedValue[] = []

  for (let i = 0; i < N; i++) {
    flag.push(i % 7 === 0 ? null : i % 2 === 0)
    smallInt.push(i - 1250) // incluye negativos
    bigId.push(5_000_000_000n + BigInt(i)) // siempre > 2^31
    amount.push(i % 11 === 0 ? null : i * 1.5 - 100.25)
    price.push(i % 13 === 0 ? null : Math.round(i * 3.07 * 100) / 100)
    label.push(i % 5 === 0 ? null : `fila-${i}-áé€`) // unicode + nulls
    day.push(new Date(baseDay + i * DAY_MS))
    createdAt.push(new Date(baseTs + i * 1000))
    maybe.push(null)
  }
  return [flag, smallInt, bigId, amount, price, label, day, createdAt, maybe]
}

/** Valor esperado (ya casteado) para columna `col` en fila `i`. */
function expected(col: string, i: number): TypedValue {
  switch (col) {
    case 'flag': return i % 7 === 0 ? null : i % 2 === 0
    case 'small_int': return i - 1250
    case 'big_id': return 5_000_000_000n + BigInt(i)
    case 'amount': return i % 11 === 0 ? null : i * 1.5 - 100.25
    case 'price': return i % 13 === 0 ? null : Math.round(i * 3.07 * 100) / 100
    case 'label': return i % 5 === 0 ? null : `fila-${i}-áé€`
    case 'day': return new Date(baseDay + i * DAY_MS)
    case 'created_at': return new Date(baseTs + i * 1000)
    case 'maybe': return null
    default: throw new Error(`col desconocida: ${col}`)
  }
}

const SAMPLE_ROWS = [0, 1, 7, 13, 35, 1000, 1249, 2499]

/** Verifica que las filas leídas coinciden con lo esperado en filas muestreadas. */
function assertRoundTrip(rows: Record<string, unknown>[]) {
  expect(rows).toHaveLength(N)
  for (const i of SAMPLE_ROWS) {
    const row = rows[i]
    for (const spec of specs) {
      const exp = expected(spec.name, i)
      const act = row[spec.name]
      if (exp === null) {
        expect(act ?? null, `${spec.name}[${i}] debería ser null`).toBeNull()
        continue
      }
      if (spec.type === 'float64' || spec.type === 'decimal') {
        expect(typeof act === 'number', `${spec.name}[${i}] num`).toBe(true)
        expect(act as number, `${spec.name}[${i}]`).toBeCloseTo(exp as number, 2)
      } else if (spec.type === 'date' || spec.type === 'timestamp') {
        expect(act instanceof Date, `${spec.name}[${i}] debe ser Date`).toBe(true)
        expect((act as Date).getTime(), `${spec.name}[${i}]`).toBe((exp as Date).getTime())
      } else {
        expect(comparable(act), `${spec.name}[${i}]`).toStrictEqual(comparable(exp))
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Fase 0 — camino de escritura de Parquet (de-risking)', () => {
  it('escribe en memoria y hace round-trip correcto para todos los tipos', async () => {
    const columns = buildColumns()
    const buf = encodeParquetBuffer({ specs, columns, rowGroupSize: 1000 })
    expect(buf.byteLength).toBeGreaterThan(0)
    const rows = await parquetReadObjects({ file: toAsyncBuffer(buf) })
    assertRoundTrip(rows as Record<string, unknown>[])
  })

  it('preserva exactamente INT64 > 2^31 (sin overflow) via BigInt', async () => {
    const columns = buildColumns()
    const buf = encodeParquetBuffer({ specs, columns, rowGroupSize: 1000 })
    const rows = (await parquetReadObjects({ file: toAsyncBuffer(buf) })) as Record<string, unknown>[]
    expect(rows[0].big_id).toBe(5_000_000_000n)
    expect(rows[2499].big_id).toBe(5_000_000_000n + 2499n)
  })

  it('la columna 100% nula no lanza y se lee como null', async () => {
    const buf = encodeParquetBuffer({
      specs: [{ name: 'maybe', type: 'string', nullable: true }],
      columns: [Array.from({ length: 100 }, () => null)],
    })
    const rows = (await parquetReadObjects({ file: toAsyncBuffer(buf) })) as Record<string, unknown>[]
    expect(rows).toHaveLength(100)
    expect(rows[0].maybe ?? null).toBeNull()
    expect(rows[99].maybe ?? null).toBeNull()
  })

  it('STREAMING: el sink OPFS (con flush forzado) produce bytes idénticos al buffer en memoria', async () => {
    const columns = buildColumns()
    const bufMem = encodeParquetBuffer({ specs, columns, rowGroupSize: 1000 })

    // chunkSize minúsculo => muchos flush => prueba reset de index + offsets de footer
    const handle = makeFakeSyncHandle()
    const sink = createOpfsParquetSink(handle, 64)
    await encodeParquetToSink(sink, { specs, columns, rowGroupSize: 1000 })
    handle.close()
    const bufStream = handle.bytes()

    expect(bufStream.length).toBe(bufMem.byteLength)
    expect(Buffer.compare(Buffer.from(bufStream), Buffer.from(new Uint8Array(bufMem)))).toBe(0)

    // y además hace round-trip correcto
    const ab = bufStream.buffer.slice(bufStream.byteOffset, bufStream.byteOffset + bufStream.byteLength)
    const rows = await parquetReadObjects({ file: toAsyncBuffer(ab) })
    assertRoundTrip(rows as Record<string, unknown>[])
  })

  it('STREAMING a disco (fileWriter de la librería) = bytes idénticos + round-trip', async () => {
    const columns = buildColumns()
    const bufMem = encodeParquetBuffer({ specs, columns, rowGroupSize: 1000 })

    const file = join(tmpdir(), `phase0-${N}.parquet`)
    try {
      parquetWriteFile({
        filename: file,
        columnData: specs.map((s, i) => ({ name: s.name, data: columns[i] })),
        schema: buildSchema(specs),
        codec: 'SNAPPY',
        rowGroupSize: 1000,
      })
      const fileBytes = readFileSync(file)
      expect(fileBytes.length).toBe(bufMem.byteLength)
      expect(Buffer.compare(fileBytes, Buffer.from(new Uint8Array(bufMem)))).toBe(0)

      const rows = await parquetReadObjects({ file: await asyncBufferFromFile(file) })
      assertRoundTrip(rows as Record<string, unknown>[])
    } finally {
      rmSync(file, { force: true })
    }
  })

  it('GUARD del motor: INT32 fuera de rango LANZA e INT64 exige BigInt (justifica la regla int64)', async () => {
    // (a) Un valor > 2^31 en columna INT32: el motor LANZA (no corrompe en silencio).
    const int32Schema = [
      { name: 'root', num_children: 1 },
      { name: 'big', type: 'INT32', repetition_type: 'REQUIRED' },
    ]
    expect(() =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      parquetWriteBuffer({ columnData: [{ name: 'big', data: [5_000_000_000] }], schema: int32Schema as any }),
    ).toThrow(/int32/i)

    // (b) Una columna INT64 exige BigInt: pasar un number LANZA. Por eso casteamos a BigInt.
    const int64Schema = [
      { name: 'root', num_children: 1 },
      { name: 'big', type: 'INT64', repetition_type: 'REQUIRED' },
    ]
    expect(() =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      parquetWriteBuffer({ columnData: [{ name: 'big', data: [5_000_000_000] }], schema: int64Schema as any }),
    ).toThrow(/bigint/i)

    // (c) Con nuestro ColumnSpec int64 + BigInt el mismo valor se escribe y round-trips OK.
    const buf = encodeParquetBuffer({
      specs: [{ name: 'big', type: 'int64', nullable: false }],
      columns: [[5_000_000_000n]],
    })
    const rows = (await parquetReadObjects({ file: toAsyncBuffer(buf) })) as Record<string, unknown>[]
    expect(rows[0].big).toBe(5_000_000_000n)
  })

  it('decimalByteLength crece con la precisión', () => {
    expect(decimalByteLength(2)).toBe(1)
    expect(decimalByteLength(4)).toBe(2)
    expect(decimalByteLength(12)).toBeGreaterThanOrEqual(6)
    expect(decimalByteLength(18)).toBeGreaterThan(decimalByteLength(12))
  })
})
