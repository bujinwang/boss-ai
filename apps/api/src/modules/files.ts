import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { UploadedFile } from '@bossai/shared';
import { assertStoreAccess, requireAuth } from '../auth/context';
import { config } from '../config';
import { db } from '../db/client';
import { files } from '../db/schema';
import { AppError, Errors, parseInput } from '../lib/errors';
import { recordAudit } from '../services/audit';

/**
 * Only images and PDFs are accepted. Content type is read from the multipart
 * part header; the original filename is never used to build a path.
 */
const ALLOWED_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

export function normalizeContentType(value: string | undefined): string {
  return (value ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export function isAllowedContentType(value: string | undefined): boolean {
  return ALLOWED_CONTENT_TYPES.has(normalizeContentType(value));
}

/** Strip any path components and control characters from a client filename. */
export function sanitizeFilename(input: string): string {
  const base = input.replace(/\\/g, '/').split('/').pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').replace(/"/g, '').trim();
  return (cleaned || 'file').slice(0, 180);
}

/** Resolve a stored key under the upload root, rejecting traversal attempts. */
export function resolveStoragePath(storageKey: string): string {
  const root = path.resolve(config.uploadDir);
  const resolved = path.resolve(root, storageKey);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw Errors.badRequest('无效的文件存储路径');
  }
  return resolved;
}

export function contentDispositionFor(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'file';
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function toUploadedFile(row: {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: Date;
}): UploadedFile {
  return {
    id: row.id,
    filename: row.filename,
    contentType: row.contentType,
    size: row.size,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapUploadError(error: unknown): Error {
  if (error instanceof AppError) return error;
  const code = (error as { code?: string }).code;
  if (
    code === 'FST_REQ_FILE_TOO_LARGE' ||
    code === 'FST_FILES_LIMIT' ||
    code === 'FST_PARTS_LIMIT'
  ) {
    return new AppError(413, 'FILE_TOO_LARGE', `文件不能超过 ${config.MAX_UPLOAD_MB}MB`);
  }
  if (code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
    return Errors.badRequest('请使用 multipart/form-data 上传文件');
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function registerFileRoutes(app: FastifyInstance): Promise<void> {
  app.post('/files', async (request, reply) => {
    const auth = requireAuth(request);
    const organizationId = auth.activeOrg.organizationId;

    const expectedFileId = randomUUID();
    const storageKey = `${organizationId}/${expectedFileId}`;
    const targetPath = resolveStoragePath(storageKey);
    await mkdir(path.dirname(targetPath), { recursive: true });

    let storeId: string | null = null;
    let originalName = 'file';
    let contentType = '';
    let size = 0;
    let sawFile = false;

    try {
      const parts = request.parts();
      for await (const part of parts) {
        if (part.type === 'field') {
          if (
            part.fieldname === 'storeId' &&
            typeof part.value === 'string' &&
            part.value.trim().length > 0
          ) {
            storeId = part.value.trim();
          }
          continue;
        }

        if (part.fieldname !== 'file' || sawFile) {
          // Drain unexpected files so the multipart stream can finish cleanly.
          part.file.resume();
          continue;
        }

        sawFile = true;
        originalName = part.filename ?? 'file';
        contentType = normalizeContentType(part.mimetype);
        if (!isAllowedContentType(contentType)) {
          part.file.resume();
          throw Errors.badRequest('仅支持图片或 PDF 文件');
        }

        const maxBytes = config.MAX_UPLOAD_MB * 1024 * 1024;
        let bytes = 0;
        const limiter = new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            bytes += chunk.length;
            if (bytes > maxBytes) {
              callback(new AppError(413, 'FILE_TOO_LARGE', `文件不能超过 ${config.MAX_UPLOAD_MB}MB`));
              return;
            }
            callback(null, chunk);
          },
        });

        await pipeline(part.file, limiter, createWriteStream(targetPath, { flags: 'wx' }));
        if (part.file.truncated) {
          throw new AppError(413, 'FILE_TOO_LARGE', `文件不能超过 ${config.MAX_UPLOAD_MB}MB`);
        }
        size = bytes;
      }
    } catch (error) {
      await rm(targetPath, { force: true });
      throw mapUploadError(error);
    }

    if (!sawFile) {
      await rm(targetPath, { force: true });
      throw Errors.badRequest('请选择要上传的文件');
    }

    let row: {
      id: string;
      filename: string;
      contentType: string;
      size: number;
      createdAt: Date;
    };
    try {
      if (storeId) {
        const parsedStore = parseInput(z.object({ storeId: z.uuid() }), { storeId });
        assertStoreAccess(auth, parsedStore.storeId);
        storeId = parsedStore.storeId;
      }

      const [inserted] = await db
        .insert(files)
        .values({
          organizationId,
          storeId,
          uploadedBy: auth.user.id,
          storageKey,
          filename: sanitizeFilename(originalName),
          contentType,
          size,
        })
        .returning();
      if (!inserted) throw new Error('Failed to persist uploaded file');
      row = inserted;
    } catch (error) {
      await rm(targetPath, { force: true });
      throw error;
    }

    await recordAudit({
      organizationId,
      actorUserId: auth.user.id,
      action: 'file.upload',
      entityType: 'file',
      entityId: row.id,
      metadata: { filename: row.filename, contentType: row.contentType, size: row.size, storeId },
      ip: request.ip,
      requestId: request.id,
    });

    return reply.code(201).send({ file: toUploadedFile(row) });
  });

  app.get('/files/:fileId', async (request, reply) => {
    const auth = requireAuth(request);
    const { fileId } = parseInput(z.object({ fileId: z.uuid() }), request.params);

    const [row] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.organizationId, auth.activeOrg.organizationId)))
      .limit(1);
    if (!row) throw Errors.notFound('文件不存在');

    if (row.storeId && !auth.activeOrg.stores.some((store) => store.id === row.storeId)) {
      throw Errors.forbidden('没有该门店文件的访问权限');
    }

    const filePath = resolveStoragePath(row.storageKey);
    try {
      await stat(filePath);
    } catch {
      throw Errors.notFound('文件不存在');
    }

    reply.header('content-type', row.contentType);
    reply.header('content-length', String(row.size));
    reply.header('content-disposition', contentDispositionFor(row.filename));
    reply.header('cache-control', 'private, no-store');
    return reply.send(createReadStream(filePath));
  });

  app.delete('/files/:fileId', async (request) => {
    const auth = requireAuth(request);
    const { fileId } = parseInput(z.object({ fileId: z.uuid() }), request.params);

    const [row] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.organizationId, auth.activeOrg.organizationId)))
      .limit(1);
    if (!row) throw Errors.notFound('文件不存在');

    const isUploader = row.uploadedBy === auth.user.id;
    const isOwner = auth.activeOrg.role === 'owner';
    if (!isUploader && !isOwner) {
      throw Errors.forbidden('只有上传者或老板可以删除该文件');
    }

    const filePath = resolveStoragePath(row.storageKey);
    try {
      await unlink(filePath);
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') throw error;
    }

    await db
      .delete(files)
      .where(and(eq(files.id, row.id), eq(files.organizationId, auth.activeOrg.organizationId)));

    await recordAudit({
      organizationId: auth.activeOrg.organizationId,
      actorUserId: auth.user.id,
      action: 'file.delete',
      entityType: 'file',
      entityId: row.id,
      metadata: { filename: row.filename, storeId: row.storeId },
      ip: request.ip,
      requestId: request.id,
    });

    return { ok: true };
  });
}
