import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { STORAGE_KEYS, STORAGE_SLOTS } from '../src/hooks/useBrowserStorage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..', 'src');
const STORAGE_SOURCE_PATH = path.resolve(__dirname, '..', 'src', 'hooks', 'useBrowserStorage.ts');

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function pascalCase(slot: string): string {
  return slot.charAt(0).toUpperCase() + slot.slice(1);
}

test('every storage slot has exactly one key, unique and neel-prefixed', () => {
  const keys = Object.values(STORAGE_KEYS);
  assert.equal(keys.length, STORAGE_SLOTS.length);
  assert.equal(new Set(keys).size, keys.length, 'Duplicate storage key values');
  for (const key of keys) {
    assert.match(key, /^neel\.[a-z0-9.]+v\d+$/, `Unexpected storage key shape: ${key}`);
  }
});

test('no source file hardcodes a neel.* storage key outside STORAGE_KEYS', () => {
  const registered = new Set(Object.values(STORAGE_KEYS));
  const offenders: string[] = [];

  for (const file of listSourceFiles(SRC_DIR)) {
    const source = fs.readFileSync(file, 'utf8');
    const literals = source.match(/['"]neel\.[a-z0-9.]+['"]/g) ?? [];
    for (const raw of literals) {
      const value = raw.slice(1, -1);
      if (!registered.has(value)) {
        offenders.push(`${path.relative(SRC_DIR, file)}: ${value}`);
      }
    }
  }

  assert.deepEqual(offenders, [], 'Hardcoded storage keys found; register them in STORAGE_KEYS');
});

test('burn derives the wipe from STORAGE_KEYS instead of hand-listing keys', () => {
  const source = fs.readFileSync(STORAGE_SOURCE_PATH, 'utf8');
  const burnStart = source.indexOf('const resetStorageOnBurn');
  assert.ok(burnStart !== -1, 'resetStorageOnBurn not found');
  const burnEnd = source.indexOf('return {', burnStart);
  assert.ok(burnEnd !== -1, 'resetStorageOnBurn body not terminated by return');
  const burnBody = source.slice(burnStart, burnEnd);

  assert.match(
    burnBody,
    /for \(const key of Object\.values\(STORAGE_KEYS\)\)/,
    'Burn must wipe via Object.values(STORAGE_KEYS) so new slots are covered automatically',
  );
  assert.ok(
    !burnBody.includes('removeItem(STORAGE_KEYS.'),
    'Burn hand-lists keys again; keep the wipe derived from STORAGE_KEYS',
  );
  assert.match(
    burnBody,
    /Object\.fromEntries\(\s*STORAGE_SLOTS\.map/,
    'Burn must reset skip-persist flags from STORAGE_SLOTS',
  );
});

test('burn resets the state of every storage slot', () => {
  const source = fs.readFileSync(STORAGE_SOURCE_PATH, 'utf8');
  const burnStart = source.indexOf('const resetStorageOnBurn');
  const burnEnd = source.indexOf('return {', burnStart);
  const burnBody = source.slice(burnStart, burnEnd);

  for (const slot of STORAGE_SLOTS) {
    const setter = `set${pascalCase(slot)}(`;
    assert.ok(
      burnBody.includes(setter),
      `resetStorageOnBurn does not reset "${slot}" (missing ${setter}...)`,
    );
  }
});
