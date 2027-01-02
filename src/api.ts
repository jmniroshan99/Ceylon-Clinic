import { createContext, useState, useEffect } from 'react'
import { createClient } from '@supabase/supabase-js'
import { QueryClient, useQuery } from '@tanstack/react-query'
import type { Input } from './types'
declare const __LOCAL__: boolean
declare const __BUILD__: string
export class BusinessError extends Error {}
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
      const { data, error } = await supa.functions.invoke('staff', { body: { op, b, x } })
      if (error || !data) throw Error('Check your session and team setup.')
      if (data.error) throw new BusinessError(data.error)
      return data.data
    }
    const request = supa.rpc('clinic_rpc', { op, b, x })
    const { data, error } = await (signal ? request.abortSignal(signal) : request)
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
        : op === 'overview' || op === 'platform_stock'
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
      if (branch && b && branch !== b && op !== 'transfer') return false
      if (key === 'audit' || key === 'overview') return true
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
export const date = (value: string) =>
  localDate.format(new Date(value.length === 10 ? value + 'T00:00:00+05:30' : value))
export const time = (value: string) => clock.format(new Date(value))
export const money = (n: number) => currency.format(Number(n))
