// Demo mode. "create" opens a private room for the caller; "tick" is called by
// the caller's browser every couple of seconds and advances the bot players:
// they join one by one, share their clues in chat, agree on answers and vote.
// Everything is deterministic, so the demo works with no model key at all.
import { admin, caller, cors, embed, json } from "../_shared/util.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const CAST = [
  { key: "ada", name: "Ada Park", role: "researcher", headline: "Teaches robots to fall over more gracefully",
    roast: "Three years into a five-year plan that Reviewer 2 has concerns about.", tags: ["rl", "robotics", "python", "research"] },
  { key: "linus", name: "Linus Okafor", role: "seeker", headline: "Backend engineer who reads query plans for fun",
    roast: "Open to work, open to feedback, open to literally anything at this point.", tags: ["rust", "postgres", "infra", "backend"] },
  { key: "grace", name: "Grace Lindqvist", role: "hiring", headline: "Hiring ML engineers for a robotics startup",
    roast: "Says the team is like a family, which explains the budget.", tags: ["ml", "robotics", "python", "startups"] },
  { key: "alan", name: "Alan Mehta", role: "seeker", headline: "Frontend engineer with opinions about spacing",
    roast: "Has tailored the same CV to 140 roles and is one cover letter away from farming.", tags: ["react", "typescript", "design", "frontend"] },
  { key: "mina", name: "Mina Sato", role: "researcher", headline: "Evaluates language models so you don't have to trust them",
    roast: "Published in venues you have heard of, cited by people they have met.", tags: ["nlp", "llm", "research", "data"] },
];
const KUDOS = ["cracked it", "calm under chaos", "asked the right question", "made it fun", "big brain", "great explainer"];
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** The bot cast is created once and reused by every demo room. */
async function ensureBots(db: SupabaseClient): Promise<{ id: string; name: string }[]> {
  const load = async () => {
    const { data } = await db.from("profiles").select("id, name").eq("is_bot", true).order("created_at");
    const byName = new Map<string, { id: string; name: string }>();
    for (const p of data ?? []) if (!byName.has(p.name)) byName.set(p.name, p);
    return byName;
  };
  let bots = await load();
  for (const c of CAST) {
    if (bots.has(c.name)) continue;
    const { data, error } = await db.auth.admin.createUser({
      email: `bot-${c.key}-${crypto.randomUUID().slice(0, 8)}@example.com`,
      email_confirm: true,
    });
    if (error || !data.user) continue;
    const embedding = await embed([c.headline, c.tags.join(", ")].join("\n"));
    await db.from("profiles").insert({
      id: data.user.id, name: c.name, role: c.role, headline: c.headline, roast: c.roast, tags: c.tags,
      is_bot: true, embedding: embedding ? JSON.stringify(embedding) : null,
    });
    await db.from("profile_private").insert({ id: data.user.id, contact: `${c.key}@example.com` });
  }
  bots = await load();
  return CAST.map((c) => bots.get(c.name)).filter((b): b is { id: string; name: string } => Boolean(b));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { client, user } = await caller(req);
  if (!user) return json({ error: "sign in first" }, 401);
  const { action, event_id, autopilot } = await req.json().catch(() => ({}));
  const db = admin();

  if (action === "create") {
    const { data: event, error } = await client.rpc("create_event", { p_name: "Demo Night" });
    if (error) return json({ error: error.message }, 400);
    await db.from("events").update({ is_demo: true }).eq("id", event.id);
    await ensureBots(db);
    return json({ code: event.code });
  }

  const { data: event } = await db.from("events").select("*").eq("id", event_id).single();
  if (!event?.is_demo || event.host !== user.id) return json({ error: "not your demo" }, 403);
  if (event.status === "reveal") return json({ ok: true });

  const bots = await ensureBots(db);
  const botIds = new Set(bots.map((b) => b.id));
  const nameOf = new Map(bots.map((b) => [b.id, b.name.split(" ")[0]]));

  // Bots walk into the lobby one per tick, so the room visibly fills up.
  const { data: parts } = await db.from("participants").select("user_id").eq("event_id", event.id);
  const here = new Set((parts ?? []).map((p) => p.user_id));
  const next = bots.find((b) => !here.has(b.id));
  if (next) await db.from("participants").insert({ event_id: event.id, user_id: next.id });
  if (event.status !== "playing") return json({ ok: true });

  const { data: games } = await db.from("games")
    .select("*, messages(sender)").eq("event_id", event.id).eq("round", event.round);
  const ids = (games ?? []).map((g) => g.id);
  const [{ data: secrets }, { data: votes }] = await Promise.all([
    db.from("game_secrets").select("game_id, solution").in("game_id", ids),
    db.from("votes").select("game_id, voter").in("game_id", ids),
  ]);
  const solutionOf = new Map((secrets ?? []).map((s) => [s.game_id, s.solution as number[]]));
  const voted = new Set((votes ?? []).map((v) => `${v.game_id}:${v.voter}`));

  for (const g of games ?? []) {
    if (!g.spec) continue;
    const aBot = botIds.has(g.a);
    const bBot = g.b ? botIds.has(g.b) : false;
    const seconds = (Date.now() - new Date(g.created_at).getTime()) / 1000;
    const count = g.spec.questions.length;

    if (g.status === "live" && aBot && (bBot || !g.b)) {
      // Bots playing each other wrap up on their own after a few seconds.
      if (seconds < 8) continue;
      if (g.b && g.messages.length === 0) {
        await db.from("messages").insert([
          { game_id: g.id, sender: g.a, body: "Reading mine out: " + g.spec.clues_a[0] },
          { game_id: g.id, sender: g.b, body: "That fits with mine. Going with my gut on the rest." },
        ]);
      }
      const solution = solutionOf.get(g.id) ?? [];
      for (let q = 0; q < count; q++) {
        const choice = Math.random() < 0.7 ? solution[q] ?? 0 : Math.floor(Math.random() * 4);
        await db.rpc("bot_lock_answer", { p_game: g.id, p_bot: g.a, p_q: q, p_choice: choice });
        if (g.b) await db.rpc("bot_lock_answer", { p_game: g.id, p_bot: g.b, p_q: q, p_choice: choice });
      }
    } else if (g.status === "live" && g.b && aBot !== bBot) {
      // A bot paired with the visitor: share every clue, then agree with their picks.
      const bot = aBot ? g.a : g.b;
      const side = aBot ? "a" : "b";
      const human = aBot ? "b" : "a";
      const clues: string[] = g.spec[`clues_${side}`];
      const script = [
        `Hi, ${nameOf.get(bot)} here. I can only see my half of the clues, so here they are.`,
        ...clues.map((c, i) => `Clue ${i + 1}: ${c}`),
        autopilot
          ? "That is all three. I will work through the answers; lock in the same ones if you agree."
          : "That is all three. Combine them with yours, pick an answer, and I will lock in the same one.",
      ];
      const sent = g.messages.filter((m: { sender: string }) => m.sender === bot).length;
      if (sent < script.length && seconds > 2 + sent * 3) {
        await db.from("messages").insert({ game_id: g.id, sender: bot, body: script[sent] });
      }
      if (autopilot) {
        // Nobody is at the keyboard: the bot answers one question per tick and the visitor's side follows.
        const solution = solutionOf.get(g.id) ?? [];
        const q = [...Array(count).keys()].find((i) => g.answers[i]?.[side] === undefined);
        if (sent >= script.length && q !== undefined) {
          await db.rpc("bot_lock_answer", { p_game: g.id, p_bot: bot, p_q: q, p_choice: solution[q] ?? 0 });
        }
        continue;
      }
      for (let q = 0; q < count; q++) {
        const theirs = g.answers[q]?.[human];
        if (theirs !== undefined && theirs !== g.answers[q]?.[side]) {
          await db.rpc("bot_lock_answer", { p_game: g.id, p_bot: bot, p_q: q, p_choice: theirs });
        }
      }
    } else if (g.status === "done" && g.b) {
      // Bots always vote yes and leave a kudos tag.
      for (const [voter, target] of [[g.a, g.b], [g.b, g.a]]) {
        if (!botIds.has(voter) || voted.has(`${g.id}:${voter}`)) continue;
        const kudos = botIds.has(target)
          ? pick(KUDOS)
          : g.score === count ? "cracked it" : (g.score ?? 0) > 0 ? "asked the right question" : "made it fun";
        await db.from("votes").insert({ game_id: g.id, voter, target, would_work: true, kudos });
      }
    }
  }
  return json({ ok: true });
});
