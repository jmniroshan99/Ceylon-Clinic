import { loadEnv } from 'vite'

export function projectSettings(env) {
  const url = (env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
  const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
  if (!url || !key)
    throw Error(
      'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local or the build environment.',
    )
  if (
    !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
    !/^http:\/\/(127\.0\.0\.1|localhost):54321$/.test(url)
  ) {
    throw Error('Copy the Project URL from Connect, without /rest/v1 or a dashboard path.')
  }
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw Error('Use only a public sb_publishable_ key. Keep all privileged keys out of VITE variables.')
  }
  return { url, key }
}

export async function checkProject(env, http = fetch) {
  const { url, key } = projectSettings(env)
  const response = await http(url + '/rest/v1/rpc/centre_info', {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: '', hostname: '' }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => {
    throw Error('Cannot reach the Supabase API. Check the project URL, network and project status.')
  })
  if (response.status === 401 || response.status === 403)
    throw Error('Check that the publishable key belongs to this project and public RPC access is configured.')
  if (response.status === 404)
    throw Error(
      'centre_info was not found. Check the project and install the schema or wait for the API schema cache to refresh.',
    )
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw Error('Unexpected response from the public Supabase endpoint. HTTP ' + response.status)
  }
  await response.json().catch(() => {
    throw Error('Expected a JSON response from Supabase.')
  })
}

if (import.meta.main) {
  try {
    await checkProject(loadEnv('development', process.cwd(), 'VITE_'))
    console.log(
      'Supabase public connection and centre_info RPC verified. Sign in to check the account and MFA.',
    )
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
