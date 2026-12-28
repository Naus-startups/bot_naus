import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { AI_PROVIDER, type AiProvider, type AiReply, type AiRequest } from '../src/ai/ai.types.js';
import { AppModule } from '../src/app.module.js';
import type { Recipient } from '../src/channels/channel.types.js';
import { ENV, type Env, loadEnv } from '../src/config/env.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { QueueService } from '../src/queue/queue.service.js';
import { appOptions, configureApp } from '../src/setup.js';
import { signBody } from '../src/whatsapp/meta-signature.guard.js';
import { WhatsAppAdapter } from '../src/whatsapp/whatsapp.adapter.js';
import { TEMPLATE_DB, admin, dbUrl } from './db.ts';

const ADMIN_TOKEN = 'a'.repeat(32);
const SECRET = 'segredo-de-teste-123';
const PHONE_ID = '111';

export const aiReply = (over: Partial<AiReply> = {}): AiReply => ({
  reply: 'Resposta da IA',
  handoff: false,
  handoffReason: null,
  lead: null,
  ...over,
});

let counter = 0;
export const newPhone = () => `2449${String(Date.now()).slice(-6)}${String(++counter).padStart(3, '0')}`;

export function waMessage(from: string, body: string, over: Record<string, unknown> = {}) {
  return {
    id: `wamid.${randomUUID()}`,
    from,
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: 'text',
    text: { body },
    ...over,
  };
}

export async function startHarness(name: string, { ai = true } = {}) {
  const db = `naus_test_${name}`;
  await admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`, `CREATE DATABASE ${db} TEMPLATE ${TEMPLATE_DB}`);
  const env: Env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: dbUrl(db),
    REDIS_URL: 'redis://127.0.0.1:56379/1',
    QUEUE_PREFIX: `test-${name}-${randomUUID()}`,
    QUEUE_BACKOFF_MS: '30',
    AI_MAX_PER_MINUTE: '1000',
    AI_MAX_PER_DAY: '1000',
    REPLY_DELAY_MS: '150',
    ADMIN_TOKEN,
    WHATSAPP_VERIFY_TOKEN: 'verificacao-de-teste',
    WHATSAPP_APP_SECRET: SECRET,
    WHATSAPP_PHONE_NUMBER_ID: PHONE_ID,
  });

  const generate = vi.fn<(r: AiRequest) => Promise<AiReply>>();
  const send = vi.fn<(to: Recipient, text: string) => Promise<{ externalId: string }>>();
  const reset = () => {
    generate.mockReset().mockImplementation(async () => aiReply());
    send.mockReset().mockImplementation(async () => ({ externalId: `out.${randomUUID()}` }));
  };
  reset();

  const provider = {
    name: 'test',
    model: 'modelo-teste',
    trainsOnData: false,
    generate: async (r: AiRequest) => ({ reply: await generate(r), usage: { inputTokens: 10, outputTokens: 5 } }),
  } satisfies AiProvider;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ENV)
    .useValue(env)
    .overrideProvider(AI_PROVIDER)
    .useValue(ai ? provider : null)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>(appOptions);
  app.useLogger(false);
  configureApp(app);
  app.get(WhatsAppAdapter).sendText = send;
  await app.init();
  const prisma = app.get(PrismaService);
  const http = () => request(app.getHttpServer());

  const post = (value: object, signature?: string) => {
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: '1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: PHONE_ID }, ...value } }] }],
    });
    return http()
      .post('/webhooks/whatsapp')
      .set('content-type', 'application/json')
      .set('x-hub-signature-256', signature ?? signBody(body, SECRET))
      .send(body);
  };

  return {
    prisma,
    get: app.get.bind(app) as typeof app.get,
    env,
    provider: provider as { trainsOnData: boolean },
    queue: app.get(QueueService),
    generate,
    send,
    reset,
    http,
    post,
    receive: (...messages: object[]) => post({ messages }).expect(200),
    status: (id: string, status: string) => post({ statuses: [{ id, status }] }).expect(200),
    adminApi: (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
      http()[method](`/admin${path}`).set('authorization', `Bearer ${ADMIN_TOKEN}`),
    messagesOf: (phone: string) =>
      prisma.message.findMany({ where: { conversation: { identity: { phone } } }, orderBy: { seq: 'asc' } }),
    conversationOf: (phone: string) => prisma.conversation.findFirstOrThrow({ where: { identity: { phone } } }),
    /** Textos enviados a este número; ignora envios tardios de outros testes. */
    sentTo: (phone: string) => send.mock.calls.filter(([to]) => to.phone === phone).map(([, text]) => text),
    async close() {
      await app.close();
      await admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    },
  };
}

export type Harness = Awaited<ReturnType<typeof startHarness>>;
export const until = (check: () => Promise<void> | void) => vi.waitFor(check, { timeout: 10_000, interval: 40 });
/** Tempo suficiente para qualquer trabalho indevido ter corrido. */
export const settle = () => new Promise((r) => setTimeout(r, 700));
