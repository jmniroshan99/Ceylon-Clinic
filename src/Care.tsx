import { useState } from 'react'
import { parsePhoneNumberFromString } from 'libphonenumber-js/max'
import { CalendarPlus, Plus, Printer } from 'lucide-react'
import { local, rpc, supa, invalidateAfter, useData, date, time, day, money } from './api'
import { Button, Heading, Load, Tag, Form, Modal, Find, Empty, printBlock, type Field } from './ui'
import { t } from './i18n'
import type { Care as Data, Input, Props } from './types'
export function mobile(s: string) {
  if (!s) return ''
  const p = parsePhoneNumberFromString(s, 'LK')
  if (!p || !p.isValid() || p.country !== 'LK' || p.getType() !== 'MOBILE') throw Error('Check mobile number')
  return p.number
}
export default function Care(props: Props) {
  const q = useData<Data>('care', props.branch.id)
  return <Load query={q}>{(data) => <Workspace {...props} data={data} />}</Load>
}
function Phone({ phone, branch }: { phone: string; branch: string }) {
  const [challenge, set] = useState(''),
    [test, inbox] = useState('')
  async function verify(x: Input) {
    const payload = { branch, phone, challenge, code: x.code, action: challenge ? 'check' : 'request' }
    const res = local
      ? await rpc<{ challenge?: string; verified?: boolean }>('phone', null, payload)
      : (await supa?.functions.invoke('phone', { body: payload }))?.data
    if (res?.verified) {
      await invalidateAfter('profile', branch)
      return
    }
    if (!res?.challenge) throw Error('Verification unavailable')
    set(res.challenge)
    if (local) inbox(await rpc('inbox', null, { challenge: res.challenge }))
  }
  return (
    <div className="stack">
      <p>{phone}</p>
      <Form
        fields={challenge ? [['code', 'Verification code']] : []}
        submit={challenge ? 'Verify' : 'Request code'}
        save={verify}
      />
      {challenge && (
        <Button
          variant="outline"
          onClick={() => {
            set('')
            inbox('')
          }}
        >
          {t('Resend after 60 seconds')}
        </Button>
      )}
      {local && test && <small>Local test inbox · {test}</small>}
    </div>
  )
}
function Workspace({ role, run, page, data, branch, go }: Props & { data: Data }) {
  const patient = role === 'Patient',
    doctor = role === 'Doctor',
    pharmacy = role === 'Pharmacist',
    desk = role === 'Receptionist'
  const [mode, show] = useState(''),
    [id, select] = useState(''),
    [q, search] = useState(''),
    [when, pick] = useState(doctor ? day() : ''),
    [duplicate, confirm] = useState('')
  const open = (m: string, k = '') => {
    show(m)
    select(k)
    confirm('')
  }
  const close = () => show('')
  const save = async (op: string, x: Input) => {
    const ok = await run(op, x)
    if (ok) close()
    return ok
  }
  const person = (k: string) => data.people.find((p) => p.id === k)
  const people = data.people.filter((p) =>
    [p.name.toLowerCase(), p.id, p.phone, p.phone?.replace('+94', '0')].some((s) =>
      s?.includes(q.toLowerCase().replace(/\s(?=\d)/g, '')),
    ),
  )
  const visits = data.visits
    .filter((v) => people.some((p) => p.id === v.person) && (!when || day(new Date(v.at)) === when))
    .sort((a, b) => a.at.localeCompare(b.at))
  const me = data.people[0]
  const title = patient
    ? 'My health'
    : doctor
      ? 'Consultations'
      : pharmacy
        ? 'Prescriptions'
        : page === 'patients'
          ? 'Patients'
          : 'Appointments'
  const doctors = data.doctors.map((d) => [d.id, d.name] as [string, string])
  const selected = data.rx.find((p) => p.id === id)
  const [paidSale, selectPaid] = useState('')
  const paidOptions =
    data.reservations?.filter(
      (v) => selected && v.item === selected.item && v.qty <= selected.qty - selected.allocated,
    ) || []
  const paid = paidOptions.find((v) => v.sale === paidSale)
  const personal: Field[] = [
    ['name', 'Name', 'text', patient ? me?.name : ''],
    ['phone', 'Mobile', 'tel', patient ? me?.phone || '' : '', true],
  ]
  return (
    <>
      <Heading
        title={title}
        sub={
          patient
            ? me?.name
            : pharmacy
              ? 'Review signed prescriptions before dispensing.'
              : 'Manage visits and appointments.'
        }
      >
        {desk && (
          <Button variant="outline" onClick={() => open('Register patient')}>
            <Plus size={17} />
            {t('Register patient')}
          </Button>
        )}
        {patient && (
          <Button variant="outline" onClick={() => open('Profile')}>
            {t('Profile')}
          </Button>
        )}
        {!pharmacy && (
          <Button onClick={() => open(doctor ? 'Add schedule' : 'Book visit')}>
            <CalendarPlus size={17} />
            {t(doctor ? 'Add schedule' : 'Book visit')}
          </Button>
        )}
      </Heading>
      {pharmacy && !!data.reservations?.length && (
        <details className="panel">
          <summary>
            {t('Paid reservations')} ({data.reservations.length})
          </summary>
          {data.reservations.map((v) => (
            <div key={v.sale + v.item} className="list">
              <strong>{v.invoice}</strong> · {date(v.at)} · {v.name} × {v.qty} {t(v.unit)}
            </div>
          ))}
          <p>{t('Match the receipt to a signed prescription before handover.')}</p>
        </details>
      )}
      {pharmacy && !!data.open_requests && (
        <Button variant="outline" onClick={() => go('stock')}>
          {t('Cashier requests')} ({data.open_requests})
        </Button>
      )}
      {!patient && !pharmacy && (
        <section className="panel filters">
          <Find
            value={q}
            set={(s) => {
              if (!q && s && desk) void run('search')
              search(s)
            }}
            placeholder="Search patients"
          />
          {page !== 'patients' && (
            <input type="date" aria-label="Visit date" value={when} onChange={(e) => pick(e.target.value)} />
          )}
        </section>
      )}
      {page === 'patients' ? (
        <section className="panel">
          {people.map((p) => (
            <div className="row list" key={p.id}>
              <div>
                <strong>{p.name}</strong>
                <small>{p.id}</small>
              </div>
              {p.phone || '—'}
              <Tag tone={p.verified ? 'green' : 'gray'}>{t(p.verified ? 'Verified' : 'Unverified')}</Tag>
              {!p.linked && (
                <Button variant="outline" onClick={() => open('Link account', p.id)}>
                  {t('Link account')}
                </Button>
              )}
              <Button onClick={() => open('Book visit', p.id)}>{t('Book visit')}</Button>
            </div>
          ))}
          {!people.length && <Empty />}
        </section>
      ) : (
        <>
          {!pharmacy && (
            <section className="panel stack">
              <h2>{t(doctor ? 'Visit queue' : 'Visits')}</h2>
              {!visits.length && <Empty />}
              {visits.map((v) => {
                const note = data.notes.find((n) => n.visit === v.id)
                const status = (status: string) => (
                  <Button variant="outline" onClick={() => run('visit', { id: v.id, status })}>
                    {t(status)}
                  </Button>
                )
                return (
                  <article className="list" key={v.id}>
                    <div className="row">
                      <div>
                        <strong>
                          #{v.token} ·{' '}
                          {patient
                            ? data.doctors.find((d) => d.id === v.doctor)?.name
                            : person(v.person)?.name}
                        </strong>
                        <small>
                          {date(v.at)} · {time(v.at)}
                        </small>
                      </div>
                      <Tag>{t(v.status)}</Tag>
                      {desk && ['Waiting', 'Booked'].includes(v.status) && (
                        <>
                          {v.status === 'Booked' && status('Waiting')}
                          {status('No-show')}
                          {status('Cancelled')}
                        </>
                      )}
                      {patient && v.status === 'Booked' && status('Cancelled')}
                      {doctor && v.status === 'Waiting' && status('In consultation')}
                      {doctor && v.status === 'In consultation' && (
                        <>
                          <Button variant="outline" onClick={() => open('Sign prescription', v.id)}>
                            {t('Sign prescription')}
                          </Button>
                          <Button onClick={() => open('Complete visit', v.id)}>{t('Complete visit')}</Button>
                        </>
                      )}
                    </div>
                    {(desk || doctor) && data.services && (
                      <details>
                        <summary>{t(doctor ? 'Diagnosis and charges' : 'Consultation charges')}</summary>
                        <div id={'slip' + v.id}>
                          <strong>
                            {branch.name} · #{v.token}
                          </strong>
                          <p>
                            {person(v.person)?.name} · {date(v.at)} {time(v.at)}
                          </p>
                          <p>{data.doctors.find((d) => d.id === v.doctor)?.name}</p>
                        </div>
                        <Button
                          variant="outline"
                          onClick={async () => {
                            if (await run('print', { id: v.id })) printBlock('slip' + v.id)
                          }}
                        >
                          {t('Print appointment slip')}
                        </Button>
                        {(() => {
                          const details = data.extras?.find((a) => a.visit === v.id)
                          return (
                            <>
                              {details?.sale && <Tag>{t('Paid')}</Tag>}
                              <Form
                                fields={[
                                  ...(doctor
                                    ? ([
                                        ['diagnosis', 'Diagnosis', 'textarea', details?.diagnosis, true],
                                        ['lab', 'Laboratory request', 'textarea', details?.lab, true],
                                      ] as Field[])
                                    : []),
                                  ...(!details?.sale
                                    ? ([
                                        [
                                          'service',
                                          'Service',
                                          data.services.map((i) => [
                                            i.id,
                                            i.name + ' · LKR ' + money(i.price),
                                          ]),
                                          details?.service,
                                          true,
                                        ],
                                      ] as Field[])
                                    : []),
                                ]}
                                save={async (x) => {
                                  await run('visit_details', { ...x, id: v.id })
                                }}
                              />
                            </>
                          )
                        })()}
                      </details>
                    )}
                    {note && (
                      <div id={'note' + v.id}>
                        <p>{note.summary}</p>
                        {note.followup && (
                          <p>
                            {t('Follow-up')} · {date(note.followup)}
                          </p>
                        )}
                        {doctor && (
                          <p>
                            {note.allergies} · {note.vitals} · {note.notes}
                          </p>
                        )}
                        {patient && (
                          <button
                            className="link"
                            onClick={async () => {
                              if (await run('print', { id: v.id })) printBlock('note' + v.id)
                            }}
                          >
                            {t('Print summary')}
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          )}
          {!desk && (
            <section className="panel stack">
              <h2>{t(pharmacy ? 'Dispensing queue' : 'Signed prescriptions')}</h2>
              {data.rx.length === 0 && <Empty />}
              {data.rx.map((p) => {
                const v = data.visits.find((v) => v.id === p.visit)!
                const left = p.qty - p.allocated
                return (
                  <article key={p.id} className="list stack">
                    <div id={'rx' + p.id}>
                      <strong>
                        #{v.token} · {person(v.person)?.name} · {p.name} {p.strength} {p.form}
                      </strong>
                      <p>
                        {p.dose} · {p.route} · {p.frequency} · {p.duration}
                      </p>
                      <p>{p.instructions}</p>
                      <small>
                        {t('Quantity')} {p.qty} · {t('Remaining')} {left}
                      </small>
                      {p.superseded && <Tag tone="red">{t('Superseded')}</Tag>}
                    </div>
                    {!p.superseded && (
                      <div className="row">
                        {doctor && p.allocated === 0 && (
                          <Button variant="outline" onClick={() => open('Amend prescription', p.id)}>
                            {t('Amend prescription')}
                          </Button>
                        )}
                        {pharmacy && left > 0 && (
                          <Button
                            onClick={() => {
                              selectPaid('')
                              open('Approve quantity', p.id)
                            }}
                          >
                            {t('Approve quantity')}
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          onClick={async () => {
                            if (await run('print', { id: p.id })) printBlock('rx' + p.id)
                          }}
                        >
                          <Printer size={15} />
                          {t('Print')}
                        </Button>
                      </div>
                    )}
                    {data.fills
                      .filter((f) => f.rx === p.id)
                      .map((f) => (
                        <div className="row" key={f.id}>
                          <Tag>
                            {f.qty} ·{' '}
                            {t(
                              f.reversed
                                ? 'Reversed'
                                : f.handed
                                  ? 'Handed over'
                                  : f.sale
                                    ? 'Paid'
                                    : 'Awaiting payment',
                            )}
                          </Tag>
                          {f.sale && !f.handed && !f.reversed && (
                            <Button onClick={() => open('Hand over', f.id)}>{t('Hand over')}</Button>
                          )}
                        </div>
                      ))}
                  </article>
                )
              })}
            </section>
          )}
          {patient && (
            <section className="panel stack">
              <h2>{t('Receipts')}</h2>
              {data.receipts.map((s) => (
                <div className="row" id={'bill' + s.id} key={s.id}>
                  #{s.num} · {date(s.at)} · LKR {money(s.total)} {s.reversed && t('Reversed')}
                  <button
                    className="link"
                    onClick={async () => {
                      if (await run('print', { id: s.id })) printBlock('bill' + s.id)
                    }}
                  >
                    {t('Print')}
                  </button>
                </div>
              ))}
              {!data.receipts.length && <Empty />}
            </section>
          )}
        </>
      )}
      {mode && (
        <Modal title={mode} close={close}>
          {['Register patient', 'Profile'].includes(mode) && (
            <>
              <Form
                fields={personal}
                save={(x) => {
                  const phone = mobile(String(x.phone))
                  const key = x.name + '|' + phone
                  if (
                    !patient &&
                    duplicate !== key &&
                    data.people.some((p) => (phone && p.phone === phone) || p.name === x.name)
                  ) {
                    confirm(key)
                    throw Error('Possible duplicate. Check identity and save again to register separately.')
                  }
                  return save(patient ? 'profile' : 'register', { ...x, phone })
                }}
              />
              {patient && <p>{t(me?.verified ? 'Verified' : 'Unverified')}</p>}
              {patient && me?.phone && !me.verified && (
                <Phone key={me.phone} phone={me.phone} branch={branch.id} />
              )}
            </>
          )}
          {mode === 'Link account' && (
            <Form
              fields={[
                ['email', 'Verified account email', 'email'],
                ['checked', 'Identity checked independently', 'checkbox'],
              ]}
              save={(x) => save('link', { ...x, id })}
            />
          )}
          {mode === 'Add schedule' && (
            <Form
              fields={[
                ['starts', 'Start', 'datetime-local'],
                ['ends', 'End', 'datetime-local'],
              ]}
              save={(x) => save('schedule', x)}
            />
          )}
          {mode === 'Book visit' && (
            <>
              {data.slots.map((s) => (
                <small key={s.starts + s.doctor}>
                  {data.doctors.find((d) => d.id === s.doctor)?.name} · {date(s.starts)} {time(s.starts)} –{' '}
                  {date(s.ends)} {time(s.ends)}
                </small>
              ))}
              <Form
                fields={[
                  ...(desk
                    ? [
                        [
                          'person',
                          'Patient',
                          data.people.map((p) => [p.id, p.name + ' · ' + p.id.slice(0, 6)]),
                          id,
                        ] as Field,
                      ]
                    : []),
                  ['doctor', 'Doctor', doctors],
                  ['at', desk ? 'Time (blank for walk-in)' : 'Time', 'datetime-local', '', desk],
                ]}
                save={(x) => save('book', x)}
              />
            </>
          )}
          {mode === 'Complete visit' && (
            <Form
              fields={[
                ['allergies', 'Allergies'],
                ['vitals', 'Vitals with units'],
                ['notes', 'Private notes', 'textarea'],
                ['followup', 'Follow-up', 'date', '', true],
                ['summary', 'Released summary', 'textarea'],
                ['confirm', 'Release summary and signed prescriptions', 'checkbox'],
              ]}
              save={(x) => save('release', { ...x, id })}
            />
          )}
          {mode.includes('prescription') && (
            <Form
              fields={[
                ['item', 'Product', data.items.map((i) => [i.id, [i.name, i.strength, i.form].join(' ')])],
                ['dose', 'Dose'],
                ['route', 'Route'],
                ['frequency', 'Frequency'],
                ['duration', 'Duration'],
                ['qty', 'Quantity', 'number'],
                ['instructions', 'Instructions', 'textarea'],
                ['confirm', 'Confirm signature', 'checkbox'],
              ]}
              submit="Sign prescription"
              save={(x) => save('sign', { ...x, id: selected?.visit || id, corrects: selected?.id })}
            />
          )}
          {mode === 'Approve quantity' && (
            <>
              {paidOptions.length > 0 && (
                <label>
                  {t('Paid receipt')}
                  <select
                    aria-label={t('Paid receipt')}
                    value={paidSale}
                    onChange={(e) => selectPaid(e.target.value)}
                  >
                    <option value="">{t('Awaiting payment')}</option>
                    {paidOptions.map((v) => (
                      <option key={v.sale} value={v.sale}>
                        {v.invoice} · {v.qty} {t(v.unit)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {paid && (
                <p className="medicine-note">
                  {selected?.name} · {paid.qty} {t(paid.unit)} · {paid.invoice}
                </p>
              )}
              <Form
                key={paidSale}
                fields={[
                  paid
                    ? ['verified', 'I matched the paid receipt, patient and prescription.', 'checkbox']
                    : ['qty', 'Quantity', 'number'],
                  ['confirm', 'Review complete', 'checkbox'],
                ]}
                save={(x) => save('approve', { ...x, id, paid_sale: paid?.sale, qty: paid?.qty ?? x.qty })}
              />
            </>
          )}
          {mode === 'Hand over' && (
            <Form
              fields={[['confirm', 'Recipient and batch checked', 'checkbox']]}
              save={() => save('handover', { id })}
            />
          )}
        </Modal>
      )}
    </>
  )
}
