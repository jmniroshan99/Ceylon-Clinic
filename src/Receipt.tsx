import { useLayoutEffect, useRef, useState } from 'react'
import barcode from 'jsbarcode'
import { Printer, CircleCheck, Mail, MessageCircle } from 'lucide-react'
import { date, time, money } from './api'
import { t } from './i18n'
import { Button, printBlock } from './ui'
import { paymentStatus } from './Payments'
import type { Sale, Props } from './types'
import { download, ReceiptShare, type Channel } from './ReceiptShare'
import './receipt.css'

function ReceiptCode({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    if (ref.current)
      barcode(ref.current, code, {
        format: 'CODE128',
        height: 44,
        width: 2,
        margin: 0,
        marginLeft: 20,
        marginRight: 20,
        displayValue: false,
      })
  }, [code])
  return (
    <div className="receipt-code">
      <svg ref={ref} aria-hidden="true" />#{code}
    </div>
  )
}

function Amount({ label, value }: { label: string; value: number }) {
  return (
    <div className="receipt-amount">
      <span>{t(label)}</span>
      <span>{money(value)}</span>
    </div>
  )
}

const sizes = ['A4', '80mm', '58mm']
export function Receipt({
  sale,
  copy,
  branch,
  run,
  logo,
  action,
}: { action?: string; sale: Sale; copy: boolean; logo?: string } & Pick<Props, 'branch' | 'run'>) {
  const [paper, size] = useState(() => {
    const last = localStorage.getItem('receipt-size')
    return last && sizes.includes(last) ? last : 'A4'
  })
  const [channel, setChannel] = useState<Channel>()
  const [pdfState, setPdfState] = useState('')
  const canPrint = !branch.denied?.includes('Print')
  useLayoutEffect(() => {
    if (!action || !canPrint) return
    const frame = requestAnimationFrame(() => {
      if (action === 'history') document.getElementById('sale-history')?.scrollIntoView()
      else
        document
          .querySelector<HTMLButtonElement>(
            action === 'print'
              ? '#print-receipt'
              : action === 'pdf'
                ? '#direct-pdf'
                : '[data-channel="' + action + '"]',
          )
          ?.click()
    })
    return () => cancelAnimationFrame(frame)
  }, [action, canPrint])
  const info = sale.receipt_info
  const balance = sale.reversed ? 0 : (sale.balance ?? sale.credit ?? 0)
  const status = (sale as Sale & { status?: string }).status || paymentStatus({ ...sale, balance })
  const hasCash = sale.method === 'Cash' || sale.cash > 0 || sale.tendered > 0
  return (
    <>
      <div className="receipt-controls">
        <div role="group" aria-label={t('Receipt size')}>
          {sizes.map((v) => (
            <button
              type="button"
              key={v}
              aria-pressed={paper === v}
              onClick={() => {
                size(v)
                localStorage.setItem('receipt-size', v)
              }}
            >
              {v === 'A4' ? 'A4 / PDF' : v.replace('mm', ' mm')}
            </button>
          ))}
        </div>
        {canPrint && (
          <div className="receipt-actions">
            {copy && !channel && (
              <Button
                variant="outline"
                id="direct-pdf"
                disabled={pdfState === 'Preparing PDF…'}
                onClick={async () => {
                  if (!(await run('print', { id: sale.id, mode: 'PDF' }))) return
                  setPdfState('Preparing PDF…')
                  try {
                    const { receiptPdf } = await import('./receiptPdf')
                    const node = document.getElementById('receipt')!
                    const pdf = await receiptPdf(node, sale.num, new AbortController().signal)
                    if (node.isConnected) download(pdf)
                    setPdfState('')
                  } catch {
                    setPdfState('Use Print receipt and select Save as PDF.')
                  }
                }}
              >
                {t('Download PDF')}
              </Button>
            )}
            {(['WhatsApp', 'Gmail'] as const).map((kind) => (
              <Button
                key={kind}
                variant="outline"
                data-channel={kind}
                aria-expanded={channel === kind}
                onClick={async () => {
                  if (channel === kind) setChannel(undefined)
                  else if (await run('print', { id: sale.id, mode: kind })) setChannel(kind)
                }}
              >
                {kind === 'WhatsApp' ? <MessageCircle size={17} /> : <Mail size={17} />}
                {kind}
              </Button>
            ))}
            <Button
              id="print-receipt"
              onClick={async () => {
                if (await run('print', { id: sale.id })) printBlock('receipt')
              }}
            >
              <Printer size={17} />
              {t('Print receipt')}
            </Button>
          </div>
        )}
      </div>
      {pdfState && <small role="status">{t(pdfState)}</small>}
      {channel ? (
        <ReceiptShare
          key={channel + sale.id}
          channel={channel}
          branch={branch.name}
          sale={sale}
          status={status}
          copy={copy}
          close={() => setChannel(undefined)}
        />
      ) : (
        !copy && canPrint && <small>{t('Select Save as PDF in the print dialog to download.')}</small>
      )}
      <article id="receipt" className="receipt" data-paper={paper}>
        <div className="receipt-heading">
          <div className="receipt-brand">
            <img src={logo?.startsWith('data:image/png;base64,') ? logo : '/clinic.svg'} alt="" />
            <div>
              <div className="receipt-name">{branch.name}</div>
              {info?.address && <span>{info.address}</span>}
            </div>
          </div>
          <div className="receipt-title">
            <div>
              {t('Receipt')} #{sale.num}
            </div>
            <div className="receipt-stamps">
              {copy && <span>{t('COPY')}</span>}
              <span data-paid={status === 'Paid'}>
                {status === 'Paid' && <CircleCheck size={15} />}
                {t(status)}
              </span>
            </div>
          </div>
        </div>
        <dl className="receipt-meta">
          {info?.invoice && (
            <div>
              <dt>{t('Invoice')}</dt>
              <dd>{info.invoice}</dd>
            </div>
          )}
          <div>
            <dt>{t('Date')}</dt>
            <dd>
              {date(sale.at)} · {time(sale.at)}
            </dd>
          </div>
          {info && (
            <>
              <div>
                <dt>{t('Customer')}</dt>
                <dd>{info.customer || t('Walk-in customer')}</dd>
              </div>
              <div>
                <dt>{t('Cashier')}</dt>
                <dd>{info.cashier}</dd>
              </div>
            </>
          )}
        </dl>
        <table className="receipt-items">
          <thead>
            <tr>
              <th scope="col">{t('Product')}</th>
              <th scope="col">{t('Quantity')}</th>
              <th scope="col">{t('Unit price')}</th>
              <th scope="col">{t('Amount')} (LKR)</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((line, i) => {
              const [name, ...details] = line.name.split(' · ')
              const qty = (
                <>
                  {line.qty} {line.unit && t(line.unit)}
                </>
              )
              return (
                <tr key={i}>
                  <td>
                    <strong>{name}</strong>
                    {details.length > 0 && <span>{details.join(' · ')}</span>}
                    <span className="receipt-math">
                      {qty} × {money(line.price)}
                    </span>
                    {line.reserved && (
                      <strong className="receipt-handover">
                        {t('Reserved at payment. Pharmacist handover required.')}
                      </strong>
                    )}
                  </td>
                  <td>{qty}</td>
                  <td>{money(line.price)}</td>
                  <td>{money(line.qty * line.price)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="receipt-settlement">
          <div className="receipt-totals">
            <Amount label="Subtotal" value={sale.total + sale.reduction - sale.tax} />
            {!!sale.reduction && <Amount label="Discount" value={-sale.reduction} />}
            <Amount label="Tax" value={sale.tax} />
            <div className="receipt-amount receipt-total">
              <span>{t('Total')}</span>
              <span>LKR {money(sale.total)}</span>
            </div>
          </div>
          <div className="receipt-payment">
            <div className="receipt-label">{t('Payment')} · LKR</div>
            {copy && (
              <Amount
                label="Amount received"
                value={sale.cash + sale.other + (sale.reversed ? 0 : (sale.credit || 0) - balance)}
              />
            )}
            {!!sale.other && <Amount label={sale.method} value={sale.other} />}
            {hasCash && (
              <>
                <Amount label="Cash tendered" value={sale.tendered} />
                <Amount label="Change" value={sale.tendered - sale.cash} />
              </>
            )}
            {!!sale.credit && <Amount label="Customer credit" value={sale.credit} />}
            {!!sale.returned && <Amount label="Partial refund" value={sale.returned} />}
            {!!sale.credit && !sale.reversed && <Amount label="Balance" value={balance} />}
          </div>
        </div>
        <div className="receipt-end">
          <div className="receipt-note">
            <div>
              <strong>{t(info?.header || branch.header || 'Thank you for visiting')}</strong>
              {info?.footer && <div>{info.footer}</div>}
            </div>
            <ReceiptCode code={String(sale.num)} />
          </div>
          <img className="receipt-landscape" src="/ceylon-hills.svg" alt="" />
        </div>
      </article>
    </>
  )
}
