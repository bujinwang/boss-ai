import type { FastifyInstance } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  AcceptInviteSchema,
  ForgotPasswordSchema,
  InviteSchema,
  LoginSchema,
  RegisterSchema,
  ResetPasswordSchema,
  UpdateProfileSchema,
  VerifyEmailSchema,
} from '@bossai/shared';
import { config } from '../config';
import { db } from '../db/client';
import {
  memberships,
  organizations,
  scheduleRules,
  staff,
  stores,
  users,
} from '../db/schema';
import { AppError, Errors, parseInput } from '../lib/errors';
import { logger } from '../lib/logger';
import { recordAudit } from '../services/audit';
import {
  escapeHtml,
  inviteEmail,
  resetEmail,
  sendEmail,
  verificationEmail,
} from '../services/email';
import { buildSessionPayload, loadMembershipContexts, requireAuth } from './context';
import { hashPassword, verifyPassword } from './password';
import {
  clearSessionCookie,
  createSession,
  revokeAllSessionsForUser,
  revokeSessionByToken,
  setSessionCookie,
} from './session';
import { consumeAuthToken, createAuthToken } from './tokens';
import type { SessionUser } from './session';

const dummyHashPromise = hashPassword('invalid-password-placeholder-9f3a');

const InviteMetadataSchema = z.object({
  organizationId: z.string(),
  role: z.enum(['manager', 'staff']),
  storeId: z.string().nullable(),
  name: z.string().optional(),
  invitedBy: z.string().optional(),
});

function userFromRow(row: {
  id: string;
  email: string;
  name: string;
  emailVerifiedAt: Date | null;
  disabledAt: Date | null;
  createdAt: Date;
}): SessionUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    emailVerifiedAt: row.emailVerifiedAt,
    disabledAt: row.disabledAt,
    createdAt: row.createdAt,
  };
}

async function attachStaffProfile(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  input: { organizationId: string; storeId: string; userId: string; name: string },
): Promise<void> {
  const [alreadyLinked] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(
      and(
        eq(staff.organizationId, input.organizationId),
        eq(staff.userId, input.userId),
      ),
    )
    .limit(1);
  if (alreadyLinked) return;

  // Owners often pre-create a staff row before inviting the employee. Attach
  // that row instead of creating a duplicate person.
  const [unlinked] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(
      and(
        eq(staff.organizationId, input.organizationId),
        eq(staff.storeId, input.storeId),
        eq(staff.name, input.name),
        isNull(staff.userId),
      ),
    )
    .limit(1);
  if (unlinked) {
    await tx
      .update(staff)
      .set({ userId: input.userId, updatedAt: new Date() })
      .where(eq(staff.id, unlinked.id));
    return;
  }

  await tx.insert(staff).values({
    organizationId: input.organizationId,
    storeId: input.storeId,
    userId: input.userId,
    name: input.name,
    position: '员工',
    certifications: [],
    availability: [],
    hourlyWageCents: 0,
  });
}

async function sessionEnvelope(user: SessionUser, activeOrgId?: string | null) {
  const list = await loadMembershipContexts(user.id);
  return {
    session: buildSessionPayload(user, list, activeOrgId ?? undefined),
  };
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/auth/register',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const input = parseInput(RegisterSchema, request.body);
      const passwordHash = await hashPassword(input.password);
      const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

      let createdUser: SessionUser;
      try {
        createdUser = await db.transaction(async (tx) => {
          const [user] = await tx
            .insert(users)
            .values({
              email: input.email,
              passwordHash,
              name: input.name,
            })
            .returning();

          const [org] = await tx
            .insert(organizations)
            .values({
              name: input.organizationName?.trim() || `${input.name} 的餐饮公司`,
              plan: 'trial',
              trialEndsAt,
            })
            .returning({ id: organizations.id });

          const [store] = await tx
            .insert(stores)
            .values({
              organizationId: org.id,
              name: input.storeName?.trim() || '首店',
              shortName: input.storeName?.trim() || '首店',
              city: 'Edmonton',
              timezone: input.timezone ?? 'America/Edmonton',
            })
            .returning({ id: stores.id });

          await tx.insert(memberships).values({
            organizationId: org.id,
            userId: user.id,
            role: 'owner',
            storeId: null,
          });
          await tx.insert(scheduleRules).values({ storeId: store.id });

          return userFromRow(user);
        });
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw Errors.conflict('该邮箱已注册，请直接登录');
        }
        throw error;
      }

      const session = await createSession(createdUser.id, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      setSessionCookie(reply, session.token, session.expiresAt);

      let emailDelivered = false;
      try {
        const token = await createAuthToken({
          userId: createdUser.id,
          email: createdUser.email,
          type: 'email_verify',
        });
        const url = `${config.APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
        const message = verificationEmail(createdUser.name, url);
        await sendEmail({ ...message, to: createdUser.email });
        emailDelivered = config.emailEnabled;
      } catch (error) {
        logger.error({ err: error }, 'failed to send verification email');
      }

      await recordAudit({
        actorUserId: createdUser.id,
        action: 'auth.register',
        entityType: 'user',
        entityId: createdUser.id,
        ip: request.ip,
        requestId: request.id,
      });

      const envelope = await sessionEnvelope(createdUser);
      return reply.code(201).send({ ...envelope, emailDelivered });
    },
  );

  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } },
    async (request, reply) => {
      const input = parseInput(LoginSchema, request.body);
      const [row] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);

      if (!row) {
        await verifyPassword(await dummyHashPromise, input.password);
        throw Errors.unauthorized('邮箱或密码不正确');
      }
      if (row.disabledAt) throw Errors.forbidden('账号已被停用');
      if (row.lockedUntil && row.lockedUntil.getTime() > Date.now()) {
        throw new AppError(429, 'ACCOUNT_LOCKED', '尝试次数过多，请 15 分钟后再试');
      }

      const valid = await verifyPassword(row.passwordHash, input.password);
      if (!valid) {
        const failed = row.failedLoginCount + 1;
        const lockedUntil = failed >= 8 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await db
          .update(users)
          .set({ failedLoginCount: failed, lockedUntil })
          .where(eq(users.id, row.id));
        throw Errors.unauthorized('邮箱或密码不正确');
      }

      await db
        .update(users)
        .set({ failedLoginCount: 0, lockedUntil: null })
        .where(eq(users.id, row.id));

      const user = userFromRow(row);
      const list = await loadMembershipContexts(user.id);
      if (list.length === 0) {
        throw Errors.forbidden('该账号尚未加入任何组织，请联系管理员');
      }

      const session = await createSession(user.id, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      setSessionCookie(reply, session.token, session.expiresAt);

      await recordAudit({
        organizationId: list[0]?.organizationId,
        actorUserId: user.id,
        action: 'auth.login',
        entityType: 'session',
        ip: request.ip,
        requestId: request.id,
      });

      return reply.send(await sessionEnvelope(user, list[0]?.organizationId));
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    if (request.sessionToken) {
      await revokeSessionByToken(request.sessionToken);
    }
    clearSessionCookie(reply);
    return reply.send({ ok: true });
  });

  app.get('/auth/session', async (request, reply) => {
    const auth = request.auth;
    if (!auth) return reply.send({ session: null });
    return reply.send({
      session: buildSessionPayload(
        auth.user,
        auth.memberships,
        auth.activeOrg.organizationId,
        auth.activeStoreId,
      ),
    });
  });

  app.post(
    '/auth/verify-email',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const input = parseInput(VerifyEmailSchema, request.body);
      const token = await consumeAuthToken('email_verify', input.token);
      if (!token || !token.userId) throw Errors.badRequest('验证链接无效或已过期');
      await db
        .update(users)
        .set({ emailVerifiedAt: new Date() })
        .where(eq(users.id, token.userId));
      await recordAudit({
        actorUserId: token.userId,
        action: 'auth.email_verified',
        entityType: 'user',
        entityId: token.userId,
        ip: request.ip,
      });
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/auth/resend-verification',
    { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      if (auth.user.emailVerifiedAt) return reply.send({ ok: true });
      const token = await createAuthToken({
        userId: auth.user.id,
        email: auth.user.email,
        type: 'email_verify',
      });
      const url = `${config.APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
      await sendEmail({ ...verificationEmail(auth.user.name, url), to: auth.user.email });
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/auth/forgot-password',
    { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const input = parseInput(ForgotPasswordSchema, request.body);
      const [row] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
      if (row) {
        const token = await createAuthToken({
          userId: row.id,
          email: row.email,
          type: 'password_reset',
        });
        const url = `${config.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
        try {
          await sendEmail({ ...resetEmail(row.name, url), to: row.email });
        } catch (error) {
          logger.error({ err: error }, 'failed to send password reset email');
        }
      }
      // Always same response to avoid account enumeration.
      return reply.code(202).send({ ok: true });
    },
  );

  app.post(
    '/auth/reset-password',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const input = parseInput(ResetPasswordSchema, request.body);
      const token = await consumeAuthToken('password_reset', input.token);
      if (!token || !token.userId) throw Errors.badRequest('重置链接无效或已过期');
      const passwordHash = await hashPassword(input.password);
      await db.update(users).set({ passwordHash }).where(eq(users.id, token.userId));
      await revokeAllSessionsForUser(token.userId);
      await recordAudit({
        actorUserId: token.userId,
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: token.userId,
        ip: request.ip,
      });
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/auth/invite',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const auth = requireAuth(request);
      if (auth.activeOrg.role !== 'owner' && auth.activeOrg.role !== 'manager') {
        throw Errors.forbidden('只有老板或店长可以邀请成员');
      }
      const input = parseInput(InviteSchema, request.body);
      if (input.role === 'manager' && auth.activeOrg.role !== 'owner') {
        throw Errors.forbidden('只有老板可以邀请店长');
      }
      const storeId = input.storeId ?? auth.activeStoreId ?? auth.activeOrg.storeId;
      if (!storeId) throw Errors.badRequest('请指定门店');
      if (!auth.activeOrg.stores.some((s) => s.id === storeId)) {
        throw Errors.forbidden('没有该门店的访问权限');
      }

      const [existing] = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      if (existing) {
        const [member] = await db
          .select({ id: memberships.id })
          .from(memberships)
          .where(
            and(
              eq(memberships.organizationId, auth.activeOrg.organizationId),
              eq(memberships.userId, existing.id),
            ),
          )
          .limit(1);
        if (member) throw Errors.conflict('该用户已在组织中');

        // Existing accounts can be added directly; the invite link flow is only
        // needed when the email has no account yet.
        await db.transaction(async (tx) => {
          await tx.insert(memberships).values({
            organizationId: auth.activeOrg.organizationId,
            userId: existing.id,
            role: input.role,
            storeId,
          });
          if (input.role === 'staff') {
            await attachStaffProfile(tx, {
              organizationId: auth.activeOrg.organizationId,
              storeId,
              userId: existing.id,
              name: input.staffName?.trim() || existing.name,
            });
          }
        });

        let emailDelivered = false;
        try {
          await sendEmail({
            to: input.email,
            subject: `你已加入 ${auth.activeOrg.organizationName} · 掌柜 AI`,
            text: `${auth.user.name} 已将你加入 ${auth.activeOrg.organizationName}。登录掌柜 AI 即可看到新的门店。`,
            html: `<p>${escapeHtml(auth.user.name)} 已将你加入 <strong>${escapeHtml(auth.activeOrg.organizationName)}</strong>。</p><p>登录掌柜 AI 即可看到新的门店。</p>`,
          });
          emailDelivered = config.emailEnabled;
        } catch (error) {
          logger.error({ err: error }, 'failed to send added-to-org email');
        }

        await recordAudit({
          organizationId: auth.activeOrg.organizationId,
          actorUserId: auth.user.id,
          action: 'auth.member_added',
          entityType: 'membership',
          entityId: existing.id,
          metadata: { email: input.email, role: input.role, storeId },
          ip: request.ip,
          requestId: request.id,
        });

        return reply.code(201).send({
          email: input.email,
          expiresInDays: 0,
          emailDelivered,
          ok: true,
          added: true,
        });
      }

      const token = await createAuthToken({
        email: input.email,
        type: 'invite',
        metadata: {
          organizationId: auth.activeOrg.organizationId,
          role: input.role,
          storeId,
          name: input.staffName,
          invitedBy: auth.user.name,
        },
      });
      const url = `${config.APP_URL}/accept-invite?token=${encodeURIComponent(token)}`;
      let emailDelivered = false;
      try {
        await sendEmail({
          ...inviteEmail(auth.user.name, auth.activeOrg.organizationName, url),
          to: input.email,
        });
        emailDelivered = config.emailEnabled;
      } catch (error) {
        logger.error({ err: error }, 'failed to send invite email');
      }

      await recordAudit({
        organizationId: auth.activeOrg.organizationId,
        actorUserId: auth.user.id,
        action: 'auth.invite',
        entityType: 'invite',
        metadata: { email: input.email, role: input.role, storeId },
        ip: request.ip,
        requestId: request.id,
      });

      return reply.code(201).send({
        email: input.email,
        expiresInDays: 7,
        emailDelivered,
        ok: true,
      });
    },
  );

  app.post(
    '/auth/accept-invite',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const input = parseInput(AcceptInviteSchema, request.body);
      const token = await consumeAuthToken('invite', input.token);
      if (!token) throw Errors.badRequest('邀请链接无效或已过期');
      const meta = InviteMetadataSchema.safeParse(token.metadata);
      if (!meta.success) throw Errors.badRequest('邀请信息不完整，请重新邀请');

      const [existing] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, token.email))
        .limit(1);
      if (existing) throw Errors.conflict('该邮箱已有账号，请登录后再接受邀请');

      const passwordHash = await hashPassword(input.password);
      const created = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            email: token.email,
            passwordHash,
            name: input.name,
            emailVerifiedAt: new Date(),
          })
          .returning();
        await tx.insert(memberships).values({
          organizationId: meta.data.organizationId,
          userId: user.id,
          role: meta.data.role,
          storeId: meta.data.storeId,
        });
        if (meta.data.role === 'staff' && meta.data.storeId) {
          await attachStaffProfile(tx, {
            organizationId: meta.data.organizationId,
            storeId: meta.data.storeId,
            userId: user.id,
            name: input.name,
          });
        }
        return userFromRow(user);
      });

      const session = await createSession(created.id, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      setSessionCookie(reply, session.token, session.expiresAt);
      await recordAudit({
        organizationId: meta.data.organizationId,
        actorUserId: created.id,
        action: 'auth.invite_accepted',
        entityType: 'user',
        entityId: created.id,
        ip: request.ip,
      });
      return reply.code(201).send(await sessionEnvelope(created, meta.data.organizationId));
    },
  );

  app.patch('/auth/profile', async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(UpdateProfileSchema, request.body);
    if (!input.name && !input.newPassword) throw Errors.badRequest('没有要更新的内容');

    if (input.newPassword) {
      const [row] = await db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, auth.user.id))
        .limit(1);
      if (!row || !input.currentPassword) throw Errors.badRequest('请输入当前密码');
      const valid = await verifyPassword(row.passwordHash, input.currentPassword);
      if (!valid) throw Errors.badRequest('当前密码不正确');
      const passwordHash = await hashPassword(input.newPassword);
      await db.update(users).set({ passwordHash }).where(eq(users.id, auth.user.id));
      await revokeAllSessionsForUser(auth.user.id);
      const session = await createSession(auth.user.id, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      setSessionCookie(reply, session.token, session.expiresAt);
    }

    if (input.name) {
      await db.update(users).set({ name: input.name }).where(eq(users.id, auth.user.id));
    }

    const [updated] = await db.select().from(users).where(eq(users.id, auth.user.id)).limit(1);
    if (!updated) throw Errors.notFound('用户不存在');
    return reply.send(await sessionEnvelope(userFromRow(updated), auth.activeOrg.organizationId));
  });
}
