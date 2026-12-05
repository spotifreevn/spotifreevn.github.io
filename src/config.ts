/**
 * Supabase project for uploaded music and the admin page.
 * From Supabase: Project Settings → Data API (URL) and API Keys (the "anon" / publishable key).
 * Both are public by design: what each visitor may do is enforced by the
 * permissions in supabase/setup.sql, not by keeping these secret.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? ''
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
