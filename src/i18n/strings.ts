export type Locale = 'es' | 'en'

/**
 * Diccionario bilingüe ES/EN. Cada idioma debe tener exactamente las mismas
 * claves (lo garantiza el tipo `Record<StringKey, string>`).
 */
const es = {
  appName: 'Parquet Studio',
  tagline: 'Convierte Excel y CSV a Apache Parquet, 100% en tu navegador.',
  privacyBadge: 'Privado · en tu dispositivo',
  privacyTooltip: 'Sin subidas, sin servidor, sin red. Todo el procesamiento ocurre en tu navegador.',
  toggleTheme: 'Cambiar tema',
  toggleLang: 'English',
  dropTitle: 'Arrastra y suelta tu hoja de cálculo',
  dropSubtitle: 'o haz clic para elegir un archivo',
  dropFormats: '.xlsx · .xls · .csv · .tsv — hasta ~2 GB',
  dropPrivacy: 'Procesado 100% en tu navegador. Nada se sube.',
  comingSoon: 'El flujo de detección de tipos llega en la siguiente fase.',
  selectedFile: 'Archivo seleccionado',
  engineTitle: 'Verificación del motor',
  engineDesc: 'Genera un Parquet de prueba (todos los tipos) en un Web Worker y lo descarga, sin que nada salga del navegador.',
  engineRun: 'Generar Parquet de prueba',
  engineRunning: 'Generando…',
  engineDoneSaved: 'Listo: archivo guardado en tu disco.',
  engineDoneDownloaded: 'Listo: descarga iniciada.',
  engineCanceled: 'Guardado cancelado.',
  engineError: 'Error al generar el Parquet.',
  rows: 'filas',
  footer: 'Tus datos nunca salen de este dispositivo.',
} as const

export type StringKey = keyof typeof es

const en: Record<StringKey, string> = {
  appName: 'Parquet Studio',
  tagline: 'Convert Excel and CSV to Apache Parquet, 100% in your browser.',
  privacyBadge: 'Private · on your device',
  privacyTooltip: 'No uploads, no server, no network. All processing happens in your browser.',
  toggleTheme: 'Toggle theme',
  toggleLang: 'Español',
  dropTitle: 'Drag and drop your spreadsheet',
  dropSubtitle: 'or click to choose a file',
  dropFormats: '.xlsx · .xls · .csv · .tsv — up to ~2 GB',
  dropPrivacy: 'Processed 100% in your browser. Nothing is uploaded.',
  comingSoon: 'The type-detection flow arrives in the next phase.',
  selectedFile: 'Selected file',
  engineTitle: 'Engine check',
  engineDesc: 'Generates a sample Parquet (all types) inside a Web Worker and downloads it, without anything leaving the browser.',
  engineRun: 'Generate sample Parquet',
  engineRunning: 'Generating…',
  engineDoneSaved: 'Done: file saved to your disk.',
  engineDoneDownloaded: 'Done: download started.',
  engineCanceled: 'Save canceled.',
  engineError: 'Failed to generate the Parquet.',
  rows: 'rows',
  footer: 'Your data never leaves this device.',
}

export const dict: Record<Locale, Record<StringKey, string>> = { es, en }
