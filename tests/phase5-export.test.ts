import { describe, it, expect } from 'vitest'
import { parquetReadObjects } from 'hyparquet'
import type { RawCell, RawTable } from '../src/domain/raw-table'
import type { ColumnDraft } from '../src/domain/schema-draft'
import type { TargetType } from '../src/domain/types'
import { DEFAULT_CONFIG } from '../src/domain/config'
import { exportSheet, sheetFileName } from '../src/domain/export'

const S = (v: string): RawCell => (v === '' ? { kind: 'empty', value: null } : { kind: 'string', value: v })

function toAsyncBuffer(ab: ArrayBuffer) {
  return { byteLength: ab.byteLength, slice: (s: number, e?: number) => ab.slice(s, e) }
}

function col(
  name: string,
  index: number,
  type: TargetType,
  onError: ColumnDraft['onError'],
  included = true,
): ColumnDraft {
  return { name, index, type, nullable: true, included, onError }
}

const table: RawTable = {
  sheetName: 'datos',
  header: ['id', 'name', 'keep', 'excl'],
  rows: [
    [S('1'), S('a'), S('1'), S('z')],
    [S('2'), S('b'), S('x'), S('z')],
    [S('x'), S('c'), S('3'), S('z')],
  ],
  columnCount: 4,
  rowCount: 3,
  headerRowIndex: 0,
  truncated: false,
  warnings: [],
}

describe('Fase 5 — exportación', () => {
  it('exporta la hoja, aplica políticas y hace round-trip; excluye columnas no seleccionadas', async () => {
    const columns: ColumnDraft[] = [
      col('id', 0, 'int32', 'coerceNull'),
      col('name', 1, 'string', 'coerceNull'),
      col('keep', 2, 'int32', 'keepString'),
      col('excl', 3, 'string', 'coerceNull', false),
    ]
    const result = exportSheet(table, columns, DEFAULT_CONFIG, 'SNAPPY')
    expect(result.rowCount).toBe(3)
    expect(result.columnCount).toBe(3)

    const rows = (await parquetReadObjects({ file: toAsyncBuffer(result.bytes) })) as Record<string, unknown>[]
    expect(rows).toHaveLength(3)
    expect(Object.keys(rows[0]).sort()).toEqual(['id', 'keep', 'name']) // 'excl' excluida

    expect(rows[0].id).toBe(1)
    expect(rows[1].id).toBe(2)
    expect(rows[2].id ?? null).toBeNull() // 'x' -> coerceNull

    expect(rows[0].name).toBe('a')

    // keepString: degradada a texto, conserva 'x'
    expect(rows[0].keep).toBe('1')
    expect(rows[1].keep).toBe('x')
    expect(rows[2].keep).toBe('3')
  })

  it('lanza si la hoja no tiene columnas incluidas', () => {
    const columns: ColumnDraft[] = [col('id', 0, 'int32', 'coerceNull', false)]
    expect(() => exportSheet(table, columns, DEFAULT_CONFIG, 'SNAPPY')).toThrow()
  })

  it('sheetFileName sanea y de-duplica', () => {
    const used = new Set<string>()
    expect(sheetFileName('Mi Hoja!', used)).toBe('mi_hoja.parquet')
    expect(sheetFileName('Mi Hoja!', used)).toBe('mi_hoja_2.parquet')
    expect(sheetFileName('ventas.csv', used)).toBe('ventas.parquet')
  })
})
