export type SaveResult = 'saved' | 'downloaded' | 'canceled'

const PARQUET_MIME = 'application/vnd.apache.parquet'

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string
    types?: Array<{ description?: string; accept: Record<string, string[]> }>
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob | BufferSource) => Promise<void>
      close: () => Promise<void>
    }>
  }>
}

/**
 * Guarda bytes Parquet en disco. En Chromium usa `showSaveFilePicker` (permite
 * elegir ubicación y, a futuro, streaming de salida). En el resto cae a la
 * descarga clásica vía Blob URL + <a download>. Nunca hay red de por medio.
 */
export async function saveParquet(
  filename: string,
  data: ArrayBuffer | Uint8Array,
): Promise<SaveResult> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const blob = new Blob([bytes], { type: PARQUET_MIME })

  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker
  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: 'Apache Parquet', accept: { [PARQUET_MIME]: ['.parquet'] } }],
      })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return 'saved'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'canceled'
      // Cualquier otro fallo del picker: caemos al método clásico.
    }
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}
