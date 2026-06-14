export interface Capabilities {
  /** Soporte de Web Workers (necesario para el procesamiento fuera del hilo UI). */
  workers: boolean
  /** Soporte de WebAssembly (para la vía opcional parquet-wasm). */
  wasm: boolean
  /** Origin Private File System con acceso síncrono (streaming de archivos grandes). */
  opfsSync: boolean
  /** File System Access API: descarga con streaming a disco (Chromium). */
  saveFilePicker: boolean
  /** Memoria aproximada del dispositivo en GB, si el navegador la expone. */
  deviceMemoryGB?: number
}

/** Detecta capacidades del navegador una sola vez. Seguro en SSR (todo false). */
export function detectCapabilities(): Capabilities {
  if (typeof window === 'undefined') {
    return { workers: false, wasm: false, opfsSync: false, saveFilePicker: false }
  }
  const nav = navigator as Navigator & { deviceMemory?: number; storage?: { getDirectory?: unknown } }
  return {
    workers: typeof Worker !== 'undefined',
    wasm: typeof WebAssembly !== 'undefined',
    opfsSync:
      typeof navigator !== 'undefined' &&
      !!nav.storage?.getDirectory &&
      typeof FileSystemFileHandle !== 'undefined' &&
      'createSyncAccessHandle' in FileSystemFileHandle.prototype,
    saveFilePicker: typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function',
    deviceMemoryGB: nav.deviceMemory,
  }
}
