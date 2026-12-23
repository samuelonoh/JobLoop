import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

// Provider-agnostic LLM layer. Pick with LLM_PROVIDER=openai|anthropic.
// Defaults to whichever key is set (OpenAI preferred if both).
export type Provider = "anthropic" | "openai";

export function provider(): Provider {
  const p = process.env.LLM_PROVIDER?.toLowerCase();
  if (p === "openai" || p === "anthropic") return p;
  if (process.env.OPENAI_API_KEY) return "openai";
  return "anthropic";
}

export function modelName(): string {
  return provider() === "openai"
    ? process.env.OPENAI_MODEL ?? "gpt-4o-mini"
    : process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
}

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;

// Single-shot completion: system + user in, plain text out.
export async function chat(system: string, user: string, maxTokens: number): Promise<string> {
  if (provider() === "openai") {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("OPENAI_API_KEY not set");
    openaiClient ??= new OpenAI({ apiKey });
    const r = await openaiClient.chat.completions.create({
      model: modelName(),
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    return r.choices[0]?.message?.content ?? "";
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY not set");
  anthropicClient ??= new Anthropic({ apiKey });
  const msg = await anthropicClient.messages.create({
    model: modelName(),
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  });
  return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}
