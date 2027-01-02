export async function call(db, name, op, b = null, x = {}, aal = 'aal2') {
  const client = await db.connect()
  try {
    await client.query('begin')
    await client.query(
      "select set_config('request.jwt.claims',jsonb_build_object('sub',id,'aal',$2::text)::text,true) from auth.users where email=$1",
      [name + '@example.invalid', aal],
    )
    await client.query('set local role authenticated')
    const result = await client.query('select public.clinic_rpc($1,$2,$3) as answer', [op, b, x])
    await client.query('commit')
    return result.rows[0].answer
  } catch (e) {
    await client.query('rollback')
    throw e
  } finally {
    client.release()
  }
}
