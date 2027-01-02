import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
export const retailMigration = '20270101002200_retail.sql'
export const schema = () => readFileSync('supabase/migrations/' + retailMigration, 'utf8')
const version = '2027-01-02.2'
const digest = (s) => createHash('sha256').update(s).digest('hex')
const aliases = {
  'Manual wheelchair': 'wheel chair රෝද පුටුව சக்கர நாற்காலி',
  'Blood glucose meter': 'glucometer සීනි මීටරය சர்க்கரை அளவுகோல்',
  'Glucose test strips': 'sugar strips',
  'Upper arm blood pressure monitor': 'bp pressure meter රුධිර පීඩනය இரத்த அழுத்தம்',
  'Baby nappies': 'diapers බබාගේ නැපි குழந்தை நாப்கின்',
  'Digital thermometer': 'උෂ්ණත්වමානය வெப்பமானி',
  'Adult diapers': 'incontinence වැඩිහිටි ඩයපර් முதியோர் டயப்பர்',
  'Walking frame': 'walker',
  'Adhesive plasters': 'band aid',
  Nebuliser: 'nebulizer',
  'Pill organiser': 'pill box',
  'Blood pressure check': 'BP check',
}
export function entries() {
  const records = readFileSync('catalogue/nmra-2027-01.jsonl', 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  for (const line of readFileSync('catalogue/templates.txt', 'utf8').trim().split(/\r?\n/)) {
    const [category, family, names] = line.split('|')
    for (const label of names.split(','))
      records.push({
        code: 'TPL-' + label.toUpperCase().replace(/[^A-Z0-9]+/g, '-'),
        category,
        family,
        label,
        unit:
          category === 'SRV'
            ? 'Service'
            : /nappies|diapers|wipes|gloves|strips|pads|masks|pants/i.test(label)
              ? 'Packet'
              : 'Piece',
        source: 'Template',
        attrs: aliases[label] ? { aliases: aliases[label] } : {},
      })
  }
  const keys = new Set()
  return records.map((row) => {
    if (
      keys.has(row.code) ||
      !/^([A-Z0-9_.-]{3,64})$/.test(row.code) ||
      row.label.length > 220 ||
      !row.label.trim() ||
      row.attrs.gtin ||
      row.price ||
      row.qty
    )
      throw Error('Review ' + row.code)
    keys.add(row.code)
    return { ...row, fingerprint: digest(JSON.stringify(row)) }
  })
}
export function parts(records = entries()) {
  const chunks = []
  for (let i = 0; i < records.length; i += 250) {
    const data = records.slice(i, i + 250),
      text = JSON.stringify(data),
      hash = digest(text),
      part = chunks.length + 1
    if (text.includes('$records$') || text.includes('$seed$')) throw Error('Reserved delimiter')
    const sql = `-- Retail references only. Change preview to true to examine without importing.
do $seed$
declare payload text:=$records$${text}$records$;
 v text:='${version}'; n int:=${part}; checksum_value text:='${hash}'; preview boolean:=false;
 added int; changed int; skipped int; conflicts int;
begin
 perform pg_advisory_xact_lock(20270101002200);
 perform clinic.require(encode(sha256(convert_to(payload,'UTF8')),'hex')=checksum_value,'Corrupt part');
 perform clinic.require(not exists(select from clinic.retail_import where version=v and part=n and checksum<>checksum_value),'Version conflict');
 perform clinic.require(jsonb_array_length(payload::jsonb)=${data.length},'Incomplete part');
 perform clinic.require(n=1 or exists(select from clinic.retail_import where version=v and part=n-1),'Run the previous part first');
 with candidates as (select a->>'code' code,a->>'fingerprint' fingerprint,a from jsonb_array_elements(payload::jsonb) a)
 select count(*) filter(where r.code is null),count(*) filter(where r.fingerprint=c.fingerprint),
 count(*) filter(where r.fingerprint<>c.fingerprint),count(*) filter(where a->'attrs'->>'conflict'='true')
 into added,skipped,changed,conflicts from candidates c left join clinic.retail_ref r using(code);
 raise notice 'New %, unchanged %, changed for review %, duplicate sources %',added,skipped,changed,conflicts;
 if preview or exists(select from clinic.retail_import where version=v and part=n) then return;end if;
 insert into clinic.retail_conflict select v,r.code,a from jsonb_array_elements(payload::jsonb) a
 join clinic.retail_ref r on r.code=a->>'code' where r.fingerprint<>a->>'fingerprint';
 update clinic.retail_ref set review='Held' where code in(select code from clinic.retail_conflict where version=v);
 insert into clinic.retail_ref(code,category,family,label,unit,source,page,attrs,keywords,release,fingerprint)
 select a->>'code',a->>'category',a->>'family',a->>'label',a->>'unit',a->>'source',(a->>'page')::int,a->'attrs',
 lower(concat_ws(' ',a->>'code',a->>'family',a->>'label',a->'attrs'->>'manufacturer',a->'attrs'->>'registration',a->'attrs'->>'brand',
 a->'attrs'->>'compatible',a->'attrs'->>'aliases')),v,a->>'fingerprint'
 from jsonb_array_elements(payload::jsonb) a on conflict(code) do nothing;
 insert into clinic.retail_import(version,part,checksum,rows) values(v,n,checksum_value,${data.length});
 insert into clinic.event(role,action,result,fields) values('Database','Retail import','ok',array[v,n::text,added::text,changed::text]);
end $seed$;
select version,part,rows,checksum from clinic.retail_import where version='${version}' and part=${part};\n`
    if (Buffer.byteLength(sql) > 450000) throw Error('Reduce chunk size')
    chunks.push(sql)
  }
  return chunks
}
export function preview(records = entries()) {
  const planned = records.map((r) => [r.code, r.fingerprint, !!r.attrs.conflict])
  const rejected = readFileSync('catalogue/excluded.csv', 'utf8').trim().split(/\r?\n/).length - 1
  const sql = `-- Read-only comparison. Missing and changed rows require manual review.
with proposed as (select a->>0 code,a->>1 fingerprint,(a->>2)::boolean duplicate
 from jsonb_array_elements($keys$${JSON.stringify(planned)}$keys$::jsonb) a),
delta as (select code,p.duplicate,case when p.code is null then 'Missing from next snapshot'
 when r.code is null then 'Insert' when r.fingerprint=p.fingerprint then 'Skip' else 'Change held for review' end decision
 from proposed p full join clinic.retail_ref r using(code))
select decision,count(*) rows,count(*) filter(where duplicate) duplicate_flags,
 array_agg(code order by code) filter(where duplicate or decision in ('Missing from next snapshot','Change held for review')) review_codes
 from delta group by decision union all select 'Excluded before import',${rejected},0,null;\n`
  if (Buffer.byteLength(sql) > 450000) throw Error('Split the comparison before publishing')
  return sql
}
export function verify() {
  return `-- Read only. All checks should be true for the supplied snapshot.
 select (select count(*)=6647 from clinic.nmra_medicine) medicines_preserved,
 (select sum(rows)=${entries().length} from clinic.retail_import where version='${version}') parts_loaded,
 (select count(*)=${entries().length} from clinic.retail_ref where code=any(array[${entries()
   .map((r) => "'" + r.code + "'")
   .join(',')}])) references_present,
 (select count(*)=${parts().length} and bool_and(checksum=expected[part]) from clinic.retail_import cross join (select array[${parts()
   .map((sql) => "'" + sql.match(/checksum_value text:='([a-f0-9]+)'/)[1] + "'")
   .join(',')}] expected) t where version='${version}') checksums_match,
 not exists(select from clinic.batch a join clinic.item i on i.branch=a.branch and i.id=a.item where (a.expiry is null)<>i.undated) expiry_valid,
 not exists(select from pg_tables where schemaname='clinic' and tablename like 'retail_%' and not rowsecurity) private_tables,
 not has_function_privilege('authenticated','clinic.retail(uuid,jsonb,text,uuid)','execute') and
 not has_function_privilege('anon','clinic.retail(uuid,jsonb,text,uuid)','execute') gateway_only,
 not exists(select from clinic.retail_conflict) no_changed_rows;\n`
}
export function prepareRetail(dir = '.local/supabase') {
  mkdirSync(dir, { recursive: true })
  const records = entries(),
    chunks = parts(records)
  writeFileSync(dir + '/19-00-retail.sql', schema())
  chunks.forEach((sql, i) =>
    writeFileSync(dir + '/19-' + String(i + 1).padStart(2, '0') + '-references.sql', sql),
  )
  writeFileSync(dir + '/19-preview.sql', preview(records))
  writeFileSync(dir + '/19-verify.sql', verify())
  console.log(records.length, 'references in', chunks.length, 'parts')
}
if (import.meta.main) prepareRetail()
