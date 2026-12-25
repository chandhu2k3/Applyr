import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { StorageAdapter, StoredFile } from "./types";

// Hosted object storage for resumes on Vercel (local filesystem is ephemeral
// there). Create a PRIVATE Supabase Storage bucket (default "resumes").
// Same StorageAdapter contract as LocalStorageAdapter.
export class SupabaseStorageAdapter implements StorageAdapter {
  readonly provider = "supabase" as const;
  private db: SupabaseClient;
  private bucket: string;

  constructor(bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "resumes") {
    this.db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    this.bucket = bucket;
  }

  async upload(key: string, data: Uint8Array, mimeType: string): Promise<StoredFile> {
    const body = new Blob([data as unknown as BlobPart], { type: mimeType });
    const { error } = await this.db.storage.from(this.bucket).upload(key, body, {
      contentType: mimeType,
      upsert: true,
    });
    if (error) throw new Error(`Supabase Storage upload failed (bucket "${this.bucket}"): ${error.message}`);
    return { provider: "supabase", key, mimeType, size: data.byteLength };
  }

  async download(key: string): Promise<Uint8Array> {
    const { data, error } = await this.db.storage.from(this.bucket).download(key);
    if (error || !data) throw new Error(`Supabase Storage download failed: ${error?.message ?? "not found"}`);
    return new Uint8Array(await data.arrayBuffer());
  }

  async remove(key: string): Promise<void> {
    await this.db.storage.from(this.bucket).remove([key]).catch(() => {});
  }
}
