import "server-only";
import { z } from "zod";

/**
 * Server configuration. Optional integrations are allowed to be missing; the
 * UI then shows a truthful "Not configured" state instead of failing.
 */
const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),

  OPENAI_API_KEY: z.string().min(10).optional(),
  AI_PROVIDER: z.enum(["auto", "openai", "gateway", "ollama"]).default("auto"),
  // Cost-efficient default. On Vercel AI Gateway use a provider-prefixed id
  // the team is eligible for (see /api/health?models=1), e.g. deepseek/deepseek-v3.1.
  OPENAI_MODEL: z.string().default("gpt-5-mini"),
  OLLAMA_MODEL: z.string().default("llama3.2"),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434/v1"),

  // FastAPI agent runtime (LiteLLM chat, voice, avatars) — server-to-server.
  AGENT_RUNTIME_URL: z.string().url().optional(),
  AGENT_RUNTIME_SECRET: z.string().min(24).optional(),

  STRIPE_SECRET_KEY: z.string().startsWith("sk_").optional(),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
  STRIPE_PRICE_BASIC: z.string().startsWith("price_").optional(),
  STRIPE_PRICE_PRO: z.string().startsWith("price_").optional(),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | null = null;

export function env(): ServerEnv {
  if (cached) return cached;
  // Treat empty strings as unset.
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  // Vercel's Supabase integration names the public key differently; accept both.
  raw.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= raw.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // The Vercel Supabase integration was installed with a custom prefix, so its
  // service key arrives under a prefixed name. Use it only when the same
  // integration points at this app's Supabase project.
  const integrationPrefix = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY_";
  const integrationUrl = raw[`${integrationPrefix}SUPABASE_URL`]?.replace(/\/$/, "");
  if (integrationUrl && integrationUrl === raw.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "")) {
    raw.SUPABASE_SERVICE_ROLE_KEY ??=
      raw[`${integrationPrefix}SUPABASE_SERVICE_ROLE_KEY`] ?? raw[`${integrationPrefix}SUPABASE_SECRET_KEY`];
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid server configuration: ${fields}`);
  }
  cached = parsed.data;
  return cached;
}

export function appUrl(): string {
  const e = env();
  if (e.NEXT_PUBLIC_APP_URL) return e.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

export const integrationStatus = () => {
  const e = env();
  return {
    // Provider credentials are checked here; model endpoint reachability is checked on use.
    ai: e.AI_PROVIDER === "ollama"
      || (e.AI_PROVIDER === "openai" ? Boolean(e.OPENAI_API_KEY)
        : e.AI_PROVIDER === "gateway" ? Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL === "1" || process.env.VERCEL_OIDC_TOKEN)
          : Boolean(e.OPENAI_API_KEY || process.env.AI_GATEWAY_API_KEY || process.env.VERCEL === "1" || process.env.VERCEL_OIDC_TOKEN)),
    billing: Boolean(e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET && e.STRIPE_PRICE_BASIC && e.STRIPE_PRICE_PRO),
    serviceRole: Boolean(e.SUPABASE_SERVICE_ROLE_KEY),
    // Bigin needs the LexOS Zoho app credentials plus the token encryption key.
    zoho: Boolean(process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET && process.env.INTEGRATIONS_ENCRYPTION_KEY),
    notion: Boolean(process.env.INTEGRATIONS_ENCRYPTION_KEY),
    runtime: Boolean(e.AGENT_RUNTIME_URL && e.AGENT_RUNTIME_SECRET),
  };
};
