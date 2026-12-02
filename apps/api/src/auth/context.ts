import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { StoreSummary } from '@bossai/shared';
import type { Role } from '@bossai/shared';
import { db } from '../db/client';
import { memberships, organizations, staff, stores } from '../db/schema';
import { Errors } from '../lib/errors';
import type { SessionUser } from './session';

export interface MembershipContext {
  id: string;
  organizationId: string;
  organizationName: string;
  role: Role;
  plan: string;
  trialEndsAt: Date | null;
  storeId: string | null;
  stores: StoreSummary[];
}

export interface AuthContext {
  sessionId: string;
  user: SessionUser;
  memberships: MembershipContext[];
  activeOrg: MembershipContext;
  activeStoreId: string | null;
}

export async function loadMembershipContexts(userId: string): Promise<MembershipContext[]> {
  const rows = await db
    .select({
      membershipId: memberships.id,
      organizationId: organizations.id,
      organizationName: organizations.name,
      plan: organizations.plan,
      trialEndsAt: organizations.trialEndsAt,
      role: memberships.role,
      memberStoreId: memberships.storeId,
      storeId: stores.id,
      storeName: stores.name,
      storeShort: stores.shortName,
      storeCity: stores.city,
      storeTimezone: stores.timezone,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .leftJoin(stores, eq(stores.organizationId, memberships.organizationId))
    .where(eq(memberships.userId, userId));

  const byMembership = new Map<string, MembershipContext>();
  for (const row of rows) {
    let membership = byMembership.get(row.membershipId);
    if (!membership) {
      membership = {
        id: row.membershipId,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        role: row.role,
        plan:
          row.plan === 'trial' && row.trialEndsAt && row.trialEndsAt.getTime() < Date.now()
            ? 'suspended'
            : row.plan,
        trialEndsAt: row.trialEndsAt,
        storeId: row.memberStoreId,
        stores: [],
      };
      byMembership.set(row.membershipId, membership);
    }
    if (!row.storeId) continue;
    const canSeeAll = membership.role === 'owner';
    const canSeeStore = row.memberStoreId === row.storeId;
    if (canSeeAll || canSeeStore) {
      membership.stores.push({
        id: row.storeId,
        name: row.storeName ?? '',
        shortName: row.storeShort ?? '',
        city: row.storeCity ?? '',
        timezone: row.storeTimezone ?? 'America/Edmonton',
      });
    }
  }
  return [...byMembership.values()];
}

export function buildSessionPayload(
  user: SessionUser,
  membershipsList: MembershipContext[],
  activeOrganizationId?: string | null,
  activeStoreId?: string | null,
) {
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: Boolean(user.emailVerifiedAt),
      createdAt: user.createdAt.toISOString(),
    },
    memberships: membershipsList.map((m) => ({
      id: m.id,
      organizationId: m.organizationId,
      organizationName: m.organizationName,
      role: m.role,
      plan: m.plan,
      storeId: m.storeId,
      stores: m.stores,
    })),
    activeOrganizationId:
      activeOrganizationId ??
      membershipsList.find((m) => m.stores.length > 0)?.organizationId ??
      membershipsList[0]?.organizationId ??
      null,
    activeStoreId: activeStoreId ?? membershipsList.flatMap((m) => m.stores)[0]?.id ?? null,
  };
}

export function getAuth(request: FastifyRequest): AuthContext | null {
  return request.auth ?? null;
}

export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw Errors.unauthorized();
  return request.auth;
}

export function requireRole(request: FastifyRequest, roles: Role[]): AuthContext {
  const auth = requireAuth(request);
  if (!roles.includes(auth.activeOrg.role)) {
    throw Errors.forbidden('当前角色没有执行此操作的权限');
  }
  return auth;
}

export function requireStoreAccess(request: FastifyRequest, storeId: string) {
  const auth = requireAuth(request);
  const store = auth.activeOrg.stores.find((s) => s.id === storeId);
  if (!store) {
    throw Errors.forbidden('没有该门店的访问权限');
  }
  return store;
}

export function assertStoreAccess(auth: AuthContext, storeId: string): StoreSummary {
  const store = auth.activeOrg.stores.find((s) => s.id === storeId);
  if (!store) throw Errors.forbidden('没有该门店的访问权限');
  return store;
}

export async function getStaffProfile(
  auth: AuthContext,
): Promise<{ id: string; storeId: string; name: string } | null> {
  const [row] = await db
    .select({ id: staff.id, storeId: staff.storeId, name: staff.name })
    .from(staff)
    .where(
      and(
        eq(staff.organizationId, auth.activeOrg.organizationId),
        eq(staff.userId, auth.user.id),
        eq(staff.active, true),
      ),
    )
    .limit(1);
  return row ?? null;
}

export function canAccessStore(auth: AuthContext, storeId: string): boolean {
  return auth.activeOrg.stores.some((s) => s.id === storeId);
}
