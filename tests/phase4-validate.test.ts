import { describe, it, expect } from 'vitest'
import type { RawCell, RawTable } from '../src/domain/raw-table'
import type { ColumnDraft, SheetDraft } from '../src/domain/schema-draft'
import type { TargetType } from '../src/domain/types'
import { DEFAULT_CONFIG } from '../src/domain/config'
import { castColumn, validateSheet } from '../src/domain/validate'

const S = (v: string): RawCell => (v === '' ? { kind: 'empty', value: null } : { kind: 'string', value: v })
const E: RawCell = { kind: 'empty', value: null }
const cfg = DEFAULT_CONFIG

function col(name: string, type: TargetType, nullable: boolean, onError: ColumnDraft['onError']): ColumnDraft {
  return { name, index: 0, type, nullable, included: true, onError }
}

describe('Fase 4 — casteo de columna por política', () => {
  it('coerceNull: celdas inválidas -> null, status warn', () => {
    const r = castColumn([S('1'), S('x'), E], col('a', 'int32', true, 'coerceNull'), 0, cfg)
    expect(r.values).toEqual([1, null, null])
    expect(r.errors).toHaveLength(1)
    expect(r.coercedToNull).toBe(1)
    expect(r.status).toBe('warn')
  })

  it('abort: celdas inválidas -> error bloqueante', () => {
    const r = castColumn([S('1'), S('x')], col('a', 'int32', true, 'abort'), 0, cfg)
    expect(r.status).toBe('error')
    expect(r.errors).toHaveLength(1)
  })

  it('keepString: degrada a texto sin perder valor', () => {
    const r = castColumn([S('1'), S('x'), E], col('a', 'int32', true, 'keepString'), 0, cfg)
    expect(r.effectiveType).toBe('string')
    expect(r.values).toEqual(['1', 'x', null])
    expect(r.status).toBe('ok')
    expect(r.errors).toHaveLength(0)
  })

  it('null en no-anulable: abort reporta error; coerceNull auto-habilita nullable', () => {
    const abort = castColumn([S('1'), E], col('a', 'int32', false, 'abort'), 0, cfg)
    expect(abort.status).toBe('error')
    expect(abort.errors[0].reason).toBe('null_in_non_nullable')

    const coerce = castColumn([S('1'), E], col('a', 'int32', false, 'coerceNull'), 0, cfg)
    expect(coerce.status).toBe('ok')
    expect(coerce.effectiveNullable).toBe(true)
    expect(coerce.values).toEqual([1, null])
  })
})

describe('Fase 4 — validación de hoja', () => {
  const table: RawTable = {
    sheetName: 't',
    header: ['a', 'b'],
    rows: [
      [S('1'), S('x')],
      [S('2'), S('y')],
    ],
    columnCount: 2,
    rowCount: 2,
    headerRowIndex: 0,
    truncated: false,
    warnings: [],
  }

  it('marca columnas bloqueantes y celdas con error; ready=false', () => {
    const draft: SheetDraft = {
      included: true,
      columns: [col('a', 'int32', true, 'coerceNull'), col('b', 'int32', true, 'abort')],
    }
    const v = validateSheet(table, draft, cfg)
    expect(v.blockingColumns).toBe(1)
    expect(v.ready).toBe(false)
    expect(v.cellMarks.get('0:1')).toBe('error')
    expect(v.cellMarks.get('1:1')).toBe('error')
    expect(v.columns[0].status).toBe('ok')
    expect(v.columns[1].status).toBe('error')
  })

  it('columnas excluidas no afectan la validación', () => {
    const draft: SheetDraft = {
      included: true,
      columns: [
        col('a', 'int32', true, 'coerceNull'),
        { ...col('b', 'int32', true, 'abort'), included: false },
      ],
    }
    const v = validateSheet(table, draft, cfg)
    expect(v.blockingColumns).toBe(0)
    expect(v.ready).toBe(true)
  })
})
