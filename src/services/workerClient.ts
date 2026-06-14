import * as Comlink from 'comlink'
import type { ConversionApi } from '../workers/conversion.worker'

let worker: Worker | null = null
let proxy: Comlink.Remote<ConversionApi> | null = null

/**
 * Devuelve (creando si hace falta) el proxy Comlink del worker de conversión.
 * El worker se carga como módulo ES; `import type` arriba evita importar su
 * código en el hilo principal.
 */
export function getConversionWorker(): Comlink.Remote<ConversionApi> {
  if (!proxy) {
    worker = new Worker(new URL('../workers/conversion.worker.ts', import.meta.url), {
      type: 'module',
      name: 'parquet-conversion',
    })
    proxy = Comlink.wrap<ConversionApi>(worker)
  }
  return proxy
}

/** Termina el worker y libera el proxy (p. ej. tras un error fatal). */
export function terminateConversionWorker(): void {
  worker?.terminate()
  worker = null
  proxy = null
}
