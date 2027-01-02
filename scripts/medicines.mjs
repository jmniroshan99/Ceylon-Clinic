import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

export const medicineMigration = '20270101001000_nmra.sql'
const migration = readFileSync('supabase/migrations/' + medicineMigration, 'utf8').replaceAll('\r\n', '\n')

// Share a single release between the SQL installer and all frontend deployments.
export function prepareMedicines() {
  const { records, ...meta } = JSON.parse(migration.split('$nmra$')[1])
  const fields =
    'rows reg generic brand form pack container manufacturer country agent registered schedule kind dossier flags'.split(
      ' ',
    )
  // Match the initial database backfill. Preserve these codes for future releases.
  const entries = records.map((r, index) => {
    assert.equal(r.length, fields.length)
    return {
      ...Object.fromEntries(fields.map((key, i) => [key, r[i]])),
      number: 'MED-' + String(index + 1).padStart(6, '0'),
    }
  })
  assert.equal(new Set(entries.flatMap((e) => e.rows)).size, meta.sourceRows)
  const data = JSON.stringify({ ...meta, entries })
  const path = 'src/nmra.generated.json'
  if (!existsSync(path) || readFileSync(path, 'utf8') !== data) writeFileSync(path, data)
  return meta.url
}

const totals = `select count(*) as entries, count(distinct reg_no) as registration_numbers,
  count(*) filter(where cardinality(flags)>0) as review_only
from clinic.nmra_medicine;`

// The dashboard checks each entire editor document against a ~1 MB limit.
// Part 1 creates only the private reference table. Stock changes activate
// atomically with part 2 after the migration's complete count checks.
export function medicineParts() {
  const [head, source, tail] = migration.split('$nmra$')
  const [schema, query] = head.split('with source as (select ')
  const [insert, finish] = tail.split('do $$begin')
  assert.ok(schema && query === '' && insert && finish)
  const { records, ...meta } = JSON.parse(source)
  const mid = Math.ceil(records.length / 2)
  function load(rows) {
    const json =
      JSON.stringify(meta).slice(0, -1) +
      ',"records":[\n' +
      rows.map((row) => JSON.stringify(row)).join(',\n') +
      '\n]}'
    const checksum = createHash('sha256').update(json).digest('hex')
    assert.ok(!json.includes('$nmra$') && !json.includes('$part$'))
    return `payload := replace($nmra$${json}$nmra$,chr(13),'');
    perform clinic.require(encode(sha256(convert_to(payload,'UTF8')),'hex')='${checksum}',
      'Incomplete medicine data. Copy the whole file again.');
    with source as (select payload${insert}`
  }
  const first = `-- Part 1 of 2. Run in a blank SQL Editor query. Then open 05-medicines-finish.sql separately.
do $part$
declare payload text;
begin
  perform clinic.require(to_regclass('clinic.item') is not null, 'Install the base clinic schema first.');
  lock table clinic.item in share update exclusive mode;
  if to_regclass('clinic.nmra_medicine') is null then
    ${schema}
    ${load(records.slice(0, mid))}
  end if;
end $part$;
select count(*) as entries, case when count(*)=${mid} then 'Run 05-medicines-finish.sql next'
  when count(*)=${records.length} then 'Already loaded. Run part 2 to verify.'
  else 'Unexpected count. Check the existing table.' end as next_step from clinic.nmra_medicine;
`
  const last = `-- Part 2 of 2. Run in a blank query after 04-medicines.sql. Safe to retry.
do $part$
declare payload text;
begin
  lock table clinic.item in share update exclusive mode;
  perform clinic.require(to_regclass('clinic.nmra_medicine') is not null, 'Run 04-medicines.sql first.');
  if to_regprocedure('clinic.receive_batch(uuid,jsonb,uuid)') is null then
    perform clinic.require((select count(*)=${mid} from clinic.nmra_medicine), 'Check the part 1 count.');
    ${load(records.slice(mid))}
    do $$begin${finish}
  end if;
  perform clinic.require((select count(*)=${records.length} and count(distinct reg_no)=6635
    and count(*) filter(where cardinality(flags)>0)=188 from clinic.nmra_medicine)
    and exists(select from pg_attribute where attrelid='clinic.item'::regclass and attname='nmra_id' and not attisdropped)
    and to_regprocedure('clinic.receive(uuid,jsonb,uuid)') is not null,'Check the medicine installation.');
end $part$;
${totals}
`
  for (const sql of [first, last])
    assert.ok(Buffer.byteLength(sql) < 850000, 'Split the register into smaller files')
  return [first, last]
}

export function writeMedicineParts(path = '.local/supabase') {
  const [first, last] = medicineParts()
  mkdirSync(path, { recursive: true })
  writeFileSync(path + '/04-medicines.sql', first)
  writeFileSync(path + '/05-medicines-finish.sql', last)
}

if (import.meta.main) {
  prepareMedicines()
  writeMedicineParts()
  console.log('Run .local/supabase/04-medicines.sql then 05-medicines-finish.sql in separate blank queries.')
}
