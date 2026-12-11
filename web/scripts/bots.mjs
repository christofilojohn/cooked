// Fill a room with bots for demos and UI testing. They join, chat, copy their
// partner's answers (or guess), and vote yes.
// Usage: node --env-file=.env.local scripts/bots.mjs CODE [count]
import { createClient } from '@supabase/supabase-js'

const [code, count = '3'] = process.argv.slice(2)
const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
const CAST = [
  ['Ada Park', 'researcher', 'Reinforcement learning for robotics. Python, sim-to-real, too many GPUs.'],
  ['Linus Okafor', 'seeker', 'Backend engineer. Rust, Postgres, infra. Open to work since the last reorg.'],
  ['Grace Lindqvist', 'hiring', 'Hiring ML engineers for a robotics startup. We are like a family.'],
  ['Alan Mehta', 'seeker', 'Frontend and design. React, TypeScript, product thinking.'],
  ['Mina Sato', 'researcher', 'NLP and LLM evaluation research. Benchmarks are my love language.'],
  ['Tomas Reyes', 'hiring', 'Engineering manager hiring data and backend people.'],
]
const LINES = ['Ok, reading my clues now.', 'Mine mentions a number. What does yours say?', 'Then I think it is the one you picked.', 'Agreed, locking it in.']
const KUDOS = ['cracked it', 'calm under chaos', 'asked the right question', 'made it fun', 'big brain', 'great explainer']

const bots = await Promise.all(CAST.slice(0, Number(count)).map(async ([name, role, about]) => {
  const db = createClient(url, key, { auth: { persistSession: false } })
  const { data } = await db.auth.signInAnonymously()
  await db.functions.invoke('ingest', { body: { name, role, about, contact: `${name.split(' ')[0].toLowerCase()}@example.com` } })
  const { error } = await db.rpc('join_event', { p_code: code })
  if (error) throw error
  console.log(`${name} joined ${code}`)
  return { db, id: data.user.id, name, said: {}, voted: new Set() }
}))

setInterval(async () => {
  for (const bot of bots) {
    const { data: games } = await bot.db.from('games').select('*').or(`a.eq.${bot.id},b.eq.${bot.id}`)
    for (const g of games ?? []) {
      const side = g.a === bot.id ? 'a' : 'b'
      const other = side === 'a' ? 'b' : 'a'
      if (g.status === 'live' && g.spec) {
        const said = (bot.said[g.id] ??= 0)
        if (g.b && said < LINES.length) {
          bot.said[g.id]++
          await bot.db.from('messages').insert({ game_id: g.id, sender: bot.id, body: LINES[said] })
        }
        for (let q = 0; q < g.spec.questions.length; q++) {
          const theirs = g.answers[q]?.[other]
          const mine = g.answers[q]?.[side]
          const want = theirs ?? mine ?? (said >= 2 ? Math.floor(Math.random() * 4) : undefined)
          if (want !== undefined && want !== mine) await bot.db.rpc('lock_answer', { p_game: g.id, p_q: q, p_choice: want })
        }
      } else if (g.status === 'done' && g.b && !bot.voted.has(g.id)) {
        bot.voted.add(g.id)
        await bot.db.rpc('cast_vote', { p_game: g.id, p_would_work: true, p_kudos: KUDOS[Math.floor(Math.random() * KUDOS.length)] })
      }
    }
  }
}, 2500)
