import OpenAI from "npm:openai";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const url = Deno.env.get("SUPABASE_URL")!;

/** Service-role client: bypasses RLS. Only use after checking the caller. */
export function admin(): SupabaseClient {
  return createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

/** Client that acts as the caller, so RLS and auth.uid() apply. */
export async function caller(req: Request) {
  const auth = req.headers.get("Authorization") ?? "";
  const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data } = await client.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  return { client, user: data.user };
}

const apiKey = Deno.env.get("OPENAI_API_KEY");
const openai = apiKey ? new OpenAI({ apiKey }) : null;
const model = Deno.env.get("OPENAI_MODEL") ?? "gpt-5-mini";

/**
 * Ask the model for a JSON object. Returns null when no key is configured, the
 * call fails or it runs past the timeout, so every caller has a canned fallback and the demo never blocks.
 */
export async function askJson<T>(
  system: string,
  user: string,
  opts: { effort?: "minimal" | "low" | "medium"; timeoutMs?: number } = {},
): Promise<T | null> {
  if (!openai) return null;
  try {
    const res = await openai.chat.completions.create({
      model,
      reasoning_effort: opts.effort ?? "low",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system + "\nReply with one JSON object and nothing else." },
        { role: "user", content: user },
      ],
    }, { timeout: opts.timeoutMs ?? 25_000, maxRetries: 0 });
    const text = res.choices[0]?.message?.content;
    return text ? (JSON.parse(text) as T) : null;
  } catch (err) {
    console.error("model call failed", err);
    return null;
  }
}

/** 384-dim embedding from the model built into the Supabase edge runtime. */
export async function embed(text: string): Promise<number[] | null> {
  try {
    // deno-lint-ignore no-explicit-any
    const session = new (globalThis as any).Supabase.ai.Session("gte-small");
    return await session.run(text.slice(0, 2000), { mean_pool: true, normalize: true });
  } catch (err) {
    console.error("embedding failed", err);
    return null;
  }
}
