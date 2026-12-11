import { useCallback, useEffect, useState } from 'react'
import { supabase, type EventRow, type Game, type Profile } from './lib'

/**
 * Live state for one event: the event row, who is in it, who is online
 * (Realtime Presence) and the caller's game for the current round.
 * Postgres changes trigger a refetch; a slow poll covers missed messages.
 */
export function useRoom(code: string, userId: string, track = true) {
  const [event, setEvent] = useState<EventRow | null>(null)
  const [missing, setMissing] = useState(false)
  const [people, setPeople] = useState<Profile[]>([])
  const [me, setMe] = useState<Profile | null | undefined>(undefined)
  const [game, setGame] = useState<Game | null>(null)
  const [voted, setVoted] = useState(false)
  const [online, setOnline] = useState<string[]>([])
  const eventId = event?.id

  const refresh = useCallback(async () => {
    const { data: ev } = await supabase.from('events').select('*').eq('code', code.toUpperCase()).maybeSingle()
    if (!ev) return setMissing(true)
    const [parts, mine, current] = await Promise.all([
      supabase.from('participants').select('profile:profiles(id,name,role,headline,roast,tags,avatar_url)')
        .eq('event_id', ev.id).order('joined_at'),
      supabase.from('profiles').select('id,name,role,headline,roast,tags,looking_for,avatar_url').eq('id', userId).maybeSingle(),
      supabase.from('games').select('*').eq('event_id', ev.id).eq('round', ev.round)
        .or(`a.eq.${userId},b.eq.${userId}`).maybeSingle(),
    ])
    let hasVoted = false
    if (current.data) {
      const { data } = await supabase.from('votes').select('game_id').eq('game_id', current.data.id).maybeSingle()
      hasVoted = Boolean(data)
    }
    setEvent(ev as EventRow)
    setPeople((parts.data ?? []).map((p) => p.profile as unknown as Profile).filter(Boolean))
    setMe((mine.data as Profile | null) ?? null)
    setGame((current.data as Game | null) ?? null)
    setVoted(hasVoted)
  }, [code, userId])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (!eventId) return
    const changed = () => { refresh() }
    const channel = supabase.channel(`room:${eventId}`, { config: { presence: { key: userId } } })
    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: `id=eq.${eventId}` }, changed)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'participants', filter: `event_id=eq.${eventId}` }, changed)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games', filter: `event_id=eq.${eventId}` }, changed)
      .on('presence', { event: 'sync' }, () => setOnline(Object.keys(channel.presenceState())))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && track) channel.track({ at: Date.now() })
      })
    return () => { supabase.removeChannel(channel) }
  }, [eventId, userId, track, refresh])

  return { event, missing, people, me, game, voted, online, refresh }
}
