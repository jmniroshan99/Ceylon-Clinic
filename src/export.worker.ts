import Papa from 'papaparse'
import write from 'write-excel-file/browser'
// No API client or credentials enter this worker.
self.onmessage = async ({
  data: { rows, xlsx },
}: MessageEvent<{ rows: (string | number | boolean)[][]; xlsx: boolean }>) => {
  try {
    const blob = xlsx
      ? await write(rows.map((row) => row.map((value) => ({ value })))).toBlob()
      : new Blob(['\ufeff' + Papa.unparse(rows, { escapeFormulae: true })], {
          type: 'text/csv;charset=utf-8',
        })
    self.postMessage(blob)
  } catch {
    self.postMessage(null)
  }
}
