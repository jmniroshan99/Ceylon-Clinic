import pg from 'pg'
import { config } from './database.mjs'
import { writeFileSync } from 'node:fs'
const db = new pg.Client(config())
await db.connect()
const { rows } = await db.query(
  "select table_name,column_name,is_nullable,data_type from information_schema.columns where table_schema='clinic' order by table_name,ordinal_position",
)
let out = '// Generated from the applied PostgreSQL migrations by npm run types.\nexport interface Tables {\n'
for (const table of new Set(rows.map((r) => r.table_name))) {
  out += '  ' + table + ': {\n'
  for (const r of rows.filter((r) => r.table_name === table)) {
    const type =
      {
        boolean: 'boolean',
        integer: 'number',
        bigint: 'number',
        numeric: 'number',
        jsonb: 'unknown',
        ARRAY: 'string[]',
      }[r.data_type] || 'string'
    out += '    ' + r.column_name + ': ' + type + (r.is_nullable === 'YES' ? ' | null' : '') + '\n'
  }
  out += '  }\n'
}
writeFileSync('src/database.generated.ts', out + '}\n')
await db.end()
