// Download safety classification, mirroring the checks Chrome's download
// manager performs before saving a file. Used by /api/download to decide
// whether a file may stream straight through, only with a warning header,
// or must be blocked until the user explicitly keeps it.

export type DangerLevel = 'dangerous' | 'warning';

export interface DownloadDangerInfo {
  level: DangerLevel;
  reason: string;
}

// Extensions Chrome treats as dangerous (blocked unless the user keeps them).
const DANGEROUS_EXTENSIONS = new Set([
  'exe',
  'msi',
  'msp',
  'msu',
  'bat',
  'cmd',
  'com',
  'scr',
  'pif',
  'cpl',
  'lnk',
  'vbs',
  'vbe',
  'js',
  'jse',
  'ws',
  'wsf',
  'hta',
  'jar',
  'apk',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'ps1',
  'psm1',
  'app',
  'action',
  'command',
]);

// Executable/script MIME types that are dangerous regardless of extension.
const DANGEROUS_CONTENT_TYPES = new Set([
  'application/x-msdownload',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-msi',
  'application/x-msdos-program',
  'application/bat',
  'application/x-bat',
  'application/x-bat-file',
  'application/cmd',
  'application/x-cmd',
  'application/x-sh',
  'application/x-shellscript',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'application/vnd.mozilla.xul+xml',
  'application/x-hta',
]);

// Archives that can smuggle executables: warn but allow by default.
const WARNING_EXTENSIONS = new Set([
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'iso',
  'cab',
  'jar',
]);

const WARNING_CONTENT_TYPES = new Set(['application/zip', 'application/x-zip-compressed']);

export function fileExtension(fileName: string): string {
  const base = fileName.split('/').pop() || '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

export function assessDownloadDanger(
  fileName: string,
  contentType: string | null,
): DownloadDangerInfo | null {
  const ext = fileExtension(fileName);
  if (ext && DANGEROUS_EXTENSIONS.has(ext)) {
    return {
      level: 'dangerous',
      reason: `.${ext} files can run programs on your computer`,
    };
  }
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  if (mime && DANGEROUS_CONTENT_TYPES.has(mime)) {
    return {
      level: 'dangerous',
      reason: `${mime} responses can contain executable code`,
    };
  }
  if (ext && WARNING_EXTENSIONS.has(ext)) {
    return {
      level: 'warning',
      reason: `.${ext} archives can contain harmful files`,
    };
  }
  if (mime && WARNING_CONTENT_TYPES.has(mime)) {
    return {
      level: 'warning',
      reason: 'archive files can contain harmful files',
    };
  }
  return null;
}

export interface ByteRange {
  start: number;
  end: number | null; // null = to end of file
}

/**
 * Parse an HTTP `Range: bytes=start-end` header. Returns null for malformed
 * or unsatisfiable ranges. `totalBytes`, when known, is used to clamp the end.
 */
export function parseRangeHeader(
  header: string | null | undefined,
  totalBytes?: number | null,
): ByteRange | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (startRaw === '' && endRaw === '') return null;

  if (startRaw === '') {
    // Suffix range: last N bytes.
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    if (totalBytes && totalBytes > 0) {
      return { start: Math.max(0, totalBytes - suffix), end: totalBytes - 1 };
    }
    return { start: -suffix, end: null }; // negative start = suffix length
  }

  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0) return null;
  if (totalBytes && totalBytes > 0 && start >= totalBytes) return null;
  let end: number | null = endRaw === '' ? null : Number(endRaw);
  if (end !== null && (!Number.isFinite(end) || end < start)) return null;
  if (totalBytes && totalBytes > 0) {
    end = Math.min(end ?? totalBytes - 1, totalBytes - 1);
  }
  return { start, end };
}

export function contentRangeHeader(range: ByteRange, totalBytes: number): string {
  const end = range.end ?? totalBytes - 1;
  return `bytes ${range.start}-${end}/${totalBytes}`;
}
