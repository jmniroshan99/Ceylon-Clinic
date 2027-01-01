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
export async function rpc<T>(op: string, b: string | null = null, x: Input = {}): Promise<T> {
  if (op === 'session') x = { host: location.hostname, build: __BUILD__ }
  let value
  if (local) {
    const res = await fetch('/__pilot', {
      method: 'POST',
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
    const { data, error } = await supa.rpc('clinic_rpc', { op, b, x })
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
  return useQuery({ queryKey: [identity, scope, b, op, x], queryFn: () => rpc<T>(op, b, x), enabled })
}
let identity = '',
  scope = ''
export function partition(uid: string, branch: string) {
  identity = uid
  scope = branch
  client.clear()
}
export const day = (at = new Date()) => at.toLocaleDateString('sv-SE', { timeZone: 'Asia/Colombo' })
export const date = (value: string) =>
  new Date(value.length === 10 ? value + 'T00:00:00+05:30' : value).toLocaleDateString('en-GB', {
    timeZone: 'Asia/Colombo',
  })
export const time = (value: string) =>
  new Date(value).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Colombo',
    hour: '2-digit',
    minute: '2-digit',
  })
export const money = (n: number) =>
  Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
