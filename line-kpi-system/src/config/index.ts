import dotenv from 'dotenv';
dotenv.config();

function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required env var: ${key}`);
  return val;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export const config = {
  port: parseInt(optional('PORT', '3000'), 10),
  nodeEnv: optional('NODE_ENV', 'development'),

  mongoUri: required('MONGODB_URI'),

  apiKey: required('API_KEY'),

  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: optional('JWT_EXPIRES_IN', '7d'),

  /** Google sign-in (OAuth web client). Both empty = button hidden, password login only. */
  google: {
    clientId: optional('GOOGLE_CLIENT_ID', ''),
    clientSecret: optional('GOOGLE_CLIENT_SECRET', ''),
  },

  conversationGapHours: parseInt(optional('CONVERSATION_GAP_HOURS', '4'), 10),

  aiProvider: optional('AI_PROVIDER', 'openrouter') as 'openrouter' | 'kilo',

  openrouter: {
    apiKey: optional('OPENROUTER_API_KEY', ''),
    model: optional('OPENROUTER_MODEL', 'mistralai/mistral-7b-instruct:free'),
    baseUrl: optional('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1'),
  },

  kilo: {
    apiKey: optional('KILO_API_KEY', ''),
    model: optional('KILO_MODEL', ''),
    baseUrl: optional('KILO_BASE_URL', ''),
  },

  cron: {
    dailyAnalysis: optional('CRON_DAILY_ANALYSIS', '0 23 * * *'),
    mediaCleanup: optional('CRON_MEDIA_CLEANUP', '0 3 * * *'),
  },

  evaluatePreviousDay: optional('EVALUATE_PREVIOUS_DAY', 'true') === 'true',

  /** Internal URL of the Layer 1 worker trigger (e.g. http://worker:3005); empty disables check-now. */
  layer1WorkerUrl: optional('LAYER1_WORKER_URL', ''),
  /** Secret for the viewable copy of employee assistant passwords; empty = passwords cannot be viewed. */
  assistantPasswordKey: optional('ASSISTANT_PASSWORD_KEY', ''),
} as const;
