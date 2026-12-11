import { createClient, type User } from '@supabase/supabase-js'

// The placeholders keep the landing page rendering when no backend is configured.
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321',
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'missing-anon-key',
)

export type Profile = {
  id: string
  name: string
  role: 'seeker' | 'researcher' | 'hiring'
  headline: string | null
  roast: string | null
  tags: string[]
  looking_for?: string | null
  avatar_url?: string | null
}
export type EventRow = {
  id: string
  code: string
  name: string
  host: string
  status: 'lobby' | 'playing' | 'reveal'
  round: number
  is_demo: boolean
}
export type Spec = {
  title: string
  premise: string
  clues_a: string[]
  clues_b: string[]
  questions: { q: string; options: string[] }[]
}
export type Game = {
  id: string
  event_id: string
  round: number
  a: string
  b: string | null
  spec: Spec | null
  answers: Record<string, { a?: number; b?: number }>
  solution: number[] | null
  score: number | null
  status: 'pending' | 'live' | 'done'
  ends_at: string | null
}
export type Match = {
  match_id: string
  kind: 'mutual' | 'wildcard'
  reason: string
  name: string
  headline: string | null
  roast: string | null
  tags: string[]
  contact: string | null
}
export type SeenCard = { user_id: string; summary: string | null; kudos: Record<string, number>; moments: string[] }
export type Award = { title: string; user_id: string; detail: string | null }

export const KUDOS = [
  'cracked it',
  'calm under chaos',
  'asked the right question',
  'made it fun',
  'big brain',
  'great explainer',
]

export const ROLE_LABEL: Record<Profile['role'], string> = {
  seeker: 'Job seeker',
  researcher: 'Researcher',
  hiring: 'Hiring',
}

/** Everyone gets an anonymous Supabase session, so joining is one tap from a QR code. */
export async function ensureUser(): Promise<User> {
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session.user
  const res = await supabase.auth.signInAnonymously()
  if (res.error || !res.data.user) throw res.error ?? new Error('could not sign in')
  return res.data.user
}

/** Invoke an edge function and surface its error message. */
export async function call<T = unknown>(fn: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body })
  if (error) {
    let message = error.message
    try {
      const detail = await (error as { context?: Response }).context?.json()
      if (detail?.error) message = detail.error
    } catch {
      /* keep the generic message */
    }
    throw new Error(message)
  }
  return data as T
}

/** Whether LinkedIn sign-in is configured on the project (public auth settings). */
export async function linkedinEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    })
    return Boolean((await res.json()).external?.linkedin_oidc)
  } catch {
    return false
  }
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
}

/** Stable hue per person, so avatars keep their colour everywhere. */
export function hue(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}
