// End-to-end smoke test against a running Supabase stack: five anonymous
// users join an event, play one round, vote, and the host reveals.
// Usage: node --env-file=.env.local scripts/smoke.mjs
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`)
  if (!ok) process.exitCode = 1
}
const must = ({ data, error }, label) => {
  if (error) { check(label, false, error.message); throw error }
  return data
}

async function player(name, role, about) {
  const db = createClient(url, key, { auth: { persistSession: false } })
  const { data } = await db.auth.signInAnonymously()
  must(await db.functions.invoke('ingest', { body: { name, role, about, contact: `${name.toLowerCase()}@example.com` } }), `ingest ${name}`)
  return { db, id: data.user.id, name }
}

const people = await Promise.all([
  player('Ada', 'researcher', 'I do reinforcement learning research in robotics, mostly Python.'),
  player('Linus', 'seeker', 'Backend engineer. Rust, Postgres, infra. Open to work.'),
  player('Grace', 'hiring', 'Hiring ML engineers for a robotics startup. Python and RL.'),
  player('Alan', 'seeker', 'Frontend and design. React, TypeScript, product thinking.'),
  player('Odd', 'researcher', 'NLP and LLM evaluation research.'),
])
const [host] = people
const card = must(await host.db.from('profiles').select('headline,roast,tags,embedding').eq('id', host.id).single(), 'read card')
check('card has roast and tags', Boolean(card.roast) && card.tags.length > 0, card.roast)
check('card has an embedding', Boolean(card.embedding))

const event = must(await host.db.rpc('create_event', { p_name: 'Smoke Test' }), 'create_event')
for (const p of people) must(await p.db.rpc('join_event', { p_code: event.code }), `join ${p.name}`)

const denied = await people[1].db.functions.invoke('start-round', { body: { event_id: event.id } })
check('non-host cannot start a round', Boolean(denied.error))

must(await host.db.functions.invoke('start-round', { body: { event_id: event.id } }), 'start-round')
const all = must(await host.db.from('games').select('*').eq('event_id', event.id), 'host reads games')
check('5 players make 3 games (one solo)', all.length === 3 && all.filter((g) => !g.b).length === 1)
check('games are live with a spec', all.every((g) => g.status === 'live' && g.spec?.questions?.length === 3))
check('answers are not in the spec', all.every((g) => g.spec.questions.every((q) => q.answer === undefined)))

const secrets = await host.db.from('game_secrets').select('*')
check('players cannot read solutions', (secrets.data ?? []).length === 0)

for (const g of all.filter((g) => g.b)) {
  const a = people.find((p) => p.id === g.a)
  const b = people.find((p) => p.id === g.b)
  const outsider = people.find((p) => p.id !== g.a && p.id !== g.b && p.id !== host.id)
  if (outsider) {
    const peek = await outsider.db.from('games').select('id').eq('id', g.id)
    check(`${outsider.name} cannot see ${a.name}/${b.name}'s game`, (peek.data ?? []).length === 0)
  }
  must(await a.db.from('messages').insert({ game_id: g.id, sender: a.id, body: 'My clue says standup ended late. What do you have?' }), 'chat a')
  must(await b.db.from('messages').insert({ game_id: g.id, sender: b.id, body: 'Mine has the time. So the answer is the third option.' }), 'chat b')
  const spoof = await a.db.from('messages').insert({ game_id: g.id, sender: b.id, body: 'spoofed' })
  check('cannot send chat as someone else', Boolean(spoof.error))
  // One player answers everything first: the game must stay live until the other agrees.
  for (let q = 0; q < 3; q++) must(await a.db.rpc('lock_answer', { p_game: g.id, p_q: q, p_choice: 1 }), 'lock a')
  const waiting = must(await a.db.from('games').select('status').eq('id', g.id).single(), 'read game')
  check('game stays live until both have answered', waiting.status === 'live')
  for (let q = 0; q < 3; q++) must(await b.db.rpc('lock_answer', { p_game: g.id, p_q: q, p_choice: 1 }), 'lock b')
  const done = must(await a.db.from('games').select('status,score,solution').eq('id', g.id).single(), 'read game')
  check('game finishes when both agree on everything', done.status === 'done' && Array.isArray(done.solution), `score ${done.score}/3`)
  // First pair: mutual yes. Second pair: one skip.
  const first = g.id === all.filter((x) => x.b)[0].id
  must(await a.db.rpc('cast_vote', { p_game: g.id, p_would_work: true, p_kudos: 'cracked it' }), 'vote a')
  must(await b.db.rpc('cast_vote', { p_game: g.id, p_would_work: first, p_kudos: 'calm under chaos' }), 'vote b')
  const seen = await a.db.from('votes').select('*').eq('game_id', g.id)
  check("a voter only sees their own vote", (seen.data ?? []).length === 1)
}

must(await host.db.functions.invoke('reveal', { body: { event_id: event.id } }), 'reveal')
let everyone = true
for (const p of people) {
  const matches = must(await p.db.rpc('my_matches', { p_event: event.id }), `matches ${p.name}`)
  const seen = must(await p.db.from('seen_cards').select('summary,kudos').eq('event_id', event.id).eq('user_id', p.id).single(), 'seen card')
  console.log(`      ${p.name}: ${matches.map((m) => `${m.name} (${m.kind})`).join(', ') || 'nobody'} | ${seen.summary}`)
  if (matches.length === 0 || !seen.summary) everyone = false
}
check('everyone has a match and a seen card', everyone)
const awards = must(await host.db.from('awards').select('title').eq('event_id', event.id), 'awards')
check('awards were handed out', awards.length > 0, awards.map((a) => a.title).join(', '))
console.log(`\nEvent code: ${event.code}`)
