import 'server-only';
import { z } from 'zod';

const postgresUrl = () =>
  z.url({
    protocol: /^postgres(ql)?$/,
    error: 'must be a postgresql:// connection string',
  });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Pooled connection, used by the app at runtime. */
  DATABASE_URL: postgresUrl(),
  /** Direct connection, used by the Prisma CLI for migrations. */
  DIRECT_URL: postgresUrl(),
  /** Signs session cookies. Generate with `openssl rand -base64 32`. */
  BETTER_AUTH_SECRET: z.string().min(32, 'must be at least 32 characters'),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid environment variables (see .env.example):\n${details}`);
}

export const env = parsed.data;
