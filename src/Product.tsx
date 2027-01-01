import { useEffect, useRef, useState } from 'react'
import { Button, Form, Modal, printBlock, type Field } from './ui'
import { t } from './i18n'
import type { Item, Run, Stock, Input } from './types'
import type { Selection } from './Medicines'
import { categories, units } from './stockMath'
import { catalogueDefaults } from './stockDefaults'

export function ProductForm({
  item: i,
  link,
  run,
  close,
  pharmacy,
  stock,
  branch,
  canPrice,
}: {
  item?: Item
  link?: Selection
  run: Run
  close: () => void
  pharmacy: boolean
  stock?: Stock
  branch?: string
  canPrice?: boolean
}) {
  const med = link?.medicine
  const defaults = catalogueDefaults(med)
  const request = useRef(crypto.randomUUID())
  const meta: Field[] = [
    ['brand', 'Brand', 'text', i?.details?.brand || med?.brand, true],
    ['subcategory', 'Subcategory', 'text', i?.details?.subcategory, true],
    ['manufacturer', 'Manufacturer', 'text', i?.details?.manufacturer || med?.manufacturer, true],
    ['country', 'Country', 'text', i?.details?.country || med?.country, true],
    ['schedule', 'Schedule', 'text', i?.details?.schedule || med?.schedule, true],
    ['registration', 'Registration number', 'text', i?.details?.registration || med?.reg, true],
    ['storage', 'Storage', 'text', i?.details?.storage, true],
    ['location', 'Location', 'text', i?.details?.location, true],
    ['purchaseUnit', 'Purchase unit', units, i?.details?.purchaseUnit || 'Box'],
    ['saleUnit', 'Selling unit', units, i?.details?.saleUnit || i?.unit || defaults.unit || 'Piece'],
    ['lead', 'Lead time (days)', 'number', i?.details?.lead || 0],
    ['warning', 'Expiry days', 'number', i?.details?.warning, true],
    ['critical', 'Critical expiry days', 'number', i?.details?.critical || 30],
    ['wholesale', 'Wholesale price', 'number', i?.details?.wholesale, true],
    ['discount', 'Discount (%)', 'number', i?.details?.discount, true],
    ['tax', 'Tax (%)', 'number', i?.details?.tax, true],
    ['supplierDiscount', 'Supplier discount (%)', 'number', i?.details?.supplierDiscount, true],
    ['description', 'Description', 'textarea', i?.details?.description, true],
  ]
  const [photo, image] = useState(i?.details?.image || '')
  const linked = !!(med || i?.nmra_id)
  const fields: Field[] = [
    ...(!linked
      ? ([
          ['name', 'Product', 'text', i?.name],
          ['generic', 'Generic name', 'text', i?.generic, true],
          ['form', 'Form', 'text', i?.form, true],
        ] as Field[])
      : []),
    ...(!i && !med
      ? ([['category', 'Category', Object.entries(categories).map(([k, v]) => [k, t(v)]), 'GEN']] as Field[])
      : []),
    ...(!i ? ([['barcode', 'Barcode', 'text', '', true]] as Field[]) : []),
    ['strength', 'Strength', 'text', i?.strength ?? defaults.strength, !linked],
    ...(!i || !pharmacy || canPrice
      ? ([
          ['price', 'Unit price', 'number', i?.price],
          ['ceiling', 'Price ceiling', 'number', i?.ceiling, true],
          ['ceiling_checked', 'Verify the price ceiling', 'checkbox', false, true],
        ] as Field[])
      : []),
    ['unit', 'Base unit', units, i?.unit || defaults.unit || 'Piece'],
    ['strip', 'Units per strip', 'number', i?.strip ?? 1],
    ['box', 'Strips per box', 'number', i?.box ?? 1],
    ['sealed', 'Sealed box only', 'checkbox', i?.sealed, true],
    ['minimum', 'Minimum', 'number', i?.minimum ?? 10],
    ['maximum', 'Maximum', 'number', i?.maximum ?? undefined, true],
    ['reorder', 'Reorder level', 'number', i?.reorder ?? 20],
    ['replenish', 'Reorder quantity', 'number', i?.replenish ?? 50],
    ['rack', 'Rack', 'text', i?.rack, true],
    ['shelf', 'Shelf', 'text', i?.shelf, true],
    ...(stock
      ? ([['supplier', 'Supplier', stock.suppliers.map((s) => [s.id, s.name]), i?.supplier, true]] as Field[])
      : []),
    ['active', 'Active', 'checkbox', i?.active ?? true, true],
    ...(pharmacy ? ([['rx', 'Prescription only', 'checkbox', i?.rx ?? true, true]] as Field[]) : []),
    ...meta,
  ]
  return (
    <Modal title={i ? 'Edit product' : 'Add product'} close={close}>
      <div className="medicine-note">
        <b>{i?.item_no || med?.number || t('Automatic item number')}</b> ·{' '}
        {i?.name || med?.generic || t('Opening stock is zero')}
        {(defaults.unit || defaults.strength) && (
          <small>{t('Check the suggested values against the label.')}</small>
        )}
        {i && (
          <p>
            {i.barcode} · {t('Stock')} {i.stock} {t(i.unit)}
          </p>
        )}
      </div>
      <Form
        fields={fields}
        save={async (x) => {
          const details: Input = { image: photo }
          for (const [key] of meta) {
            details[key] = x[key]
            delete x[key]
          }
          if (
            ![x.strip, x.box, x.minimum, x.reorder, x.replenish].every((v) => Number.isInteger(Number(v))) ||
            Number(x.strip) < 1 ||
            Number(x.box) < 1 ||
            Number(x.minimum) > Number(x.reorder) ||
            Number(x.replenish) < 1 ||
            ['tax', 'discount', 'supplierDiscount'].some(
              (k) => Number(details[k]) < 0 || Number(details[k]) > 100,
            ) ||
            Number(details.lead) < 0
          )
            throw Error('Check product details')
          const result = await run(
            'product',
            {
              price: i?.price,
              ceiling: i?.ceiling,
              supplier: i?.supplier,
              ...x,
              details,
              id: i?.id,
              nmra_id: link?.id,
              inventory_request: request.current,
            },
            branch,
          )
          if (result) close()
          return result
        }}
      >
        <label>
          {t('Product image')} · PNG ≤ 48 KB
          <input
            type="file"
            accept="image/png"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (!f) return
              if (f.type !== 'image/png' || f.size > 48000) {
                e.target.setCustomValidity(t('File too large'))
                e.target.reportValidity()
                return
              }
              e.target.setCustomValidity('')
              const reader = new FileReader()
              reader.onload = () => image(String(reader.result))
              reader.readAsDataURL(f)
            }}
          />
        </label>
        {photo.startsWith('data:image/png;base64,') && <img width="64" src={photo} alt="" />}
      </Form>
    </Modal>
  )
}

export function Label({ item, run, close }: { item: Item; run: Run; close: () => void }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    void import('jsbarcode').then(({ default: barcode }) => {
      if (ref.current) barcode(ref.current, item.item_no, { format: 'CODE128', width: 2, height: 58 })
    })
  }, [item.item_no])
  return (
    <Modal title="Print barcode" close={close}>
      <div id="stock-label">
        <b>{item.name}</b>
        <p>
          {item.strength} {item.form}
        </p>
        <svg ref={ref} />
      </div>
      <Button
        onClick={async () => {
          if (await run('print')) printBlock('stock-label')
        }}
      >
        {t('Print')}
      </Button>
    </Modal>
  )
}
