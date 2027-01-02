import { getFontEmbedCSS, toCanvas } from 'html-to-image'
import { PDFDocument, PageSizes } from 'pdf-lib'

// Render only the receipt. Keep the checkout UI and recipient fields outside the PDF.
export async function receiptPdf(receipt: HTMLElement, number: number, signal: AbortSignal) {
  return tablePdf(receipt, 'receipt-' + number + '.pdf', signal)
}

// The off-screen copy keeps exported rows together and repeats the document header.
export async function tablePdf(source: HTMLElement, filename: string, signal: AbortSignal) {
  const pdf = await PDFDocument.create()
  const [width, height] = PageSizes.A4
  const margin = 42
  const contentWidth = width - 2 * margin
  const maxHeight = Math.floor(((height - 2 * margin) * 680) / contentWidth)
  const host = document.createElement('div')
  host.inert = true
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:680px;pointer-events:none'
  const sheet = source.cloneNode(true) as HTMLElement
  sheet.removeAttribute('id')
  sheet.dataset.paper = 'A4'
  host.append(sheet)
  signal.throwIfAborted()
  document.body.append(host)
  signal.addEventListener('abort', () => host.remove(), { once: true })
  try {
    await Promise.all(Array.from(sheet.querySelectorAll('img'), (img) => img.decode()))
    await document.fonts.ready
    signal.throwIfAborted()
    const fontEmbedCSS = await getFontEmbedCSS(sheet)
    const rows = sheet.querySelector('tbody')!
    const items = Array.from(rows.rows)
    const footer = Array.from(sheet.querySelectorAll('.receipt-settlement,.receipt-end'))
    rows.replaceChildren()
    footer.forEach((el) => el.remove())
    async function renderPage() {
      signal.throwIfAborted()
      const canvas = await toCanvas(sheet, { fontEmbedCSS, pixelRatio: 2, backgroundColor: 'white' })
      const image = await pdf.embedJpg(canvas.toDataURL('image/jpeg', 0.94))
      const scale = Math.min(contentWidth / image.width, (height - 2 * margin) / image.height)
      const page = pdf.addPage(PageSizes.A4)
      page.drawImage(image, {
        x: margin,
        y: height - margin - image.height * scale,
        width: image.width * scale,
        height: image.height * scale,
      })
    }
    // Repeat the header and keep complete item rows together, including handover notes.
    let count = 0
    for (const item of items) {
      if (++count % 16 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
      rows.append(item)
      if (sheet.offsetHeight > maxHeight && rows.rows.length > 1) {
        item.remove()
        await renderPage()
        rows.replaceChildren(item)
      }
    }
    sheet.append(...footer)
    if (sheet.offsetHeight > maxHeight && rows.rows.length > 1) {
      const last = rows.lastElementChild!
      last.remove()
      footer.forEach((el) => el.remove())
      await renderPage()
      rows.replaceChildren(last)
      sheet.append(...footer)
    }
    await renderPage()
    if (source.id === 'mon-paper') {
      pdf
        .getPages()
        .forEach((p, i) =>
          p.drawText(
            'Ceylon Clinic   /   Confidential                              ' +
              (i + 1) +
              ' / ' +
              pdf.getPageCount(),
            { x: margin, y: 20, size: 9 },
          ),
        )
    }
    return new File([new Uint8Array(await pdf.save())], filename, {
      type: 'application/pdf',
    })
  } finally {
    host.remove()
  }
}
