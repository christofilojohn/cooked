# Cooked

**The job market is cooked either way. Let's at least make it fun.**

Coming soon: https://cooked-coming-soon.vercel.app

Cooked is a matching game for events. Researchers, job seekers and people hiring get roasted,
play two-minute co-op puzzles with strangers, and leave with a receipt of what their partners
noticed about them plus matches where both sides said yes.

## How it works

1. **Get roasted.** Paste your LinkedIn About or a portfolio link. An edge function reads it,
   writes your card (headline, tags, one affectionate roast) and embeds it for matching.
2. **Play a stranger.** Each round, Postgres pairs everyone with someone new. Each pair gets a
   generated puzzle where both players hold half the clues, so they have to talk.
3. **Vote privately.** After each game: "would you work with them?" and one kudos tag.
   A skip is never shown to anyone.
4. **The Reveal.** Everyone gets a seen card built from evidence (kudos and moments pulled from
   game chats), matches only where the yes was mutual, and joke awards on the big screen.
   Nobody leaves with zero: the matcher guarantees every participant at least one match.

## How it uses Supabase

| Feature | Use |
|---|---|
| Auth | Anonymous sign-in, so joining is one QR scan |
| Postgres + pgvector | Profile embeddings; pairing and matching are SQL functions |
| Row-level security | Votes visible only to the voter; contact details released only to matches; puzzle answers unreadable until the game ends |
| Realtime | Presence for the lobby, Postgres changes for game state, chat and the reveal |
| Edge Functions | `ingest` (card + roast + embedding), `start-round` (pairing + puzzle generation), `reveal` (moments, matches, seen cards) |
| Edge runtime AI | `gte-small` embeddings, no external embedding API |

The language model is OpenAI (`OPENAI_API_KEY`), with canned fallbacks for every call so the app
runs without a key. Web lookup of a participant's public work uses the
[Parallel](https://parallel.ai) Search API and is opt-in per person.

## Run it locally

Needs Docker, Node and pnpm.

```bash
pnpm dlx supabase start          # prints the API URL and anon key
cp supabase/functions/.env.example supabase/functions/.env   # add keys (optional)
pnpm dlx supabase functions serve --env-file supabase/functions/.env
```

```bash
cd web
cp .env.example .env.local       # paste the anon key
pnpm install && pnpm dev
```

Open the app, host an event, and join from a second browser profile or your phone.

To fill a room with demo players, or to run the end-to-end check:

```bash
node --env-file=.env.local scripts/bots.mjs CODE 5
node --env-file=.env.local scripts/smoke.mjs
```

## Layout

- `supabase/migrations` — schema, RLS, pairing, matching and awards
- `supabase/functions` — the three edge functions and shared helpers
- `web` — React + Vite client (player view, host controls, big-screen view)
- `soon` — the static coming-soon page

## Licence

MIT
