import path from 'node:path';
import { buildApiServer } from './server.js';

const host = process.env.LOFI_API_HOST ?? '127.0.0.1';
const port = Number(process.env.LOFI_API_PORT ?? '8010');
const staticDistDir = process.env.LOFI_STATIC_DIR ?? path.resolve(process.cwd(), '../../apps/web/dist');

const app = await buildApiServer({
  sqlitePath: process.env.LOFI_SQLITE_PATH ?? './data/citadel.sqlite',
  aiSocketPath: process.env.LOFI_AI_SOCKET ?? '/run/lofi-citadel/ai.sock',
  staticDistDir,
});

await app.listen({ host, port });
console.info(`LOFI CITADEL API Gateway listening strictly on http://${host}:${port}`);
