// Preloaded only by dev:backend:clerk. Never load the remote server, Atlas URI,
// tracing credentials or frontend secret into the local Agent Server.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

const settings = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const frontend = parseEnv(
  readFileSync(new URL('../assistant-ui/.env.local', import.meta.url), 'utf8')
);
const key = frontend.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
if (!key.startsWith('pk_test_')) throw new Error('Clerk development publishable key required');
const host = Buffer.from(key.slice(8), 'base64').toString().replace(/\$$/, '');
if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host))
  throw new Error('Invalid Clerk instance hostname');
for (const name of [
  'OPENAI_API_KEY',
  'LITELLM_BASE_URL',
  'LITELLM_API_KEY',
  'TAVILY_API_KEY',
  'OPENWEATHERMAP_API_KEY',
  'COINGECKO_API_KEY',
  'TMDB_API_KEY',
  'AIRLABS_API_KEY',
  'CHAT_MODEL',
  'HOTEL_SEARCH_LOCAL',
]) {
  if (settings[name]) process.env[name] = settings[name];
}
for (const name of ['LANGSMITH_API_KEY', 'LANGCHAIN_API_KEY', 'LANGGRAPH_API_URL', 'CLERK_SECRET_KEY']) delete process.env[name];
Object.assign(process.env, {
  CLERK_ISSUER_URL: `https://${host}`,
  CLERK_AUTHORIZED_PARTIES: 'http://localhost:3000',
  MEMORY_IDENTITY_MODE: 'authenticated',
  MONGODB_ATLAS_URI: '',
  MONGODB_LOCAL_URI: 'mongodb://127.0.0.1:27017/?directConnection=true',
  MONGODB_DB_NAME: 'versatile_clerk_demo',
  MONGODB_MEMORY_COLLECTION: 'memories',
  PDF_UPLOAD_DIR: fileURLToPath(new URL('../local-clerk/data/uploads/', import.meta.url)),
  LANGSMITH_TRACING: 'false',
  LANGCHAIN_TRACING_V2: 'false',
  LANGGRAPH_CLI_NO_ANALYTICS: '1',
  STRIPE_SECRET_KEY: 'disabled-for-local-clerk-demo',
});
