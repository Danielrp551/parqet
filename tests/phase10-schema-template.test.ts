import { describe, it, expect, beforeEach } from 'vitest'
import {
  applyTemplate,
  templateFromDraft,
  matchTemplate,
  draftsFromAnalysis,
  type SheetDraft,
  type ColumnDraft,
} from '../src/domain/schema-draft'
import type { ColumnProfile } from '../src/domain/inference'
import type { TargetType } from '../src/domain/types'
import type { AnalyzedWorkbook } from '../src/domain/analysis'
import type { RawTable } from '../src/domain/raw-table'
import { useApp } from '../src/state/store'

function draft(name: string, index: number, type: TargetType, extra: Partial<ColumnDraft> = {}): ColumnDraft {
  return { name, index, type, nullable: true, included: true, onError: 'coerceNull', ...extra }
}

function sheetDraft(columns: ColumnDraft[]): SheetDraft {
  return { included: true, columns }
}

function profile(name: string, index: number, suggestedType: TargetType, coverage: Partial<Record<TargetType, number>> = {}): ColumnProfile {
  return {
    name,
    index,
    suggestedType,
    nullable: false,
    confidence: 1,
    state: 'confident',
    nullCount: 0,
    nonNullCount: 10,
    coverage,
    sample: [],
  }
}

function workbook(profiles: ColumnProfile[]): AnalyzedWorkbook {
  return {
    fileName: 'f.xlsx',
    source: 'xlsx',
    warnings: [],
    sheets: [{ table: {} as RawTable, profiles }],
  }
}

describe('Fase 10 — plantilla de esquema (dominio)', () => {
  it('templateFromDraft captura tipo/nullable/onError, NO index ni included', () => {
    const tpl = templateFromDraft(sheetDraft([draft('a', 0, 'int64'), draft('b', 1, 'string')]), 'ref.xlsx')
    expect(tpl.sourceFileName).toBe('ref.xlsx')
    expect(tpl.columns).toEqual([
      { name: 'a', type: 'int64', nullable: true, onError: 'coerceNull' },
      { name: 'b', type: 'string', nullable: true, onError: 'coerceNull' },
    ])
    expect(tpl.columns[0]).not.toHaveProperty('index')
    expect(tpl.columns[0]).not.toHaveProperty('included')
  })

  it('applyTemplate casa por nombre, conserva index e included del destino aunque el orden difiera', () => {
    const tpl = templateFromDraft(
      sheetDraft([draft('amount', 0, 'float64'), draft('id', 1, 'int64', { onError: 'abort' })]),
    )
    // Destino con las MISMAS columnas pero en ORDEN distinto e inferidas distinto.
    const dest = [sheetDraft([draft('id', 0, 'int32', { included: false }), draft('amount', 1, 'int64')])]
    const out = applyTemplate(dest, tpl)

    const id = out[0].columns.find((c) => c.name === 'id')!
    const amount = out[0].columns.find((c) => c.name === 'amount')!
    // index e included = del DESTINO (no de la plantilla)
    expect(id.index).toBe(0)
    expect(amount.index).toBe(1)
    expect(id.included).toBe(false) // la plantilla NO reaplica included
    // type/onError de la plantilla aplicados por nombre
    expect(id.type).toBe('int64')
    expect(id.onError).toBe('abort')
    expect(amount.type).toBe('float64')
  })

  it('applyTemplate nunca rebaja la nulabilidad: nullable = plantilla || destino', () => {
    const tpl = templateFromDraft(sheetDraft([draft('x', 0, 'int64', { nullable: false })]))
    // El archivo nuevo SÍ tiene nulos en 'x' (inferido nullable:true).
    const out = applyTemplate([sheetDraft([draft('x', 0, 'int32', { nullable: true })])], tpl)
    expect(out[0].columns[0].nullable).toBe(true) // no se fuerza REQUIRED sobre datos con nulos
    // Y si ambos no-nulables, queda no-nulable.
    const out2 = applyTemplate([sheetDraft([draft('x', 0, 'int32', { nullable: false })])], tpl)
    expect(out2[0].columns[0].nullable).toBe(false)
  })

  it('applyTemplate fija decimal (con default) y lo limpia al salir de decimal', () => {
    const tpl = templateFromDraft(
      sheetDraft([
        draft('price', 0, 'decimal', { decimal: { precision: 12, scale: 4 } }),
        draft('qty', 1, 'decimal'), // decimal sin opciones → DEFAULT_DECIMAL
        draft('name', 2, 'string'),
      ]),
    )
    const dest = [sheetDraft([draft('price', 0, 'float64'), draft('qty', 1, 'float64'), draft('name', 2, 'string')])]
    const out = applyTemplate(dest, tpl)[0].columns
    expect(out[0]).toMatchObject({ type: 'decimal', decimal: { precision: 12, scale: 4 } })
    expect(out[1]).toMatchObject({ type: 'decimal', decimal: { precision: 18, scale: 2 } })
    expect(out[2].decimal).toBeUndefined()
  })

  it('applyTemplate deja intactas las columnas sin coincidencia y es inmutable', () => {
    const tpl = templateFromDraft(sheetDraft([draft('a', 0, 'int64')]))
    const dest = [sheetDraft([draft('a', 0, 'string'), draft('z', 1, 'float64')])]
    Object.freeze(dest)
    Object.freeze(dest[0])
    Object.freeze(dest[0].columns)
    dest[0].columns.forEach((c) => Object.freeze(c))

    const out = applyTemplate(dest, tpl)
    expect(out[0].columns[0].type).toBe('int64') // 'a' aplicada
    expect(out[0].columns[1].type).toBe('float64') // 'z' intacta
    expect(out).not.toBe(dest) // nueva referencia
    expect(dest[0].columns[0].type).toBe('string') // input no mutado
  })

  it('matchTemplate clasifica matched/missing/extra/sameOrder/lossy', () => {
    const tpl = templateFromDraft(
      sheetDraft([draft('a', 0, 'int64'), draft('b', 1, 'string'), draft('c', 2, 'date')]),
    )
    // archivo: tiene a y c (en orden), le falta b, y trae una extra 'd'
    const profiles = [
      profile('a', 0, 'int64', { int64: 0.8 }), // 80% compatible → lossy con int64 fijado
      profile('c', 1, 'date', { date: 1 }), // 100% → no lossy
      profile('d', 2, 'float64', { float64: 1 }),
    ]
    const m = matchTemplate(profiles, tpl)
    expect(m.matched.sort()).toEqual(['a', 'c'])
    expect(m.missing).toEqual(['b'])
    expect(m.extra).toEqual(['d'])
    expect(m.lossy).toEqual(['a'])
  })

  it('matchTemplate: string nunca es lossy; decimal usa cobertura de float64', () => {
    const tpl = templateFromDraft(sheetDraft([draft('s', 0, 'string'), draft('p', 1, 'decimal')]))
    const m = matchTemplate(
      [profile('s', 0, 'string', { int64: 0.1 }), profile('p', 1, 'float64', { float64: 0.5 })],
      tpl,
    )
    expect(m.lossy).toEqual(['p']) // s no es lossy; p sí (float64 < 1)
  })
})

describe('Fase 10 — integración con el store', () => {
  beforeEach(() => {
    useApp.setState({ schemaTemplate: null, analysis: null, drafts: [], activeSheet: 0, file: null, stage: 'idle', error: null })
  })

  it('setAnalysis SIN plantilla es inerte (idéntico a draftsFromAnalysis)', () => {
    const wb = workbook([profile('a', 0, 'int32'), profile('b', 1, 'string')])
    useApp.getState().setAnalysis(wb)
    expect(useApp.getState().drafts).toEqual(draftsFromAnalysis(wb))
  })

  it('pinSchema + nuevo archivo reaplica los tipos por nombre', () => {
    // Archivo 1: el usuario lo carga y fija 'amount' como int64.
    useApp.getState().setAnalysis(workbook([profile('amount', 0, 'float64'), profile('id', 1, 'int64')]))
    useApp.getState().setColumnType(0, 0, 'int64') // edita amount → int64
    useApp.getState().pinSchema()
    expect(useApp.getState().schemaTemplate?.columns.length).toBe(2)

    // Archivo 2: misma columna 'amount' pero la inferencia ahora la da float64.
    useApp.getState().setAnalysis(workbook([profile('amount', 0, 'float64'), profile('id', 1, 'int64')]))
    const amount = useApp.getState().drafts[0].columns.find((c) => c.name === 'amount')!
    expect(amount.type).toBe('int64') // tipo fijado, no el inferido
    expect(amount.index).toBe(0)
  })

  it('la plantilla sobrevive a reset() (fijar una vez, procesar varios)', () => {
    useApp.getState().setAnalysis(workbook([profile('a', 0, 'int64')]))
    useApp.getState().pinSchema()
    useApp.getState().reset()
    expect(useApp.getState().schemaTemplate).not.toBeNull()
    expect(useApp.getState().drafts).toEqual([])
    useApp.getState().clearSchema()
    expect(useApp.getState().schemaTemplate).toBeNull()
  })

  it('setSheetNullable marca/desmarca «acepta nulos» en todas las columnas', () => {
    useApp.getState().setAnalysis(workbook([profile('a', 0, 'int64'), profile('b', 1, 'string'), profile('c', 2, 'date')]))
    // por inferencia (profile.nullable=false) arrancan sin nulos
    expect(useApp.getState().drafts[0].columns.some((c) => c.nullable)).toBe(false)
    useApp.getState().setSheetNullable(0, true)
    expect(useApp.getState().drafts[0].columns.every((c) => c.nullable)).toBe(true)
    useApp.getState().setSheetNullable(0, false)
    expect(useApp.getState().drafts[0].columns.every((c) => !c.nullable)).toBe(true)
  })

  it('clearSchema revierte los drafts del archivo actual a su inferencia', () => {
    // Fija amount=string y carga un archivo donde amount infiere float64.
    useApp.getState().setAnalysis(workbook([profile('amount', 0, 'string')]))
    useApp.getState().pinSchema()
    const wb = workbook([profile('amount', 0, 'float64')])
    useApp.getState().setAnalysis(wb)
    expect(useApp.getState().drafts[0].columns[0].type).toBe('string') // impuesto por la plantilla
    useApp.getState().clearSchema()
    expect(useApp.getState().schemaTemplate).toBeNull()
    expect(useApp.getState().drafts).toEqual(draftsFromAnalysis(wb)) // revertido a inferencia (float64)
    expect(useApp.getState().drafts[0].columns[0].type).toBe('float64')
  })
})
