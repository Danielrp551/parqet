import { describe, it, expect } from 'vitest'
import { buildRawTable } from '../src/domain/build-raw-table'
import { stringCell } from '../src/domain/raw-table'

describe('Fase 13 — buildRawTable con grillas enormes (regresión stack overflow)', () => {
  it('no desborda la pila con cientos de miles de filas (sin spread en Math.max)', () => {
    // Antes: `Math.max(0, ...grid.map(r => r.length))` reventaba con
    // "Maximum call stack size exceeded" al convertir el archivo completo
    // (maxRows:0) de una hoja con cientos de miles de filas.
    const row = [stringCell('a'), stringCell('b'), stringCell('c')]
    const grid = Array.from({ length: 300_000 }, () => row)
    const table = buildRawTable(grid, 'big', { maxRows: 0 })
    expect(table.columnCount).toBe(3)
    expect(table.rowCount).toBe(300_000)
  })
})
