import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const WORKSPACE_ROOT = path.resolve(__dirname, '..');

export const PORT = Number(process.env.PORT) || 3000;
export const MAX_REDIRECTS = 10;
export const FETCH_TIMEOUT_MS = 10000;
export const TOTAL_FETCH_BUDGET_MS = 14000;
export const MAX_BODY_BYTES = 3 * 1024 * 1024; // 3 MB cap for rendered pages
export const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024; // 64 MB cap for web-mode downloads

export const NEEL_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const NEEL_FETCH_HEADERS: Record<string, string> = {
  'User-Agent': NEEL_USER_AGENT,
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Sec-CH-UA': '"Chromium";v="131", "Not_A Brand";v="24"',
  'Sec-CH-UA-Mobile': '?0',
  'Sec-CH-UA-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
  DNT: '1',
  'Sec-GPC': '1',
  Connection: 'close',
};

export const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);
