import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { parseCsvText } from '../src/workers/parsers/csv'
import { parseXlsxBuffer } from '../src/workers/parsers/xlsx'

describe('Fase 2 — parseo CSV', () => {
  it('detecta cabecera, preserva strings crudos y celdas vacías; comillas con coma', () => {
    const text = 'id,name,price,note\n1,Alice,12.50,\n2,Bob,9.99,"hello, world"'
    const table = parseCsvText(text)

    expect(table.header).toEqual(['id', 'name', 'price', 'note'])
    expect(table.headerRowIndex).toBe(0)
    expect(table.rowCount).toBe(2)

    const r0 = table.rows[0]
    expect(r0.map((c) => c.kind)).toEqual(['string', 'string', 'string', 'empty'])
    expect(r0[2].value).toBe('12.50') // número-como-texto: se preserva crudo
    expect(table.rows[1][3].value).toBe('hello, world') // coma dentro de comillas
  })

  it('autodetecta delimitador punto y coma', () => {
    const table = parseCsvText('a;b;c\nx;y;z')
    expect(table.columnCount).toBe(3)
    expect(table.header).toEqual(['a', 'b', 'c'])
    expect(table.rows[0].map((c) => c.value)).toEqual(['x', 'y', 'z'])
    expect(table.warnings.some((w) => w.includes('punto y coma'))).toBe(true)
  })

  it('respeta el tope de muestra (maxRows) y marca truncado', () => {
    const text = 'h1,h2\nr1a,r1b\nr2a,r2b\nr3a,r3b'
    const table = parseCsvText(text, { maxRows: 2 })
    expect(table.rowCount).toBe(2)
    expect(table.truncated).toBe(true)
  })

  it('sin fila de cabecera real → encabezados sintéticos', () => {
    const table = parseCsvText('1,2,3\n4,5,6')
    expect(table.headerRowIndex).toBe(-1)
    expect(table.header).toEqual(['Columna 1', 'Columna 2', 'Columna 3'])
    expect(table.rowCount).toBe(2)
    expect(table.rows[0][0].value).toBe('1')
  })
})

describe('Fase 2 — parseo XLSX', () => {
  function buildWorkbook(): ArrayBuffer {
    const wb = XLSX.utils.book_new()
    const ws1 = XLSX.utils.aoa_to_sheet(
      [
        ['Name', 'Age', 'Active', 'Joined', 'Code'],
        ['Alice', 30, true, new Date(Date.UTC(2026, 0, 15, 12)), '007'],
        ['Bob', 25, false, new Date(Date.UTC(2026, 1, 20, 12)), '012'],
      ],
      { cellDates: true },
    )
    XLSX.utils.book_append_sheet(wb, ws1, 'People')
    const ws2 = XLSX.utils.aoa_to_sheet([['x'], [1], [2]])
    XLSX.utils.book_append_sheet(wb, ws2, 'Nums')
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })
    const u8 = out instanceof Uint8Array ? out : new Uint8Array(out as ArrayLike<number>)
    return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
  }

  it('lee múltiples hojas con tipos fieles (fecha→Date, número, booleano, cero a la izquierda)', async () => {
    const tables = await parseXlsxBuffer(buildWorkbook())

    expect(tables.map((t) => t.sheetName)).toEqual(['People', 'Nums'])

    const people = tables[0]
    expect(people.header).toEqual(['Name', 'Age', 'Active', 'Joined', 'Code'])
    expect(people.headerRowIndex).toBe(0)
    expect(people.rowCount).toBe(2)

    const r0 = people.rows[0]
    expect(r0.map((c) => c.kind)).toEqual(['string', 'number', 'boolean', 'date', 'string'])
    expect(r0[0].value).toBe('Alice')
    expect(r0[1].value).toBe(30)
    expect(r0[2].value).toBe(true)
    expect(r0[3].value).toBeInstanceOf(Date)
    expect((r0[3].value as Date).getUTCFullYear()).toBe(2026)
    expect(r0[4].value).toBe('007') // cero a la izquierda preservado como texto
  })

  it('detecta cabecera en hoja de una columna con datos numéricos', async () => {
    const nums = (await parseXlsxBuffer(buildWorkbook()))[1]
    expect(nums.header).toEqual(['x'])
    expect(nums.headerRowIndex).toBe(0)
    expect(nums.rowCount).toBe(2)
    expect(nums.rows[0][0].kind).toBe('number')
    expect(nums.rows[0][0].value).toBe(1)
  })
})

describe('Fase 2 — parseo XLSB (Excel binario)', () => {
  function buildXlsb(): ArrayBuffer {
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet(
      [
        ['Name', 'Age', 'Active', 'Joined', 'Code'],
        ['Alice', 30, true, new Date(Date.UTC(2026, 0, 15, 12)), '007'],
        ['Bob', 25, false, new Date(Date.UTC(2026, 1, 20, 12)), '012'],
      ],
      { cellDates: true },
    )
    XLSX.utils.book_append_sheet(wb, ws, 'People')
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsb', cellDates: true })
    const u8 = out instanceof Uint8Array ? out : new Uint8Array(out as ArrayLike<number>)
    return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
  }

  it('lee un .xlsb con los mismos tipos fieles que un .xlsx (autodetección por bytes)', async () => {
    const tables = await parseXlsxBuffer(buildXlsb())
    expect(tables.map((t) => t.sheetName)).toEqual(['People'])

    const people = tables[0]
    expect(people.header).toEqual(['Name', 'Age', 'Active', 'Joined', 'Code'])
    expect(people.rowCount).toBe(2)

    const r0 = people.rows[0]
    expect(r0.map((c) => c.kind)).toEqual(['string', 'number', 'boolean', 'date', 'string'])
    expect(r0[0].value).toBe('Alice')
    expect(r0[1].value).toBe(30)
    expect(r0[2].value).toBe(true)
    expect(r0[3].value).toBeInstanceOf(Date)
    expect((r0[3].value as Date).getUTCFullYear()).toBe(2026)
    expect(r0[4].value).toBe('007') // cero a la izquierda preservado como texto
  })
})
