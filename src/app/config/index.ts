import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(process.cwd(), '.env') });

const normalizeOrigin = (origin: string) => origin.trim().replace(/\/+$/, '');

const parseCorsOrigins = (): string[] => {
  const raw = [
    process.env.CORS_ORIGINS || '',
    process.env.CLIENT_URL || '',
    process.env.FRONTEND_URL || '',
  ]
    .filter(Boolean)
    .join(',');

  const fallback =
    'http://localhost:3000,http://127.0.0.1:3000,http://192.168.218.242:3000';

  const combined = raw ? `${raw},${fallback}` : fallback;

  return Array.from(
    new Set(
      combined
        .split(',')
        .map(normalizeOrigin)
        .filter(Boolean),
    ),
  );
};

export default {
  NODE_ENV: process.env.NODE_ENV || 'development',
  database_url: process.env.MONGODB_URI,
  port: Number(process.env.PORT || 3005),
  bcrypt_solid_rounds: Number(process.env.BCRYPT_SALT_ROUNDS || 12),
  jwt_secret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret-change-me',
  jwt_refresh_secret:
    process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me',
  jwt_refresh_token_expires_time: Number(
    process.env.JWT_REFRESH_TOKEN_EXPIRATION_TIME ||
      process.env.JWT_REFRESH_TOKEN_REXPIRATION_TIME ||
      604800,
  ),
  jwt_access_token_expires_time: Number(
    process.env.JWT_ACCESS_TOKEN_EXPIRATION_TIME ||
      process.env.JWT_ACCESS_TOKEN_REXPIRATION_TIME ||
      86400,
  ),
  cors_origins: parseCorsOrigins(),
  redis_url: process.env.REDIS_URL || '',
  upload_dir:
    process.env.UPLOAD_DIR ||
    (process.env.VERCEL
      ? '/tmp/storage'
      : path.join(process.cwd(), 'storage')),
  max_file_size_bytes:
    Number(process.env.MAX_FILE_SIZE_MB || 25) * 1024 * 1024,
  stun_urls: (
    process.env.STUN_URLS ||
    'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turn_url: process.env.TURN_URL || '',
  turn_username: process.env.TURN_USERNAME || '',
  turn_credential: process.env.TURN_CREDENTIAL || '',
  strip_publishable_key: process.env.STRIP_PUBLISHABLE_KEY,
  strip_secret_key: process.env.STRIP_SECRET_KEY,
};
