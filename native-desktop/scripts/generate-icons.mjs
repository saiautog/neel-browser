import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ICONS_DIR = path.resolve(__dirname, '../src-tauri/icons');
const PUBLIC_DIR = path.resolve(__dirname, '../../public');

fs.mkdirSync(ICONS_DIR, { recursive: true });

// Build valid Windows multi-resolution ICO embedding PNG frames
// Includes 16, 24, 32, 48, 64, 128, and 256px for crisp Desktop, Start Menu, Taskbar, and Explorer icons
function buildIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICON
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = [];
  let offset = 6 + frames.length * 16;

  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = frame.size >= 256 ? 0 : frame.size;
    entry[1] = frame.size >= 256 ? 0 : frame.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(frame.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += frame.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.png)]);
}

// Build valid Apple ICNS wrapping PNG icon chunks
function buildIcns(chunks) {
  const parts = [];
  let totalSize = 8;

  for (const item of chunks) {
    const typeBuf = Buffer.from(item.type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    const chunkLen = 8 + item.png.length;
    lenBuf.writeUInt32BE(chunkLen, 0);
    parts.push(typeBuf, lenBuf, item.png);
    totalSize += chunkLen;
  }

  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(totalSize, 4);

  return Buffer.concat([header, ...parts]);
}

const p32 = path.join(ICONS_DIR, '32x32.png');
const p128 = path.join(ICONS_DIR, '128x128.png');
const p256 = path.join(ICONS_DIR, '128x128@2x.png');
const p512 = path.join(ICONS_DIR, 'icon.png');

if (!fs.existsSync(p32) || !fs.existsSync(p128) || !fs.existsSync(p256) || !fs.existsSync(p512)) {
  throw new Error(`Missing base Neel Browser PNG icon files in ${ICONS_DIR}`);
}

const icoCandidates = [
  { size: 16, file: path.join(ICONS_DIR, '16x16.png') },
  { size: 24, file: path.join(ICONS_DIR, '24x24.png') },
  { size: 32, file: p32 },
  { size: 48, file: path.join(ICONS_DIR, '48x48.png') },
  { size: 64, file: path.join(ICONS_DIR, '64x64.png') },
  { size: 128, file: p128 },
  { size: 256, file: p256 },
];

const icoFrames = icoCandidates
  .filter((c) => fs.existsSync(c.file))
  .map((c) => ({ size: c.size, png: fs.readFileSync(c.file) }));

const ico = buildIco(icoFrames);
fs.writeFileSync(path.join(ICONS_DIR, 'icon.ico'), ico);
if (fs.existsSync(PUBLIC_DIR)) {
  fs.writeFileSync(path.join(PUBLIC_DIR, 'favicon.ico'), ico);
}

const icns = buildIcns([
  { type: 'icp5', png: fs.readFileSync(p32) },
  { type: 'ic07', png: fs.readFileSync(p128) },
  { type: 'ic08', png: fs.readFileSync(p256) },
  { type: 'ic09', png: fs.readFileSync(p512) },
]);
fs.writeFileSync(path.join(ICONS_DIR, 'icon.icns'), icns);

console.log(
  `Built icon.ico (${icoFrames.map((f) => f.size).join(', ')}px) and icon.icns in ${ICONS_DIR}`,
);
