import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { access, rm } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { config } from '../config';
import {
  contentDispositionFor,
  isAllowedContentType,
  resolveStoragePath,
  sanitizeFilename,
} from '../modules/files';
import {
  createTestApp,
  get,
  registerOwner,
  resetDatabase,
  type TestSession,
} from './helpers';

function deleteHeaders(session: TestSession) {
  return {
    cookie: session.cookie,
    'x-requested-with': 'XMLHttpRequest',
    'x-org-id': session.orgId,
    'x-store-id': session.storeId,
  };
}

function buildMultipart(
  fields: Record<string, string>,
  file: { filename: string; contentType: string; data: Buffer },
): { payload: Buffer; contentType: string } {
  const boundary = `----bossaiTest${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
    ),
  );
  chunks.push(file.data);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function uploadFile(
  app: FastifyInstance,
  session: TestSession,
  options: {
    fields?: Record<string, string>;
    filename?: string;
    contentType?: string;
    data?: Buffer;
    withCookie?: boolean;
  } = {},
) {
  const { payload, contentType } = buildMultipart(options.fields ?? {}, {
    filename: options.filename ?? 'receipt.png',
    contentType: options.contentType ?? 'image/png',
    data: options.data ?? Buffer.from('fake-image-bytes'),
  });
  return app.inject({
    method: 'POST',
    url: '/api/v1/files',
    headers: {
      ...(options.withCookie === false ? {} : { cookie: session.cookie }),
      'x-requested-with': 'XMLHttpRequest',
      'content-type': contentType,
      'x-org-id': session.orgId,
      'x-store-id': session.storeId,
    },
    payload,
  });
}

describe('files', () => {
  let app: FastifyInstance;
  let session: TestSession;
  const orgDirs = new Set<string>();

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    session = await registerOwner(app);
    orgDirs.add(session.orgId);
  });

  afterAll(async () => {
    await app.close();
    for (const orgId of orgDirs) {
      await rm(path.join(config.uploadDir, orgId), { recursive: true, force: true });
    }
  });

  it('requires authentication to upload', async () => {
    const response = await uploadFile(app, session, { withCookie: false });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHORIZED');
  });

  it('uploads, downloads and deletes an image within the organization', async () => {
    const data = Buffer.from('fake-png-bytes-for-download');
    const uploaded = await uploadFile(app, session, {
      fields: { storeId: session.storeId },
      data,
    });
    expect(uploaded.statusCode).toBe(201);
    const file = uploaded.json().file as {
      id: string;
      filename: string;
      contentType: string;
      size: number;
    };
    expect(file.filename).toBe('receipt.png');
    expect(file.contentType).toBe('image/png');
    expect(file.size).toBe(data.length);

    const downloaded = await get(app, `/api/v1/files/${file.id}`, session);
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.headers['content-type']).toContain('image/png');
    expect(downloaded.headers['content-disposition']).toContain('attachment;');
    expect(downloaded.rawPayload.equals(data)).toBe(true);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/files/${file.id}`,
      headers: deleteHeaders(session),
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ ok: true });

    const afterDelete = await get(app, `/api/v1/files/${file.id}`, session);
    expect(afterDelete.statusCode).toBe(404);

    const storagePath = resolveStoragePath(`${session.orgId}/${file.id}`);
    await expect(access(storagePath)).rejects.toThrow();
  });

  it('rejects unsupported content types', async () => {
    const response = await uploadFile(app, session, {
      filename: 'notes.txt',
      contentType: 'text/plain',
      data: Buffer.from('hello'),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('BAD_REQUEST');
  });

  it('does not expose files across organizations', async () => {
    const uploaded = await uploadFile(app, session);
    expect(uploaded.statusCode).toBe(201);
    const fileId = uploaded.json().file.id as string;

    const other = await registerOwner(app, { email: 'other-files@example.com' });
    orgDirs.add(other.orgId);

    const download = await get(app, `/api/v1/files/${fileId}`, other);
    expect(download.statusCode).toBe(404);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/files/${fileId}`,
      headers: deleteHeaders(other),
    });
    expect(deleted.statusCode).toBe(404);
  });

  it('rejects a storeId belonging to another organization', async () => {
    const other = await registerOwner(app, { email: 'other-store@example.com' });
    orgDirs.add(other.orgId);

    const response = await uploadFile(app, session, {
      fields: { storeId: other.storeId },
    });
    expect(response.statusCode).toBe(403);
  });

  it('never trusts client filenames and blocks path traversal', async () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('..\\..\\evil.png')).toBe('evil.png');
    expect(sanitizeFilename('')).toBe('file');
    expect(() => resolveStoragePath('../outside.txt')).toThrow();
    expect(isAllowedContentType('application/pdf')).toBe(true);
    expect(isAllowedContentType('image/png')).toBe(true);
    expect(isAllowedContentType('text/html')).toBe(false);
    expect(contentDispositionFor('小票.png')).toContain("filename*=UTF-8''");
    expect(contentDispositionFor('a\r\nb.png')).not.toContain('\n');

    const uploaded = await uploadFile(app, session, { filename: '../../evil.png' });
    expect(uploaded.statusCode).toBe(201);
    expect(uploaded.json().file.filename).toBe('evil.png');
  });
});
