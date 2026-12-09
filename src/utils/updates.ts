import { isNativeTauri } from './tauriBridge';

declare const __NEEL_VERSION__: string | undefined;

const GITHUB_REPO = 'saiautog/neel-browser';
const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export const CURRENT_VERSION =
  typeof __NEEL_VERSION__ === 'string' && __NEEL_VERSION__ ? __NEEL_VERSION__ : '1.1.0';

export interface ReleaseInfo {
  version: string;
  name: string;
  url: string;
  publishedAt: string | null;
  notes: string;
}

export interface UpdateCheckResult {
  updateAvailable: boolean;
  release: ReleaseInfo | null;
}

function parseVersionParts(value: string): number[] {
  const core = value.trim().replace(/^v/i, '').split('-')[0];
  const parts = core.split('.').map((part) => Number.parseInt(part, 10));
  return [0, 1, 2].map((index) => (Number.isFinite(parts[index]) ? parts[index] : 0));
}

function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersionParts(candidate);
  const b = parseVersionParts(current);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] > b[index]) return true;
    if (a[index] < b[index]) return false;
  }
  return false;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string;
  html_url?: string;
  published_at?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
}

const ALLOWED_RELEASE_PATH = `/${GITHUB_REPO}/releases`;

function normalizeReleaseUrl(raw: string): string {
  try {
    const parsed = new URL(raw, window.location.href);
    if (
      parsed.origin !== 'https://github.com' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      (parsed.pathname !== ALLOWED_RELEASE_PATH &&
        !parsed.pathname.startsWith(`${ALLOWED_RELEASE_PATH}/`))
    ) {
      return RELEASES_URL;
    }
    return parsed.toString();
  } catch {
    return RELEASES_URL;
  }
}

function normalizeUpdateError(error: unknown): Error {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new Error('Update check timed out.');
  }
  return error instanceof Error ? error : new Error(String(error));
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (text.length > maxBytes) throw new Error('Update response was too large.');
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error('Update response was too large.');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

  try {
    let response: Response;
    try {
      response = await fetch(LATEST_RELEASE_API, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: controller.signal,
      });
    } catch (error) {
      throw normalizeUpdateError(error);
    }

    if (response.status === 404) {
      return { updateAvailable: false, release: null };
    }
    if (!response.ok) {
      throw new Error(`Update check failed (${response.status}).`);
    }

    let body: string;
    try {
      body = await readLimitedText(response, 200_000);
    } catch (error) {
      throw normalizeUpdateError(error);
    }

    let data: GitHubRelease;
    try {
      data = JSON.parse(body) as GitHubRelease;
    } catch {
      throw new Error('Update response was unreadable.');
    }

    const version = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    const url = normalizeReleaseUrl(
      typeof data.html_url === 'string' ? data.html_url : RELEASES_URL,
    );
    if (!version) {
      return { updateAvailable: false, release: null };
    }

    const release: ReleaseInfo = {
      version,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : version,
      url,
      publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
      notes: typeof data.body === 'string' ? data.body.slice(0, 1200) : '',
    };

    return {
      updateAvailable: !data.draft && !data.prerelease && isNewerVersion(version, CURRENT_VERSION),
      release,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function openReleasePage(url: string = RELEASES_URL): Promise<void> {
  const safeUrl = normalizeReleaseUrl(url);
  if (isNativeTauri() && window.__TAURI__?.opener?.openUrl) {
    try {
      await window.__TAURI__.opener.openUrl(safeUrl);
      return;
    } catch (error) {
      console.warn('[Neel] Could not open the release page natively:', error);
    }
  }
  window.open(safeUrl, '_blank', 'noopener,noreferrer');
}
