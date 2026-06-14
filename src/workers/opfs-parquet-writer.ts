import { ByteWriter } from 'hyparquet-writer'
import type { ParquetSink } from '../domain/parquet-encode'

/**
 * Subconjunto de `FileSystemSyncAccessHandle` que usamos. Lo declaramos de forma
 * estructural para no depender de la versión de lib.dom.d.ts. Solo se obtiene
 * dentro de un Web Worker: `await (await dir.getFileHandle(name, {create:true}))
 * .createSyncAccessHandle()`.
 */
export interface SyncAccessHandleLike {
  write(buffer: ArrayBufferView, options?: { at?: number }): number
  flush(): void
  close(): void
  truncate(size: number): void
  getSize(): number
}

/**
 * Crea un sink de escritura Parquet por STREAMING hacia un archivo OPFS.
 *
 * Misma técnica que el `fileWriter` de Node de hyparquet-writer: reutiliza un
 * `ByteWriter` y sobreescribe `ensure()` para volcar a disco cuando el buffer
 * supera `chunkSize`, reseteando `index = 0` (pero NO `offset`, que es absoluto
 * y del que dependen los offsets del footer). Memoria acotada a ~chunkSize, lo
 * que habilita exportar archivos de varios GB sin reventar la pestaña.
 *
 * IMPORTANTE: `createSyncAccessHandle()` y su `write()` son SÍNCRONOS y solo
 * existen dentro de un Web Worker; por eso toda la codificación pesada vive en
 * el worker. El llamador es responsable de `handle.close()` al terminar.
 */
export function createOpfsParquetSink(
  handle: SyncAccessHandleLike,
  chunkSize = 4 * 1024 * 1024,
): ParquetSink {
  // ByteWriter es una función-constructor; la usamos con `new`.
  const ByteWriterCtor = ByteWriter as unknown as { new (initialSize?: number): MutableByteWriter }
  const writer = new ByteWriterCtor(Math.min(chunkSize, 1024 * 1024))
  let filePos = 0

  function flush(): void {
    if (writer.index > 0) {
      const chunk = new Uint8Array(writer.buffer, 0, writer.index)
      let written = 0
      // El handle puede escribir menos que el total: reintentar hasta vaciar.
      while (written < chunk.length) {
        written += handle.write(chunk.subarray(written), { at: filePos + written })
      }
      filePos += writer.index
      writer.index = 0
    }
  }

  // Vuelca a disco cuando el buffer crece más allá de chunkSize, antes de seguir.
  writer.ensure = function (size: number): void {
    if (writer.index > chunkSize) flush()
    if (writer.index + size > writer.buffer.byteLength) {
      const newSize = Math.max(writer.buffer.byteLength * 2, writer.index + size)
      const newBuffer = new ArrayBuffer(newSize)
      new Uint8Array(newBuffer).set(new Uint8Array(writer.buffer))
      writer.buffer = newBuffer
      writer.view = new DataView(writer.buffer)
    }
  }

  writer.getBuffer = function (): never {
    throw new Error('getBuffer no está disponible en el sink OPFS (los datos viven en disco).')
  }
  writer.getBytes = function (): never {
    throw new Error('getBytes no está disponible en el sink OPFS (los datos viven en disco).')
  }
  writer.finish = function (): void {
    flush()
    handle.flush()
  }

  return writer as unknown as ParquetSink
}

/** Forma mutable del ByteWriter interno (solo lo que tocamos). */
interface MutableByteWriter extends ParquetSink {
  buffer: ArrayBuffer
  view: DataView
  index: number
  offset: number
  getBuffer(): ArrayBuffer
  getBytes(): Uint8Array
}
