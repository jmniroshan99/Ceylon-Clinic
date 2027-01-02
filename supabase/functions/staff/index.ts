import { createClient } from 'npm:@supabase/supabase-js@2'
import { provision } from '../_shared/provision.ts'

Deno.serve(async (req) => {
  const env = Deno.env.toObject()
  const origin = req.headers.get('origin') || ''
  if (
    !origin ||
    !env.ALLOWED_ORIGINS?.split(',')
      .map((s) => s.trim())
      .includes(origin)
  )
    return new Response(null, { status: 403 })
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  try {
    const authorization = req.headers.get('Authorization')
    if (req.method !== 'POST' || !authorization?.startsWith('Bearer ')) throw Error()
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const caller = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth,
      global: { headers: { Authorization: authorization } },
    })
    const identity = await caller.auth.getUser(authorization.slice(7))
    if (identity.error || !identity.data.user) throw Error()
    const answer = await provision(
      await req.json(),
      async (op, b, x) => {
        const { data, error } = await caller.rpc('clinic_rpc', { op, b, x })
        if (error || !data) throw Error()
        return data
      },
      async (email, recovery) => {
        const mailer = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth })
        const response = recovery
          ? await mailer.auth.resetPasswordForEmail(email)
          : await mailer.auth.admin.inviteUserByEmail(email)
        return !response.error
      },
    )
    return Response.json(answer, { headers })
  } catch {
    return Response.json({ error: 'Check your session and team setup.' }, { status: 400, headers })
  }
})
