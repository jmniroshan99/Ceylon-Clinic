import { useEffect, useState } from 'react'
import { z } from 'zod'
import { parsePhoneNumberFromString } from 'libphonenumber-js/max'
import { Download, ExternalLink, Share2, X } from 'lucide-react'
import { date, time, money } from './api'
import { Button } from './ui'
import { t } from './i18n'
import type { Sale } from './types'

export type Channel = 'WhatsApp' | 'Gmail'

function draftLink(channel: Channel, contact: string, subject: string, summary: string) {
  const recipient = contact.trim()
  if (channel === 'WhatsApp') {
    const phone = recipient
      ? parsePhoneNumberFromString(recipient, { defaultCountry: 'LK', extract: false })
      : undefined
    if (recipient && (!phone?.isValid() || phone.ext)) return
    return 'https://wa.me/' + (phone?.number.slice(1) ?? '') + '?text=' + encodeURIComponent(summary)
  }
  if (recipient && !z.email().safeParse(recipient).success) return
  const params = new URLSearchParams({ view: 'cm', fs: '1', su: subject, body: summary })
  if (recipient) params.set('to', recipient)
  return 'https://mail.google.com/mail/?' + params
}

export function download(pdf: File) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(pdf)
  a.download = pdf.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export function ReceiptShare({
  channel,
  branch,
  sale,
  status,
  copy,
  close,
}: {
  channel: Channel
  branch: string
  sale: Sale
  status: string
  copy: boolean
  close: () => void
}) {
  const [contact, setContact] = useState('')
  const [confirmed, confirm] = useState(false)
  const [file, setFile] = useState<File>()
  const [failed, fail] = useState(false)
  const [notice, notify] = useState('')
  const whatsapp = channel === 'WhatsApp'
  const title = t('Receipt') + ' #' + sale.num + (copy ? ' · ' + t('COPY') : '')
  // Only the short summary goes into a compose URL. Never serialize the sale or the customer.
  const summary = [
    t('Thank you for visiting') + ' ' + branch + '.',
    title,
    t('Date') + ' · ' + date(sale.at) + ' · ' + time(sale.at),
    t('Total') + ' · LKR ' + money(sale.total),
    t('Payment status') + ' · ' + t(status),
    sale.returned ? t('Partial refund') + ' · LKR ' + money(sale.returned) : '',
    sale.credit && !sale.reversed ? t('Balance') + ' · LKR ' + money(sale.balance ?? sale.credit) : '',
    t('Thank you for choosing us.'),
    t('Powered by Ceylon Clinic'),
  ]
    .filter(Boolean)
    .join('\n')
  const url = draftLink(channel, contact, title, summary)
  useEffect(() => {
    const controller = new AbortController()
    const node = document.getElementById('receipt')!
    import('./receiptPdf')
      .then(({ receiptPdf }) => receiptPdf(node, sale.num, controller.signal))
      .then((f) => {
        if (!controller.signal.aborted) setFile(f)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [sale.num])
  async function share(pdf: File) {
    notify('')
    try {
      await navigator.share({ files: [pdf] })
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError'))
        notify('Download the PDF and attach it manually.')
    }
  }
  return (
    <section className="receipt-share" aria-label={t('Share receipt')}>
      <div className="row">
        <strong>
          {t('Share receipt')} · {channel}
        </strong>
        <button type="button" aria-label={t('Close sharing')} onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className="share-fields">
        <div className="share-summary">{summary}</div>
        <div>
          <label>
            {t(whatsapp ? 'WhatsApp number' : 'Email')} · {t('Optional')}
            <input
              type={whatsapp ? 'tel' : 'email'}
              autoComplete="off"
              maxLength={whatsapp ? 25 : 254}
              placeholder={whatsapp ? '077 123 4567' : 'name@example.com'}
              value={contact}
              onBlur={() => {
                if (whatsapp && url && contact.trim())
                  setContact(
                    parsePhoneNumberFromString(contact.trim(), 'LK')?.formatInternational() || contact,
                  )
              }}
              onChange={(e) => {
                confirm(false)
                setContact(e.target.value)
              }}
              aria-invalid={!url}
            />
          </label>
          {!url && <small role="alert">{t(whatsapp ? 'Check mobile number' : 'Check email address')}</small>}
          {url && contact.trim() ? (
            <label className="check">
              <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
              {t('Confirm recipient')}
            </label>
          ) : (
            url && <small>{t('Select recipient in app')}</small>
          )}
          <Button
            disabled={!url || (!!contact.trim() && !confirmed)}
            onClick={() => {
              if (url) window.open(url, '_blank', 'noopener,noreferrer')
            }}
          >
            <ExternalLink size={16} />
            {t(whatsapp ? 'Open WhatsApp' : 'Open Gmail')}
          </Button>
        </div>
      </div>
      <small>
        {t(
          'The draft includes only this summary. Check the recipient before sending. The full PDF includes item and customer details.',
        )}
      </small>
      <div className="share-files">
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(summary)
              notify('Copied')
            } catch {
              notify('Copy failed')
            }
          }}
        >
          {t('Copy summary')}
        </Button>
        {file ? (
          <>
            <Button variant="outline" onClick={() => download(file)}>
              <Download size={16} />
              {t('Download PDF')}
            </Button>
            {typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) && (
              <Button variant="outline" onClick={() => share(file)}>
                <Share2 size={16} />
                {t('Share PDF')}
              </Button>
            )}
          </>
        ) : (
          <small role="status">
            {t(failed ? 'Use Print receipt and select Save as PDF.' : 'Preparing PDF…')}
          </small>
        )}
      </div>
      {notice && <small role="status">{t(notice)}</small>}
    </section>
  )
}
