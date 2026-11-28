import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { EvidenceError } from "@/lib/server/evidence-http";

export type EvidenceSession = { address: string; origin: string; chainId: string; expiresAt: number };
export type EvidenceChallenge = EvidenceSession & { message: string };
export const maxWalletAuthRecords = 2048;

const authLockNamespace = 1705148964;
const challengeLock = 1;
const sessionLock = 2;

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function walletAuthCapacityError() {
  return new EvidenceError(429, "Too many wallet sign-in requests. Try again shortly.");
}

async function withAuthTransaction<T>(pool: Pool, lock: number, run: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    // Keep pruning and the capacity check consistent across concurrent Vercel workers.
    await client.query("SELECT pg_advisory_xact_lock($1::integer, $2::integer)", [authLockNamespace, lock]);
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function savePostgresChallenge(pool: Pool, nonce: string, challenge: EvidenceChallenge) {
  await withAuthTransaction(pool, challengeLock, async (client) => {
    await client.query("DELETE FROM warrantyvault_private.wallet_challenges WHERE expires_at <= clock_timestamp()");
    const inserted = await client.query(`
      INSERT INTO warrantyvault_private.wallet_challenges (nonce, address, origin, chain_id, message, expires_at)
      SELECT $1, $2, $3, $4::bigint, $5, $6::timestamptz
      WHERE (SELECT count(*) FROM warrantyvault_private.wallet_challenges) < $7
    `, [nonce, challenge.address, challenge.origin, challenge.chainId, challenge.message, new Date(challenge.expiresAt), maxWalletAuthRecords]);
    if (inserted.rowCount !== 1) throw walletAuthCapacityError();
  });
}

export async function readPostgresChallenge(pool: Pool, nonce: string, origin: string, chainId: string) {
  const { rows } = await pool.query<Pick<EvidenceChallenge, "address" | "message">>(`
    SELECT address, message FROM warrantyvault_private.wallet_challenges
    WHERE nonce = $1 AND origin = $2 AND chain_id = $3 AND expires_at > clock_timestamp()
  `, [nonce, origin, chainId]);
  return rows[0];
}

export function consumePostgresChallenge(
  pool: Pool,
  nonce: string,
  message: string,
  token: string,
  previous: string | undefined,
  session: EvidenceSession,
) {
  return withAuthTransaction(pool, sessionLock, async (client) => {
    // Recheck the exact signed challenge inside the transaction. Only one worker can consume it.
    const consumed = await client.query(`
      DELETE FROM warrantyvault_private.wallet_challenges
      WHERE nonce = $1 AND address = $2 AND origin = $3 AND chain_id = $4 AND message = $5
        AND expires_at > clock_timestamp()
    `, [nonce, session.address, session.origin, session.chainId, message]);
    if (consumed.rowCount !== 1) return false;

    await client.query("DELETE FROM warrantyvault_private.wallet_sessions WHERE expires_at <= clock_timestamp()");
    if (previous) {
      await client.query(`
        DELETE FROM warrantyvault_private.wallet_sessions
        WHERE token_hash = $1 AND origin = $2 AND chain_id = $3
      `, [tokenHash(previous), session.origin, session.chainId]);
    }
    const inserted = await client.query(`
      INSERT INTO warrantyvault_private.wallet_sessions (token_hash, address, origin, chain_id, expires_at)
      SELECT $1, $2, $3, $4::bigint, $5::timestamptz
      WHERE (SELECT count(*) FROM warrantyvault_private.wallet_sessions) < $6
    `, [tokenHash(token), session.address, session.origin, session.chainId, new Date(session.expiresAt), maxWalletAuthRecords]);
    if (inserted.rowCount !== 1) throw walletAuthCapacityError();
    return true;
  });
}

export async function readPostgresSession(pool: Pool, token: string, origin: string, chainId: string, expectedAddress: string) {
  const { rows } = await pool.query<Pick<EvidenceSession, "address">>(`
    SELECT address FROM warrantyvault_private.wallet_sessions
    WHERE token_hash = $1 AND origin = $2 AND chain_id = $3 AND lower(address) = $4
      AND expires_at > clock_timestamp()
  `, [tokenHash(token), origin, chainId, expectedAddress]);
  return rows[0];
}
