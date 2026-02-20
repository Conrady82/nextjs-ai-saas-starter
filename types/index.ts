/** Supabase DB type stub — replace with generated types from `supabase gen types` */
export type Database = {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          clerk_id: string;
          email: string;
          stripe_customer_id: string | null;
          subscription_status: "free" | "active" | "grace_period" | "downgraded" | "canceled";
          subscription_tier: "free" | "pro";
          grace_period_ends_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["users"]["Row"], "id" | "created_at" | "updated_at">;
        Update: Partial<Database["public"]["Tables"]["users"]["Insert"]>;
      };
      messages: {
        Row: {
          id: string;
          user_id: string;
          role: "user" | "assistant";
          content: string;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["messages"]["Row"], "id" | "created_at">;
        Update: Partial<Database["public"]["Tables"]["messages"]["Insert"]>;
      };
    };
  };
};

export type User = Database["public"]["Tables"]["users"]["Row"];
export type Message = Database["public"]["Tables"]["messages"]["Row"];

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type SubscriptionTier = "free" | "pro";
export type SubscriptionStatus = User["subscription_status"];
