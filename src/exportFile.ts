export function exportFile(rows: unknown[], name: string, xlsx: boolean, signal?: AbortSignal) {
  return new Promise<File>((resolve, reject) => {
    signal?.throwIfAborted()
    const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })
    function finish() {
      worker.terminate()
      signal?.removeEventListener('abort', fail)
    }
    function fail() {
      finish()
      reject(new Error('Export failed. Please retry.'))
    }
    signal?.addEventListener('abort', fail, { once: true })
    worker.onerror = fail
    worker.onmessageerror = fail
    worker.onmessage = ({ data }) => {
      if (!(data instanceof Blob)) {
        fail()
        return
      }
      finish()
      resolve(new File([data], name + (xlsx ? '.xlsx' : '.csv'), { type: data.type }))
    }
    try {
      worker.postMessage({ rows, xlsx })
    } catch {
      fail()
    }
  })
}
