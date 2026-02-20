import { auth } from "@clerk/nextjs/server";
import Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "@/lib/supabase";
import type { ChatMessage } from "@/types";

const client = new Anthropic();

const SYSTEM_PROMPT = `You are a helpful AI assistant. Be concise, accurate, and friendly.`;

const FREE_TIER_LIMIT  = 20;  // messages per day
const PRO_TIER_LIMIT   = 500; // messages per day

export async function POST(req: Request) {
  const { userId } = auth();
  if (!userId) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Fetch user + check subscription
  const { data: user, error } = await supabaseAdmin
    .from("users")
    .select("subscription_tier, subscription_status")
    .eq("clerk_id", userId)
    .single();

  if (error || !user) {
    return new Response("User not found", { status: 404 });
  }

  // Block downgraded/canceled users
  if (["downgraded", "canceled"].includes(user.subscription_status)) {
    return new Response("Subscription required", { status: 402 });
  }

  // Rate limit check (simplified — use Redis for production)
  const limit = user.subscription_tier === "pro" ? PRO_TIER_LIMIT : FREE_TIER_LIMIT;
  const today = new Date().toISOString().split("T")[0];
  const { count } = await supabaseAdmin
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", today)
    .eq("role", "user");

  if ((count ?? 0) >= limit) {
    return new Response("Daily message limit reached. Upgrade to Pro.", { status: 429 });
  }

  // Parse request
  const { messages }: { messages: ChatMessage[] } = await req.json();
  if (!messages?.length) {
    return new Response("messages required", { status: 400 });
  }

  // Save user message
  await supabaseAdmin.from("messages").insert({
    user_id: userId,
    role:    "user",
    content: messages[messages.length - 1].content,
  });

  // Stream Claude response
  const encoder = new TextEncoder();
  let fullResponse = "";

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const anthropicStream = client.messages.stream({
          model:      "claude-3-5-haiku-20241022",
          max_tokens: 1024,
          system:     SYSTEM_PROMPT,
          messages:   messages.map(({ role, content }) => ({ role, content })),
        });

        for await (const event of anthropicStream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            const text = event.delta.text;
            fullResponse += text;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text })}\n\n`));
          }
        }

        // Save assistant message after streaming completes
        await supabaseAdmin.from("messages").insert({
          user_id: userId,
          role:    "assistant",
          content: fullResponse,
        });

        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (err) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: "Stream error" })}\n\n`)
        );
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type":  "text/event-stream",
      "Cache-Control": "no-cache",
      Connection:      "keep-alive",
    },
  });
}
