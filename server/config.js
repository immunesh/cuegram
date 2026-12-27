import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// Express accepts a hop count, or names/addresses such as "loopback" or "10.0.0.0/8".
const trustProxy = (v) => (v === undefined || v === '' ? 'loopback' : /^\d+$/.test(v) ? Number(v) : v);
const bool = (v, d = false) => (v === undefined ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

export const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '127.0.0.1',
  publicUrl: process.env.PUBLIC_URL || '',
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  allowPrivateUrls: bool(process.env.ALLOW_PRIVATE_URLS, false),
  isProd: process.env.NODE_ENV === 'production',
  dataDir: path.resolve(ROOT, process.env.DATA_DIR || 'data'),
  modelsDir: path.resolve(ROOT, process.env.MODELS_DIR || '.models'),
  signupCredit: Number(process.env.SIGNUP_CREDIT_USD || 200),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 500) * 1024 * 1024,
  // LLM providers (voice agent "think" + audio/text intelligence)
  anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
  openaiBaseUrl: process.env.OPENAI_COMPAT_BASE_URL || '',
  openaiApiKey: process.env.OPENAI_COMPAT_API_KEY || '',
  openaiModel: process.env.OPENAI_COMPAT_MODEL || '',
  localLlmEnabled: bool(process.env.LOCAL_LLM, true),
  localLlmModel: process.env.LOCAL_LLM_MODEL || 'onnx-community/Qwen2.5-0.5B-Instruct',
  sttThreads: Number(process.env.STT_THREADS || 0),
};

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.modelsDir, { recursive: true });
