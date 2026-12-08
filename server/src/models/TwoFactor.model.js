import { supabase, unwrap, isUuid } from "../config/db.js";

// One row per login that has started or finished setting up two-factor sign-in. The authenticator secret is stored
// ENCRYPTED (see utils/secretBox.js) and never leaves the server except once, while the user is setting it up.
export const toMfa = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    secretEnc: r.secret_enc,
    enabled: Boolean(r.enabled),
    enabledAt: r.enabled_at ?? null,
    lastStep: r.last_used_step === null || r.last_used_step === undefined ? -1 : Number(r.last_used_step),
    backupHashes: Array.isArray(r.backup_code_hashes) ? r.backup_code_hashes : [],
    failedAttempts: r.failed_attempts ?? 0,
    lockedUntil: r.locked_until ?? null,
  };

// Before migration 010 the table does not exist: treat that as "nobody has 2FA" so sign-in keeps working.
export const missingTable = (error) => /user_mfa|PGRST205|42P01|schema cache/i.test(`${error?.code} ${error?.message}`);

const TwoFactor = {
  async findByUser(userId) {
    if (!isUuid(userId)) return null;
    try {
      return toMfa(unwrap(await supabase.from("user_mfa").select("*").eq("user_id", userId).maybeSingle()));
    } catch (error) {
      if (missingTable(error)) return null;
      throw error;
    }
  },

  // Starts (or restarts) setup: a new secret that is NOT active until a code from it has been confirmed.
  async savePending(userId, secretEnc) {
    const row = { secret_enc: secretEnc, enabled: false, enabled_at: null, last_used_step: null, backup_code_hashes: [], failed_attempts: 0, locked_until: null };
    const existing = await this.findByUser(userId);
    if (existing) return toMfa(unwrap(await supabase.from("user_mfa").update(row).eq("user_id", userId).select().maybeSingle()));
    return toMfa(unwrap(await supabase.from("user_mfa").insert({ user_id: userId, ...row }).select().single()));
  },

  async activate(userId, { lastStep, backupHashes }) {
    return toMfa(
      unwrap(
        await supabase
          .from("user_mfa")
          .update({ enabled: true, enabled_at: new Date().toISOString(), last_used_step: lastStep, backup_code_hashes: backupHashes, failed_attempts: 0, locked_until: null })
          .eq("user_id", userId)
          .select()
          .maybeSingle()
      )
    );
  },

  async update(userId, patch) {
    const row = {};
    if (patch.lastStep !== undefined) row.last_used_step = patch.lastStep;
    if (patch.backupHashes !== undefined) row.backup_code_hashes = patch.backupHashes;
    if (patch.failedAttempts !== undefined) row.failed_attempts = patch.failedAttempts;
    if (patch.lockedUntil !== undefined) row.locked_until = patch.lockedUntil;
    unwrap(await supabase.from("user_mfa").update(row).eq("user_id", userId));
  },

  async remove(userId) {
    unwrap(await supabase.from("user_mfa").delete().eq("user_id", userId));
  },

  // user ids that have 2FA switched on (for the Users page)
  async enabledUserIds() {
    try {
      return new Set(unwrap(await supabase.from("user_mfa").select("user_id").eq("enabled", true)).map((r) => r.user_id));
    } catch (error) {
      if (missingTable(error)) return new Set();
      throw error;
    }
  },
};

export default TwoFactor;
