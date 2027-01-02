import { createClient } from 'npm:@supabase/supabase-js@2'
import { provision } from '../_shared/provision.ts'

Deno.serve(async (req) => {
  const env = Deno.env.toObject()
  const origin = req.headers.get('origin') || ''
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim())
  const dev = ['http://127.0.0.1:5174', 'http://localhost:5174'].includes(origin)
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
  if (!origin || (!dev && !allowed.includes(origin))) {
    return Response.json(
      { error: 'Origin not configured' },
      { status: 403, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } },
    )
  }
  if (req.method === 'GET') return Response.json({ version: 2 }, { headers })
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  try {
    const authorization = req.headers.get('Authorization')
    if (req.method !== 'POST' || !authorization?.startsWith('Bearer '))
      return Response.json({ error: 'Sign in again' }, { status: 401, headers })
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const caller = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth,
      global: { headers: { Authorization: authorization } },
    })
    const identity = await caller.auth.getUser(authorization.slice(7))
    if (identity.error || !identity.data.user)
      return Response.json({ error: 'Sign in again' }, { status: 401, headers })
    const mailer = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth })
    const answer = await provision(
      await req.json(),
      async (op, b, x) => {
        const { data, error } = await caller.rpc('clinic_rpc', { op, b, x })
        if (error || !data) throw Error()
        return data
      },
      async (email, recovery) => {
        const response = recovery
          ? await mailer.auth.resetPasswordForEmail(email)
          : await mailer.auth.admin.inviteUserByEmail(email)
        return !response.error
      },
      async (alias) => {
        const result = await mailer.auth.admin.generateLink({ type: 'invite', email: alias })
        if (
          result.error ||
          result.data.user.email !== alias ||
          result.data.properties.verification_type !== 'invite'
        )
          return
        return result.data.properties.email_otp
      },
    )
    return Response.json(answer, { headers })
  } catch {
    return Response.json(
      { error: 'Unable to confirm staff setup. Refresh the directory before retrying.' },
      { status: 400, headers },
    )
  }
})
