import { Activity, Database, FileClock, RefreshCw, AlertCircle } from 'lucide-react'
import { useData, date, time } from './api'
import { Heading, Button, Load, Empty } from './ui'
import { t } from './i18n'
import type { Props } from './types'
import './reports.css'
type Stats = {
  checked: string
  database: number
  failures: number
  tables: { name: string; bytes: number; records: number; scans: number; scanned: number }[]
}
const size = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.ceil(n / 1024) + ' KB')
export default function Health({ role }: Props) {
  const query = useData<Stats>('overview', null, { view: 'health' }, role === 'Super Admin')
  if (role !== 'Super Admin') return <Empty text="Access denied" />
  return (
    <>
      <Heading title="System Health" sub="All centres">
        <Button disabled={query.isFetching} onClick={() => query.refetch()}>
          <RefreshCw size={16} />
          {t('Refresh')}
        </Button>
      </Heading>
      <section className="cr-container">
        <Load query={query}>
          {(data) => {
            if (!data.tables) return <div className="notice">{t('Apply 15-performance.sql')}</div>
            const table = (name: string) => data.tables.find((v) => v.name === name)
            const headers = ['Table', 'Size', 'Estimated rows', 'Scans', 'Rows scanned']
            return (
              <div className="cr-result">
                <article className="cr-sheet">
                  <div className="cr-heading">
                    <h2>{t('Database usage')}</h2>
                    <div>
                      {t('Last checked')} · {date(data.checked)} {time(data.checked)}
                    </div>
                  </div>
                  <div className="cr-totals">
                    {(
                      [
                        ['Database', size(data.database), Database],
                        ['Audit log', size(table('event')?.bytes || 0), FileClock],
                        [
                          'Sales / Items',
                          [table('sale'), table('item')]
                            .map((row) => row?.records.toLocaleString() ?? '—')
                            .join(' / '),
                          Activity,
                        ],
                        ['Failed actions (24h)', data.failures, AlertCircle],
                      ] as const
                    ).map(([label, value, Icon]) => (
                      <div key={label}>
                        <span>
                          <Icon size={16} />
                          {t(label)}
                        </span>
                        <b>{value}</b>
                      </div>
                    ))}
                  </div>
                  <p className="medicine-note">
                    {t(
                      'Row counts are estimates. High scan counts can help identify tables to review. Check query plans before adding indexes.',
                    )}
                  </p>
                  <table>
                    <thead>
                      <tr>
                        {headers.map((h) => (
                          <th key={h}>{t(h)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.tables.map((v) => (
                        <tr key={v.name}>
                          <th scope="row">{v.name}</th>
                          {[size(v.bytes), v.records, v.scans, v.scanned].map((value, i) => (
                            <td key={i} data-label={t(headers[i + 1])}>
                              {value.toLocaleString()}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              </div>
            )
          }}
        </Load>
      </section>
    </>
  )
}
