import { describe, it, expect } from 'vitest'
import { buildSheetPlans } from '../src/domain/export'
import type { SheetDraft, ColumnDraft, SchemaTemplate } from '../src/domain/schema-draft'
import type { AnalyzedWorkbook } from '../src/domain/analysis'
import type { RawTable } from '../src/domain/raw-table'

function draft(name: string, index: number): ColumnDraft {
  return { name, index, type: 'int64', nullable: true, included: true, onError: 'coerceNull' }
}

function tbl(sheetName: string): RawTable {
  return { sheetName, header: [], rows: [], columnCount: 0, rowCount: 0, headerRowIndex: 0, truncated: false, warnings: [] }
}

function wb(sheetNames: string[]): AnalyzedWorkbook {
  return {
    fileName: 'src.xlsx',
    source: 'xlsx',
    warnings: [],
    sheets: sheetNames.map((n) => ({ table: tbl(n), profiles: [] })),
  }
}

const tpl: SchemaTemplate = { columns: [{ name: 'a', type: 'int64', nullable: true, onError: 'coerceNull' }] }

describe('Fase 12 — buildSheetPlans (compartido single/lote)', () => {
  it('sin baseName nombra por hoja (flujo de un archivo)', () => {
    const drafts: SheetDraft[] = [{ included: true, columns: [draft('a', 0)] }]
    const plans = buildSheetPlans(wb(['Ventas']), drafts, null, new Set())
    expect(plans).toHaveLength(1)
    expect(plans[0].fileName).toBe('ventas.parquet')
    expect(plans[0].forceSpecs).toBeUndefined() // sin plantilla
  })

  it('con baseName y una hoja nombra por el archivo de ORIGEN', () => {
    const drafts: SheetDraft[] = [{ included: true, columns: [draft('a', 0)] }]
    const plans = buildSheetPlans(wb(['Sheet1']), drafts, tpl, new Set(), 'enero 2026.xlsx')
    expect(plans[0].fileName).toBe('enero_2026.parquet') // por origen, no por hoja
    expect(plans[0].forceSpecs).toHaveLength(1) // con plantilla → forceSpecs
  })

  it('con baseName (con extensión) y varias hojas conserva el nombre de hoja y deduplica', () => {
    const drafts: SheetDraft[] = [
      { included: true, columns: [draft('a', 0)] },
      { included: true, columns: [draft('a', 0)] },
    ]
    const used = new Set<string>()
    // baseName real trae extensión: NO debe colapsar a "report" (perdiendo la hoja).
    const p1 = buildSheetPlans(wb(['Uno', 'Dos']), drafts, null, used, 'report.xlsx')
    expect(p1.map((p) => p.fileName)).toEqual(['report__uno.parquet', 'report__dos.parquet'])
    // un segundo archivo con el mismo base no colisiona
    const p2 = buildSheetPlans(wb(['Uno', 'Dos']), drafts, null, used, 'report.xlsx')
    expect(p2.map((p) => p.fileName)).toEqual(['report__uno_2.parquet', 'report__dos_2.parquet'])
  })

  it('nombre con varios puntos: solo quita la última extensión', () => {
    const drafts: SheetDraft[] = [{ included: true, columns: [draft('a', 0)] }]
    expect(buildSheetPlans(wb(['H']), drafts, null, new Set(), '2020.TS.xlsx')[0].fileName).toBe('2020_ts.parquet')
    const multi: SheetDraft[] = [
      { included: true, columns: [draft('a', 0)] },
      { included: true, columns: [draft('a', 0)] },
    ]
    expect(buildSheetPlans(wb(['Uno', 'Dos']), multi, null, new Set(), '2020.TS.xlsx').map((p) => p.fileName)).toEqual([
      '2020_ts__uno.parquet',
      '2020_ts__dos.parquet',
    ])
  })

  it('omite hojas no incluidas o sin columnas incluidas', () => {
    const drafts: SheetDraft[] = [
      { included: false, columns: [draft('a', 0)] }, // hoja excluida
      { included: true, columns: [{ ...draft('b', 0), included: false }] }, // sin columnas
      { included: true, columns: [draft('c', 0)] }, // ok
    ]
    const plans = buildSheetPlans(wb(['X', 'Y', 'Z']), drafts, null, new Set())
    expect(plans.map((p) => p.sheetName)).toEqual(['Z'])
  })
})
