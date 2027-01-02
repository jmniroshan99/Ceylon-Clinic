import { createContext, useState, useEffect } from 'react'
import { createClient } from '@supabase/supabase-js'
import { QueryClient, useQuery } from '@tanstack/react-query'
import { staffService, staffSetup, expiredSession } from './staffLogin'
import type { Input } from './types'
declare const __LOCAL__: boolean
declare const __BUILD__: string
export class BusinessError extends Error {}
// Do not pass database details, request bodies or tokens to the login screen.
export class WorkspaceError extends Error {
  readonly reference: string
  constructor(stage: 'claim' | 'session', status: number, code: string) {
    super(
      status === 401
        ? expiredSession
        : status === 429
          ? 'Too many attempts. Wait a minute and try again.'
          : status === 403 || code === '42501'
            ? 'Workspace access was denied. Contact the platform owner.'
            : status === 404 || code === 'PGRST202'
              ? 'The workspace service is missing. Ask the owner to check the database setup.'
              : status === 0
                ? 'Cannot reach the workspace. Check your connection and retry.'
                : 'The workspace could not load. Retry or give this reference to the platform owner.',
    )
    this.reference = [stage, status || 'network', /^(PGRST\d{3}|[0-9A-Z]{5})$/.test(code) ? code : '']
      .filter(Boolean)
      .join(' / ')
  }
}
export const local = __LOCAL__
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 10000, gcTime: 0 } },
})
const url = import.meta.env.VITE_SUPABASE_URL
export const supa =
  !local && url && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
    ? createClient(url, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: false, detectSessionInUrl: false },
      })
    : null
let token = ''
export async function rpc<T>(
  op: string,
  b: string | null = null,
  x: Input = {},
  signal?: AbortSignal,
): Promise<T> {
  if (op === 'session') x = { host: location.hostname, build: __BUILD__ }
  let value
  if (local) {
    if (op === 'staff' && x.method === 'temporary')
      throw new BusinessError('Temporary passwords are only available on the connected app.')
    const res = await fetch('/__pilot', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, b, x, token }),
    })
    value = await res.json()
    if (op === 'login') token = value.data
  } else {
    if (!supa) throw Error('Configure Supabase to sign in')
    if (op === 'public' || op === 'queue') {
      const { data } = await supa.rpc(op === 'public' ? 'centre_info' : 'waiting_room', x)
      return data
    }
    if (op === 'create' || (op === 'staff' && ['add', 'resend', 'recover'].includes(String(x.action)))) {
      const status = await staffService(url)
      if (status === 'origin')
        throw new BusinessError('This site is missing from ALLOWED_ORIGINS. Contact the platform owner.')
      if (status === 'offline')
        throw new BusinessError('Cannot reach the staff function. Check your connection and site origin.')
      if (status !== 'ready' && x.method === 'temporary') throw new BusinessError(staffSetup)
      if (status === 'missing') {
        // A missing deployment is confirmed by a read, before any write.
        // Never replay a submission after a timeout or an ambiguous failure.
        if (op === 'staff' && x.action !== 'add')
          throw new BusinessError('Email delivery needs Install Staff.bat. Contact the platform owner.')
        const result = await supa.rpc('clinic_rpc', { op, b, x })
        if (result.error || !result.data) throw Error('Session or connection unavailable')
        if (result.data.error) throw new BusinessError(result.data.error)
        const { recipient, delivery, ...saved } = result.data.data
        return { ...saved, delivery: delivery === 'invite' ? 'pending-setup' : delivery } as T
      }
      const auth = supa.auth
      const current = await auth.getSession()
      if (!current.data.session) throw new BusinessError(expiredSession)
      const send = (access: string) =>
        supa!.functions.invoke('staff', {
          headers: { Authorization: 'Bearer ' + access },
          body: { op, b, x },
        })
      let response = await send(current.data.session.access_token)
      // A 401 is emitted before the membership write.
      if (response.error?.context?.status === 401) {
        const refreshed = await auth.refreshSession()
        if (!refreshed.data.session || refreshed.data.session.user.id !== current.data.session.user.id)
          throw new BusinessError(expiredSession)
        response = await send(refreshed.data.session.access_token)
      }
      if (response.error || !response.data) {
        const code = response.error?.context?.status
        throw new BusinessError(
          code === 401
            ? expiredSession
            : code === 403
              ? 'This site is missing from ALLOWED_ORIGINS. Contact the platform owner.'
              : 'Unable to confirm staff setup. Refresh the directory before retrying.',
        )
      }
      if (response.data.error) throw new BusinessError(response.data.error)
      return response.data.data
    }
    const stage = op === 'session' ? 'session' : op === 'staff' && x.action === 'claim' ? 'claim' : null
    const send = () => {
      const request = supa.rpc('clinic_rpc', { op, b, x })
      return signal ? request.abortSignal(signal) : request
    }
    let response = await send()
    if (stage && response.status === 401 && !signal?.aborted) {
      // A rejected JWT never reached the RPC. Refresh once using the signed-in session.
      const refreshed = await supa.auth.refreshSession()
      if (refreshed.data.session) response = await send()
    }
    if (stage === 'session' && [0, 502, 503, 504].includes(response.status) && !signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      if (!signal?.aborted) response = await send()
    }
    const { data, error, status } = response
    if (stage && (error || !data)) throw new WorkspaceError(stage, status, error?.code || '')
    if (error) throw Error('Session or connection unavailable')
    value = data
  }
  if (value.error) {
    if (value.request) throw new BusinessError(value.error)
    throw Error(value.error)
  }
  return value.data
}
export function useData<T>(op: string, b: string | null, x: Input = {}, enabled = true) {
  const immutable = x.view === 'register'
  const cached = immutable
    ? 1800000
    : op === 'report'
      ? 120000
      : op === 'billing_policy'
        ? 300000
        : op === 'overview' || op === 'platform_stock' || (op === 'audit' && x.view)
          ? 30000
          : op === 'stock' && !x.receipts
            ? 15000
            : 0
  return useQuery({
    queryKey: [identity, scope, b, op, x],
    enabled,
    staleTime: cached,
    gcTime: cached ? Math.max(60000, cached) : 0,
    queryFn: ({ signal }) => rpc<T>(op, b, x, AbortSignal.any([signal, AbortSignal.timeout(30000)])),
  })
}
export const CatalogueBranch = createContext<string | null>(null)
export function useDebounced(value: string, ms = 230) {
  const [text, set] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => set(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return value ? text : ''
}
export function invalidateAfter(op: string, b: string | null) {
  const access = [
    'settings',
    'permissions',
    'staff',
    'till_settings',
    'status',
    'plan',
    'create',
    'site',
    'catalogue',
    'appoint',
  ].includes(op)
  const drafts = [
    'request_item',
    'finish_request',
    'hold_bill',
    'cancel_bill',
    'new_buyer',
    'credit_limit',
    'shift',
    'close',
  ].includes(op)
  const visits = [
    'profile',
    'schedule',
    'sign',
    'release',
    'book',
    'visit',
    'visit_details',
    'register',
    'link',
  ].includes(op)
  return client.invalidateQueries({
    predicate: ({ queryKey: [, , branch, key, args] }) => {
      const input = args as Input
      if (input?.view === 'register') return false
      if (branch && b && branch !== b && op !== 'transfer' && op !== 'retail') return false
      if (key === 'retail' || key === 'audit' || key === 'overview') return true
      if (op === 'staff' || op === 'permissions' || op === 'appoint')
        return ['staff', 'billing_policy', 'stock', 'care', 'report'].includes(String(key))
      if (access) return true
      if (drafts) return key === 'stock' && input?.view !== 'metrics'
      if (visits) return ['care', 'report', 'stock'].includes(String(key))
      if (key === 'care')
        return [
          'checkout',
          'approve',
          'handover',
          'reverse',
          'decide_cash',
          'receive',
          'product',
          'recall',
          'document',
          'service',
        ].includes(op)
      return ['stock', 'platform_stock', 'report'].includes(String(key))
    },
  })
}
let identity = '',
  scope = ''
export function partition(uid: string, branch: string) {
  identity = uid
  scope = branch
  client.clear()
}
const zone = { timeZone: 'Asia/Colombo' }
const iso = new Intl.DateTimeFormat('sv-SE', zone)
const localDate = new Intl.DateTimeFormat('en-GB', zone)
const clock = new Intl.DateTimeFormat('en-GB', { ...zone, hour: '2-digit', minute: '2-digit' })
const currency = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const day = (at = new Date()) => iso.format(at)
export const date = (value: string | null) =>
  !value ? '—' : localDate.format(new Date(value.length === 10 ? value + 'T00:00:00+05:30' : value))
export const time = (value: string) => clock.format(new Date(value))
export const money = (n: number) => currency.format(Number(n))
