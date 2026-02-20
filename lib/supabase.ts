import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types";

const supabaseUrl  = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseService = process.env.SUPABASE_SERVICE_ROLE_KEY!;

/** Browser client — respects RLS, uses anon key */
export const supabase = createClient<Database>(supabaseUrl, supabaseAnon);

/** Server-only admin client — bypasses RLS. NEVER expose to browser. */
export const supabaseAdmin = createClient<Database>(supabaseUrl, supabaseService);
