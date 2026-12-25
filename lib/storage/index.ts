import { LocalStorageAdapter } from "./local";
import { SupabaseStorageAdapter } from "./supabase";
import type { StorageAdapter } from "./types";

// Local disk for dev (free, private). On Vercel the filesystem is read-only/
// ephemeral → Supabase Storage (same interface) when Supabase is configured.
// Force either with STORAGE_PROVIDER=local|supabase.
let memo: StorageAdapter | null = null;

function wantsSupabase(): boolean {
  if (process.env.STORAGE_PROVIDER === "local") return false;
  if (process.env.STORAGE_PROVIDER === "supabase") return true;
  return Boolean(
    process.env.VERCEL && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function getStorage(): StorageAdapter {
  if (!memo) memo = wantsSupabase() ? new SupabaseStorageAdapter() : new LocalStorageAdapter();
  return memo;
}
