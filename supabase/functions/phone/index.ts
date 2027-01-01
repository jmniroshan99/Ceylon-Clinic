import { createClient } from 'npm:@supabase/supabase-js@2'
import { phoneFlow } from '../_shared/phone.ts'
Deno.serve(async (req) => {
  const env = Deno.env.toObject()
  const origin = req.headers.get('origin') || ''
  if (!origin || !env.ALLOWED_ORIGINS?.split(',').includes(origin)) return new Response(null, { status: 403 })
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '')
    if (req.method !== 'POST' || !token) throw Error()
    const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    })
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token)
    if (!user || error) throw Error()
    const ip = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'shared'
    const answer = await phoneFlow(await req.json(), user.id, ip, env, async (args) => {
      const { data, error } = await db.rpc('phone_gate', args)
      return !error && data === true
    })
    return Response.json(answer, { headers })
  } catch {
    return Response.json({ error: 'Verification unavailable' }, { headers, status: 400 })
  }
})
