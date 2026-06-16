/**
 * Parseo de las partes OOXML (.xlsx) en JS puro, SIN dependencias de I/O.
 *
 * Es la base del lector por STREAMING (ver `xlsx-stream.ts`), pensado para hojas
 * cuyo XML interno supera el límite de string de V8 (~512 MB) y que SheetJS no
 * puede leer (intenta materializar toda la hoja como un único string y revienta).
 *
 * Aquí viven funciones puras y testeables:
 *  - parseo de `workbook.xml`, `_rels`, `sharedStrings.xml`, `styles.xml`,
 *  - conversión de serial de Excel a `Date`,
 *  - y `WorksheetParser`: un tokenizador SAX incremental que recibe el XML de la
 *    hoja por TROZOS (sin tenerlo entero en memoria) y emite filas de `RawCell`.
 */

import type { RawCell } from '../../domain/raw-table'
import { EMPTY_CELL } from '../../domain/raw-table'

// --- XML: utilidades mínimas --------------------------------------------------

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Decodifica entidades XML (`&amp;`, `&#10;`, `&#x1F;`, …). Barato si no hay `&`. */
export function unescapeXml(s: string): string {
  if (s.indexOf('&') < 0) return s
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code: string) => {
    if (code[0] === '#') {
      const cp = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m
    }
    return ENTITY[code] ?? m
  })
}

/** Lee el valor de un atributo `key="..."` dentro del texto de una etiqueta. */
function attr(tag: string, key: string): string | undefined {
  const needle = ' ' + key + '="'
  const i = tag.indexOf(needle)
  if (i < 0) return undefined
  const start = i + needle.length
  const end = tag.indexOf('"', start)
  return end < 0 ? undefined : tag.slice(start, end)
}

/** Convierte una referencia de celda ("AI12") al índice 0-based de su columna. */
export function colFromRef(ref: string): number {
  let n = 0
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i)
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64)
    else if (c >= 97 && c <= 122) n = n * 26 + (c - 96)
    else break
  }
  return n - 1
}

// --- workbook.xml + relaciones ------------------------------------------------

export interface SheetRef {
  name: string
  rid: string
}

/** Hojas (en orden) + sistema de fechas del libro. */
export function parseWorkbook(xml: string): { sheets: SheetRef[]; date1904: boolean } {
  const sheets: SheetRef[] = []
  let pos = 0
  for (;;) {
    const i = xml.indexOf('<sheet ', pos)
    if (i < 0) break
    const j = xml.indexOf('>', i)
    if (j < 0) break
    const tag = xml.slice(i, j)
    sheets.push({ name: unescapeXml(attr(tag, 'name') ?? ''), rid: attr(tag, 'r:id') ?? attr(tag, 'id') ?? '' })
    pos = j + 1
  }
  const date1904 = /date1904="(?:1|true)"/.test(xml)
  return { sheets, date1904 }
}

/** Mapa rId → Target (de `xl/_rels/workbook.xml.rels`). */
export function parseRels(xml: string): Map<string, string> {
  const map = new Map<string, string>()
  let pos = 0
  for (;;) {
    const i = xml.indexOf('<Relationship ', pos)
    if (i < 0) break
    const j = xml.indexOf('>', i)
    if (j < 0) break
    const tag = xml.slice(i, j)
    const id = attr(tag, 'Id')
    const target = attr(tag, 'Target')
    if (id && target) map.set(id, target)
    pos = j + 1
  }
  return map
}

/** Resuelve el `Target` de una relación al path real dentro del ZIP. */
export function resolveSheetPath(target: string): string {
  let t = target.replace(/\\/g, '/')
  if (t.startsWith('/')) return t.slice(1) // absoluto desde la raíz del paquete
  while (t.startsWith('../')) t = t.slice(3)
  if (t.startsWith('xl/')) return t
  return 'xl/' + t
}

// --- sharedStrings.xml --------------------------------------------------------

/** Tabla de strings compartidos: una entrada por `<si>` (concatena sus `<t>`). */
export function parseSharedStrings(xml: string): string[] {
  const out: string[] = []
  let pos = 0
  for (;;) {
    const a = xml.indexOf('<si', pos)
    if (a < 0) break
    const after = xml[a + 3]
    if (after !== '>' && after !== ' ' && after !== '/' && after !== '\t' && after !== '\n' && after !== '\r') {
      pos = a + 3
      continue
    }
    const end = xml.indexOf('</si>', a)
    if (end < 0) break
    out.push(concatTexts(xml.slice(a, end)))
    pos = end + 5
  }
  return out
}

/** Concatena el contenido de todos los `<t>...</t>` dentro de un fragmento. */
function concatTexts(inner: string): string {
  let s = ''
  let pos = 0
  for (;;) {
    const t = inner.indexOf('<t', pos)
    if (t < 0) break
    const gt = inner.indexOf('>', t)
    if (gt < 0) break
    if (inner[gt - 1] === '/') {
      pos = gt + 1 // <t/> vacío
      continue
    }
    const close = inner.indexOf('</t>', gt)
    if (close < 0) break
    s += unescapeXml(inner.slice(gt + 1, close))
    pos = close + 4
  }
  return s
}

// --- styles.xml: qué estilos son fechas ---------------------------------------

/** numFmtId incorporados que representan fecha/hora (no requieren `formatCode`). */
const BUILTIN_DATE_FMT = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56,
  57, 58,
])

/** Heurística: ¿el `formatCode` luce a fecha/hora? (tras quitar literales). */
function isDateFormatCode(code: string): boolean {
  const stripped = code
    .replace(/\[[^\]]*\]/g, '') // [Red], [$-409], [h]
    .replace(/"[^"]*"/g, '') // "texto" literal
    .replace(/\\./g, '') // carácter escapado
  return /[yYmMdDhHsS]/.test(stripped)
}

/**
 * Devuelve el conjunto de índices de `cellXfs` (= atributo `s` de la celda) cuyo
 * formato es de fecha/hora. Una celda numérica con ese estilo es un serial Excel.
 */
export function parseStyles(xml: string): { dateXfs: Set<number> } {
  // 1) formatos personalizados que son fecha
  const customDate = new Set<number>()
  let pos = 0
  for (;;) {
    const i = xml.indexOf('<numFmt ', pos)
    if (i < 0) break
    const j = xml.indexOf('>', i)
    if (j < 0) break
    const tag = xml.slice(i, j)
    const id = Number(attr(tag, 'numFmtId'))
    if (Number.isFinite(id) && isDateFormatCode(unescapeXml(attr(tag, 'formatCode') ?? ''))) customDate.add(id)
    pos = j + 1
  }

  // 2) cellXfs en orden: su posición es el índice que referencia la celda
  const dateXfs = new Set<number>()
  const cx = xml.indexOf('<cellXfs')
  const cxEnd = cx >= 0 ? xml.indexOf('</cellXfs>', cx) : -1
  if (cx >= 0 && cxEnd > cx) {
    const region = xml.slice(cx, cxEnd)
    let p = region.indexOf('>') + 1
    let idx = 0
    for (;;) {
      const i = region.indexOf('<xf', p)
      if (i < 0) break
      const j = region.indexOf('>', i)
      if (j < 0) break
      const numFmtId = Number(attr(region.slice(i, j), 'numFmtId') ?? '0')
      if (BUILTIN_DATE_FMT.has(numFmtId) || customDate.has(numFmtId)) dateXfs.add(idx)
      idx++
      p = j + 1
    }
  }
  return { dateXfs }
}

// --- serial de Excel → Date ---------------------------------------------------

const MS_PER_DAY = 86_400_000

/**
 * Convierte un serial de Excel a `Date` (UTC). En el sistema 1900, Excel cree
 * (por bug histórico) que 1900 fue bisiesto (serial 60 = "1900-02-29"): para
 * seriales ≥ 61 se descuenta ese día fantasma para alinear con la realidad.
 */
export function excelSerialToDate(serial: number, date1904: boolean): Date {
  if (date1904) return new Date(Date.UTC(1904, 0, 1) + serial * MS_PER_DAY)
  const adj = serial >= 61 ? serial - 1 : serial
  return new Date(Date.UTC(1899, 11, 31) + adj * MS_PER_DAY)
}

// --- WorksheetParser: SAX incremental de la hoja ------------------------------

type RowCallback = (cells: RawCell[], rowNum: number) => boolean | void

/**
 * Tokenizador SAX de una hoja. Se le entrega el XML por TROZOS con `feed()` y va
 * emitiendo filas (`RawCell[]`) por el callback, sin acumular toda la hoja. El
 * callback puede devolver `false` para detener la lectura (muestreo temprano).
 */
export class WorksheetParser {
  private buf = ''
  private inData = false
  private stoppedFlag = false

  // fila en curso
  private row: RawCell[] = []
  private rowNum = 0
  private nextCol = 0

  // celda en curso
  private cellCol = 0
  private cellType = ''
  private cellStyle = -1
  private cellText = ''
  private hasValue = false

  private readonly shared: string[]
  private readonly dateXfs: Set<number>
  private readonly date1904: boolean
  private readonly onRow: RowCallback

  constructor(shared: string[], dateXfs: Set<number>, date1904: boolean, onRow: RowCallback) {
    this.shared = shared
    this.dateXfs = dateXfs
    this.date1904 = date1904
    this.onRow = onRow
  }

  get stopped(): boolean {
    return this.stoppedFlag
  }

  /** Entrega un trozo de texto del XML de la hoja. */
  feed(text: string): void {
    if (this.stoppedFlag) return
    this.buf += text
    this.process()
  }

  /** Señala el fin del XML (procesa el remanente). */
  end(): void {
    if (this.stoppedFlag) return
    this.process()
  }

  private process(): void {
    const buf = this.buf
    let pos = 0
    while (!this.stoppedFlag) {
      const lt = buf.indexOf('<', pos)
      if (lt < 0) break
      const gt = buf.indexOf('>', lt + 1)
      if (gt < 0) {
        pos = lt // etiqueta incompleta: esperar más datos
        break
      }
      const first = buf[lt + 1]
      if (first === '!' || first === '?') {
        pos = gt + 1 // comentario / declaración / CDATA: ignorar
        continue
      }
      const next = this.handleTag(buf, lt, gt)
      if (next < 0) {
        pos = lt // necesita más datos para capturar el texto de un valor
        break
      }
      pos = next
    }
    this.buf = pos > 0 ? buf.slice(pos) : buf
  }

  /** Procesa una etiqueta; devuelve la nueva posición, o -1 si faltan datos. */
  private handleTag(buf: string, lt: number, gt: number): number {
    const tag = buf.slice(lt + 1, gt)
    const end = gt + 1
    const closing = tag[0] === '/'
    const name = closing ? tag.slice(1) : tagName(tag)

    if (!this.inData) {
      if (name === 'sheetData') this.inData = true
      return end
    }

    switch (name) {
      case 'c': {
        if (closing) {
          this.finishCell()
          return end
        }
        this.startCell(tag)
        if (tag.endsWith('/')) this.finishCellEmpty()
        return end
      }
      case 'v':
      case 't': {
        if (closing || tag.endsWith('/')) return end
        const k = buf.indexOf('<', end)
        if (k < 0) return -1 // texto incompleto: reintentar con más datos
        this.cellText += unescapeXml(buf.slice(end, k))
        this.hasValue = true
        return k
      }
      case 'f': {
        // Fórmula: su texto NO es el valor (el valor está en <v>); descartarlo.
        if (closing || tag.endsWith('/')) return end
        const k = buf.indexOf('<', end)
        return k < 0 ? -1 : k
      }
      case 'row': {
        if (closing) {
          this.emit()
          return end
        }
        this.startRow(tag)
        if (tag.endsWith('/')) this.emit() // <row/> vacía
        return end
      }
      case 'sheetData':
        if (closing) this.inData = false
        return end
      default:
        return end // is, r, rPr, etc.: contenedores sin valor propio
    }
  }

  private emit(): void {
    if (this.onRow(this.row, this.rowNum) === false) this.stoppedFlag = true
  }

  private startRow(tag: string): void {
    const r = attr(tag, 'r')
    this.rowNum = r ? Number(r) : this.rowNum + 1
    this.row = []
    this.nextCol = 0
  }

  private startCell(tag: string): void {
    const r = attr(tag, 'r')
    this.cellCol = r ? colFromRef(r) : this.nextCol
    this.cellType = attr(tag, 't') ?? ''
    const s = attr(tag, 's')
    this.cellStyle = s ? Number(s) : -1
    this.cellText = ''
    this.hasValue = false
  }

  private finishCellEmpty(): void {
    // celda autovacía (<c .../>): no aporta valor; solo avanza la columna.
    this.nextCol = this.cellCol + 1
  }

  private finishCell(): void {
    const cell = this.buildCell()
    if (cell) {
      while (this.row.length < this.cellCol) this.row.push(EMPTY_CELL)
      this.row[this.cellCol] = cell
    }
    this.nextCol = this.cellCol + 1
  }

  private buildCell(): RawCell | null {
    const t = this.cellType
    if (t === 'inlineStr' || t === 'str') {
      return this.cellText === '' ? null : { kind: 'string', value: this.cellText }
    }
    if (!this.hasValue || this.cellText === '') return null
    switch (t) {
      case 's': {
        const v = this.shared[Number(this.cellText)]
        return v === undefined || v === '' ? null : { kind: 'string', value: v }
      }
      case 'b':
        return { kind: 'boolean', value: this.cellText !== '0' }
      case 'e':
        return { kind: 'error', value: this.cellText }
      case 'd': {
        const d = new Date(this.cellText)
        return isNaN(d.getTime()) ? { kind: 'string', value: this.cellText } : { kind: 'date', value: d }
      }
      default: {
        const n = Number(this.cellText)
        if (!Number.isFinite(n)) return { kind: 'string', value: this.cellText }
        if (this.cellStyle >= 0 && this.dateXfs.has(this.cellStyle)) {
          return { kind: 'date', value: excelSerialToDate(n, this.date1904) }
        }
        return { kind: 'number', value: n }
      }
    }
  }

}

/** Nombre de la etiqueta (hasta el primer espacio o `/`). */
function tagName(tag: string): string {
  let i = 0
  const n = tag.length
  while (i < n) {
    const c = tag.charCodeAt(i)
    if (c === 32 || c === 9 || c === 10 || c === 13 || c === 47) break
    i++
  }
  return tag.slice(0, i)
}
