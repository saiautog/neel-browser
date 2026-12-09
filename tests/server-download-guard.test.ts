import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessDownloadDanger,
  contentRangeHeader,
  fileExtension,
  parseRangeHeader,
} from '../server/downloadGuard.ts';
import { filenameFromContentDisposition, sliceStream } from '../server/network.ts';
import { Readable } from 'node:stream';

test('fileExtension extracts lowercase extensions and rejects missing dots', () => {
  assert.equal(fileExtension('Report.PDF'), 'pdf');
  assert.equal(fileExtension('archive.tar.gz'), 'gz');
  assert.equal(fileExtension('no-extension'), '');
  assert.equal(fileExtension('.hidden'), '');
  assert.equal(fileExtension('trailing.'), '');
});

test('assessDownloadDanger blocks executables and scripts by extension', () => {
  for (const name of [
    'setup.exe',
    'install.msi',
    'run.bat',
    'script.js',
    'payload.ps1',
    'app.apk',
  ]) {
    const danger = assessDownloadDanger(name, 'application/octet-stream');
    assert.ok(danger, `Expected danger for ${name}`);
    assert.equal(danger.level, 'dangerous');
  }
});

test('assessDownloadDanger blocks executable content types regardless of name', () => {
  const danger = assessDownloadDanger('download', 'application/x-msdownload; charset=binary');
  assert.ok(danger);
  assert.equal(danger.level, 'dangerous');
  const js = assessDownloadDanger('page', 'text/javascript');
  assert.ok(js);
  assert.equal(js.level, 'dangerous');
});

test('assessDownloadDanger warns on archives but allows normal files', () => {
  const zip = assessDownloadDanger('backup.zip', 'application/zip');
  assert.ok(zip);
  assert.equal(zip.level, 'warning');
  assert.equal(assessDownloadDanger('notes.txt', 'text/plain'), null);
  assert.equal(assessDownloadDanger('photo.png', 'image/png'), null);
  assert.equal(assessDownloadDanger('doc.pdf', 'application/pdf'), null);
});

test('parseRangeHeader parses, clamps, and rejects malformed ranges', () => {
  assert.deepEqual(parseRangeHeader('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRangeHeader('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseRangeHeader('bytes=0-', null), { start: 0, end: null });
  // Clamped to total size
  assert.deepEqual(parseRangeHeader('bytes=900-2000', 1000), { start: 900, end: 999 });
  // Suffix ranges
  assert.deepEqual(parseRangeHeader('bytes=-100', 1000), { start: 900, end: 999 });
  // Invalid
  assert.equal(parseRangeHeader('bytes=2000-', 1000), null); // start beyond EOF
  assert.equal(parseRangeHeader('bytes=500-100', 1000), null); // end < start
  assert.equal(parseRangeHeader('items=0-10', 1000), null);
  assert.equal(parseRangeHeader(null, 1000), null);
  assert.equal(parseRangeHeader('bytes=-', 1000), null);
});

test('contentRangeHeader formats 206 responses', () => {
  assert.equal(contentRangeHeader({ start: 0, end: 99 }, 1000), 'bytes 0-99/1000');
  assert.equal(contentRangeHeader({ start: 900, end: 999 }, 1000), 'bytes 900-999/1000');
});

test('filenameFromContentDisposition prefers RFC 5987 filename* and falls back', () => {
  assert.equal(
    filenameFromContentDisposition("attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf"),
    'résumé.pdf',
  );
  assert.equal(filenameFromContentDisposition('attachment; filename="report.pdf"'), 'report.pdf');
  assert.equal(filenameFromContentDisposition('attachment; filename=report.pdf'), 'report.pdf');
  assert.equal(filenameFromContentDisposition(null), '');
});

test('sliceStream yields only the requested byte window', async () => {
  const data = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz'); // 36 bytes
  const collect = async (start: number, end: number | null) => {
    const parts: Buffer[] = [];
    for await (const chunk of sliceStream(Readable.from([data]), start, end)) {
      parts.push(chunk);
    }
    return Buffer.concat(parts).toString();
  };
  assert.equal(await collect(0, 9), '0123456789');
  assert.equal(await collect(10, 19), 'abcdefghij');
  assert.equal(await collect(30, null), 'uvwxyz');
  assert.equal(await collect(0, null), data.toString());
  assert.equal(await collect(36, null), '');
});
