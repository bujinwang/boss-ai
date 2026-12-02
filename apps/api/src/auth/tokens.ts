import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { authTokens } from '../db/schema';
import { randomToken, sha256 } from '../lib/crypto';

export type AuthTokenType = 'email_verify' | 'password_reset' | 'invite';

const TTL_MS: Record<AuthTokenType, number> = {
  email_verify: 24 * 60 * 60 * 1000,
  password_reset: 60 * 60 * 1000,
  invite: 7 * 24 * 60 * 60 * 1000,
};

export async function createAuthToken(input: {
  userId?: string | null;
  email: string;
  type: AuthTokenType;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const token = randomToken(32);
  await db.insert(authTokens).values({
    userId: input.userId ?? null,
    email: input.email.toLowerCase(),
    type: input.type,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + TTL_MS[input.type]),
    metadata: input.metadata ?? null,
  });
  return token;
}

export async function consumeAuthToken(
  type: AuthTokenType,
  token: string,
): Promise<{
  id: string;
  userId: string | null;
  email: string;
  metadata: Record<string, unknown> | null;
} | null> {
  if (!token || token.length < 20) return null;
  const [row] = await db
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(authTokens.tokenHash, sha256(token)),
        eq(authTokens.type, type),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, new Date()),
      ),
    )
    .returning({
      id: authTokens.id,
      userId: authTokens.userId,
      email: authTokens.email,
      metadata: authTokens.metadata,
    });
  return row ?? null;
}
