import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const migration = readFileSync('supabase/migrations/20270101001000_nmra.sql', 'utf8')

// Share a single release between the SQL installer and all frontend deployments.
export function prepareMedicines() {
  const { records, ...meta } = JSON.parse(migration.split('$nmra$')[1])
  const fields =
    'rows reg generic brand form pack container manufacturer country agent registered schedule kind dossier flags'.split(
      ' ',
    )
  const entries = records.map((r) => {
    assert.equal(r.length, fields.length)
    return Object.fromEntries(fields.map((key, i) => [key, r[i]]))
  })
  assert.equal(new Set(entries.flatMap((e) => e.rows)).size, meta.sourceRows)
  const data = JSON.stringify({ ...meta, entries })
  const path = 'src/nmra.generated.json'
  if (!existsSync(path) || readFileSync(path, 'utf8') !== data) writeFileSync(path, data)
}

export const upgrade = `begin;
${migration}
commit;
select count(*) as entries, count(distinct reg_no) as registration_numbers,
  count(*) filter(where cardinality(flags)>0) as review_only
from clinic.nmra_medicine;
`

if (import.meta.main) {
  prepareMedicines()
  mkdirSync('.local/supabase', { recursive: true })
  writeFileSync('.local/supabase/04-medicines.sql', upgrade)
  console.log('Prepared .local/supabase/04-medicines.sql for existing projects')
}
