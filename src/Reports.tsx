import { useState } from 'react'
import Papa from 'papaparse'
import { day, useData, date, time } from './api'
import { Button, Empty, Heading, Load, printBlock } from './ui'
import { t } from './i18n'
import type { Props } from './types'
export default function Reports({ branch, run }: Props) {
  const [from, start] = useState(day()),
    [to, end] = useState(day()),
    [title, pick] = useState('Payments')
  const query = useData<Record<string, Record<string, unknown>[]>>(
    'report',
    branch.id,
    { from, to },
    !!from && !!to,
  )
  return (
    <>
      <Heading title="Reports">
        <input aria-label="From" type="date" value={from} onChange={(e) => start(e.target.value)} />
        <input aria-label="To" type="date" value={to} onChange={(e) => end(e.target.value)} />
      </Heading>
      <Load query={query}>
        {(data) => {
          const rows = data[title] || [],
            keys = Object.keys(rows[0] || {})
          return (
            <div className="panel stack">
              <div className="filters">
                <select value={title} aria-label="Report" onChange={(e) => pick(e.target.value)}>
                  {Object.keys(data).map((k) => (
                    <option key={k} value={k}>
                      {t(k)}
                    </option>
                  ))}
                </select>
                <Button
                  variant="outline"
                  disabled={!rows.length}
                  onClick={async () => {
                    if (await run('print')) printBlock('report')
                  }}
                >
                  {t('Print')}
                </Button>
                <Button
                  disabled={!rows.length}
                  onClick={async () => {
                    if (!(await run('export'))) return
                    const a = document.createElement('a')
                    a.href = URL.createObjectURL(
                      new Blob(['\ufeff' + Papa.unparse(rows, { escapeFormulae: true })], {
                        type: 'text/csv',
                      }),
                    )
                    a.download = title + '.csv'
                    a.click()
                    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
                  }}
                >
                  {t('Export CSV')}
                </Button>
              </div>
              <article id="report">
                <h2>
                  {branch.name} · {t(title)}
                </h2>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {keys.map((k) => (
                          <th key={k}>{t(k)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i}>
                          {keys.map((k) => {
                            const v = String(r[k] ?? '—')
                            return (
                              <td key={k}>{/^\d{4}-\d\d-\d\dT/.test(v) ? date(v) + ' ' + time(v) : v}</td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!rows.length && <Empty />}
              </article>
            </div>
          )
        }}
      </Load>
    </>
  )
}
