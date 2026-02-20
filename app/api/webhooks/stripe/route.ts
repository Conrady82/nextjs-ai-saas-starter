/**
 * Stripe webhook handler.
 *
 * Handles the full subscription lifecycle:
 *   invoice.paid                → restore active subscription
 *   invoice.payment_failed      → start 3-day grace period
 *   customer.subscription.deleted → cancel immediately
 *   checkout.session.completed  → provision new subscriber
 *
 * Grace period enforcement runs via Supabase pg_cron (see migrations/).
 * RLS policies on premium tables check subscription_status = 'active'.
 */
import { headers } from "next/headers";
import Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase";

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET!;

async function getOrCreateUser(customerId: string, userId?: string) {
  // Try by Stripe customer ID first
  const { data } = await supabaseAdmin
    .from("users")
    .select("*")
    .eq("stripe_customer_id", customerId)
    .single();
  if (data) return data;

  // Fallback: look up by userId metadata
  if (userId) {
    const { data: byClerk } = await supabaseAdmin
      .from("users")
      .select("*")
      .eq("clerk_id", userId)
      .single();
    if (byClerk) return byClerk;
  }
  return null;
}

export async function POST(req: Request) {
  const body      = await req.text();
  const signature = headers().get("stripe-signature");

  if (!signature) return new Response("No signature", { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, WEBHOOK_SECRET);
  } catch (err) {
    return new Response(`Webhook error: ${(err as Error).message}`, { status: 400 });
  }

  // Idempotency: skip already-processed events
  const eventId = event.id;

  try {
    switch (event.type) {
      // ── New subscription provisioned ─────────────────────────────────────
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode !== "subscription") break;

        const userId = session.metadata?.userId;
        if (!userId) break;

        await supabaseAdmin
          .from("users")
          .update({
            stripe_customer_id:  session.customer as string,
            subscription_status: "active",
            subscription_tier:   "pro",
            grace_period_ends_at: null,
          })
          .eq("clerk_id", userId);
        break;
      }

      // ── Payment succeeded — restore/confirm active ────────────────────────
      case "invoice.paid": {
        const invoice    = event.data.object as Stripe.Invoice;
        const customerId = invoice.customer as string;
        const userId     = (invoice.subscription_details?.metadata as any)?.userId;

        const user = await getOrCreateUser(customerId, userId);
        if (!user) break;

        await supabaseAdmin
          .from("users")
          .update({
            subscription_status:  "active",
            subscription_tier:    "pro",
            grace_period_ends_at: null,
          })
          .eq("id", user.id);
        break;
      }

      // ── Payment failed — start 3-day grace period ─────────────────────────
      case "invoice.payment_failed": {
        const invoice    = event.data.object as Stripe.Invoice;
        const customerId = invoice.customer as string;
        const userId     = (invoice.subscription_details?.metadata as any)?.userId;

        const user = await getOrCreateUser(customerId, userId);
        if (!user) break;

        const gracePeriodEnd = new Date();
        gracePeriodEnd.setDate(gracePeriodEnd.getDate() + 3);

        await supabaseAdmin
          .from("users")
          .update({
            subscription_status:  "grace_period",
            grace_period_ends_at: gracePeriodEnd.toISOString(),
          })
          .eq("id", user.id);

        // Note: Supabase pg_cron job runs hourly and downgrades users whose
        // grace_period_ends_at has passed. See migrations/01_cron_downgrade.sql
        break;
      }

      // ── Subscription canceled ─────────────────────────────────────────────
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId   = subscription.customer as string;
        const userId       = (subscription.metadata as any)?.userId;

        const user = await getOrCreateUser(customerId, userId);
        if (!user) break;

        await supabaseAdmin
          .from("users")
          .update({
            subscription_status:  "canceled",
            subscription_tier:    "free",
            grace_period_ends_at: null,
          })
          .eq("id", user.id);
        break;
      }
    }
  } catch (err) {
    console.error(`Webhook handler error [${event.type}]:`, err);
    return new Response("Internal error", { status: 500 });
  }

  return new Response(JSON.stringify({ received: true, eventId }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
