import { describe, it, expect } from 'vitest'
import type { RawCell } from '../src/domain/raw-table'
import { DEFAULT_CONFIG } from '../src/domain/config'
import { inferColumn } from '../src/domain/inference'
import { castCell, previewColumn } from '../src/domain/cast'
import type { ColumnSpec } from '../src/domain/types'

const S = (v: string): RawCell => (v === '' ? { kind: 'empty', value: null } : { kind: 'string', value: v })
const B = (v: boolean): RawCell => ({ kind: 'boolean', value: v })
const E: RawCell = { kind: 'empty', value: null }
const ERR: RawCell = { kind: 'error', value: '#DIV/0!' }

const cfg = DEFAULT_CONFIG
const infer = (cells: RawCell[], name: string) => inferColumn(cells, name, 0, cfg)

describe('Fase 3 — inferencia de tipos', () => {
  it('enteros pequeños -> int32 confident', () => {
    const p = infer([S('1'), S('2'), S('3')], 'qty')
    expect(p.suggestedType).toBe('int32')
    expect(p.state).toBe('confident')
  })

  it('entero > 2^31 -> int64', () => {
    const p = infer([S('1'), S('2'), S('5000000000')], 'count')
    expect(p.suggestedType).toBe('int64')
    expect(p.state).toBe('confident')
  })

  it('decimales sin pista de moneda -> float64', () => {
    const p = infer([S('1.5'), S('2.25'), S('3.75')], 'ratio')
    expect(p.suggestedType).toBe('float64')
  })

  it('decimales con cabecera de moneda -> decimal con scale derivado', () => {
    const p = infer([S('12.55'), S('9.99'), S('100.00')], 'price')
    expect(p.suggestedType).toBe('decimal')
    expect(p.decimal?.scale).toBe(2)
  })

  it('fechas ISO -> date; con hora -> timestamp', () => {
    expect(infer([S('2026-01-01'), S('2026-02-15')], 'day').suggestedType).toBe('date')
    expect(infer([S('2026-01-01 09:30'), S('2026-02-15 10:00')], 'ts').suggestedType).toBe('timestamp')
  })

  it('booleanos por palabra -> boolean', () => {
    expect(infer([S('true'), S('false'), S('yes')], 'flag').suggestedType).toBe('boolean')
    expect(infer([B(true), B(false)], 'flag2').suggestedType).toBe('boolean')
  })

  it('texto libre -> string confident', () => {
    const p = infer([S('hola'), S('mundo'), S('foo')], 'note')
    expect(p.suggestedType).toBe('string')
    expect(p.state).toBe('confident')
  })

  it('mezcla número/texto -> string mixed', () => {
    const p = infer([S('1'), S('2'), S('hola'), S('mundo')], 'x')
    expect(p.suggestedType).toBe('string')
    expect(p.state).toBe('mixed')
  })

  it('ceros a la izquierda se protegen como texto', () => {
    const p = infer([S('007'), S('012'), S('033')], 'lz')
    expect(p.suggestedType).toBe('string')
  })

  it('cabecera de código -> texto aunque sea numérico', () => {
    const p = infer([S('12345'), S('00501'), S('98765')], 'zip')
    expect(p.suggestedType).toBe('string')
  })

  it('columna mayormente nula -> undetected', () => {
    const cells = [...Array(9).fill(E), S('algo')]
    const p = infer(cells, 'sparse')
    expect(p.state).toBe('undetected')
  })

  it('columna 100% nula -> empty', () => {
    const p = infer([E, E, E], 'vacia')
    expect(p.state).toBe('empty')
    expect(p.nullable).toBe(true)
  })

  it('detecta nullable cuando hay nulos', () => {
    const p = infer([S('1'), E, S('3')], 'qty')
    expect(p.nullable).toBe(true)
    expect(p.suggestedType).toBe('int32')
  })
})

describe('Fase 3 — casteo', () => {
  const spec = (over: Partial<ColumnSpec>): ColumnSpec => ({ name: 'c', type: 'string', nullable: true, ...over })

  it('int64 desde string preserva valor grande (BigInt)', () => {
    const out = castCell(S('5000000000'), spec({ type: 'int64' }), cfg)
    expect(out).toEqual({ status: 'value', value: 5000000000n })
  })

  it('int32 fuera de rango -> error out_of_range', () => {
    const out = castCell(S('5000000000'), spec({ type: 'int32' }), cfg)
    expect(out.status).toBe('error')
    if (out.status === 'error') expect(out.reason).toBe('out_of_range')
  })

  it('boolean acepta yes/0 al castear; rechaza otros', () => {
    expect(castCell(S('yes'), spec({ type: 'boolean' }), cfg)).toEqual({ status: 'value', value: true })
    expect(castCell(S('0'), spec({ type: 'boolean' }), cfg)).toEqual({ status: 'value', value: false })
    expect(castCell(S('quizá'), spec({ type: 'boolean' }), cfg).status).toBe('error')
  })

  it('date/timestamp desde string', () => {
    const d = castCell(S('2026-04-11'), spec({ type: 'date' }), cfg)
    expect(d.status).toBe('value')
    if (d.status === 'value') expect((d.value as Date).getTime()).toBe(Date.UTC(2026, 3, 11))
    const t = castCell(S('2026-04-11 09:30'), spec({ type: 'timestamp' }), cfg)
    if (t.status === 'value') expect((t.value as Date).getTime()).toBe(Date.UTC(2026, 3, 11, 9, 30))
  })

  it('token de null -> null; vacío -> null', () => {
    expect(castCell(S('NA'), spec({ type: 'int32' }), cfg)).toEqual({ status: 'null' })
    expect(castCell(E, spec({ type: 'int32' }), cfg)).toEqual({ status: 'null' })
  })

  it('decimal con separador de miles', () => {
    const out = castCell(S('1,250.00'), spec({ type: 'decimal', decimal: { precision: 12, scale: 2 } }), cfg)
    expect(out).toEqual({ status: 'value', value: 1250 })
  })

  it('error de Excel: error salvo destino string', () => {
    expect(castCell(ERR, spec({ type: 'int32' }), cfg).status).toBe('error')
    expect(castCell(ERR, spec({ type: 'string' }), cfg)).toEqual({ status: 'value', value: '#DIV/0!' })
  })

  it('previewColumn cuenta convert/null/error', () => {
    const pv = previewColumn([S('1'), S('x'), E], spec({ type: 'int32' }), cfg)
    expect(pv).toEqual({ convert: 1, toNull: 1, error: 1, total: 3 })
  })
})
