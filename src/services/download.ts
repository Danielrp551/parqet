export type SaveResult = 'saved' | 'downloaded' | 'canceled'

const PARQUET_MIME = 'application/vnd.apache.parquet'
const ZIP_MIME = 'application/zip'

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
 * Guarda bytes en disco. En Chromium usa `showSaveFilePicker`; en el resto cae a
 * descarga clásica vía Blob URL + <a download>. Nunca hay red de por medio.
 */
export async function saveBytes(
  filename: string,
  data: ArrayBuffer | Uint8Array,
  mime: string,
  usePicker = true,
): Promise<SaveResult> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const blob = new Blob([bytes], { type: mime })
  const ext = filename.slice(filename.lastIndexOf('.')) || ''

  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker
  if (usePicker && typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: filename,
        types: ext ? [{ description: mime, accept: { [mime]: [ext] } }] : undefined,
      })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return 'saved'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'canceled'
      // cualquier otro fallo: caemos al método clásico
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

export function saveParquet(
  filename: string,
  data: ArrayBuffer | Uint8Array,
  usePicker = true,
): Promise<SaveResult> {
  return saveBytes(filename, data, PARQUET_MIME, usePicker)
}

export function saveZip(
  filename: string,
  data: ArrayBuffer | Uint8Array,
  usePicker = true,
): Promise<SaveResult> {
  return saveBytes(filename, data, ZIP_MIME, usePicker)
}
