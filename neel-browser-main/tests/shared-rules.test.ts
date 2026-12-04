import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RULES_PATH = path.resolve(__dirname, '..', 'shared', 'shield-rules.json');

interface ShieldRulesJson {
  trackerRules: {
    domains: string[];
    domainPrefixes?: string[];
    category: string;
    reason: string;
    estimatedBytes: number;
  }[];
  trackingQueryParams: string[];
  cosmeticAdSelectors: string[];
}

test('shared/shield-rules.json is valid and free of empty or duplicate entries', () => {
  const raw = fs.readFileSync(RULES_PATH, 'utf8');
  const parsed = JSON.parse(raw) as ShieldRulesJson;

  assert.ok(Array.isArray(parsed.trackerRules) && parsed.trackerRules.length > 0);
  assert.ok(Array.isArray(parsed.trackingQueryParams) && parsed.trackingQueryParams.length > 0);
  assert.ok(Array.isArray(parsed.cosmeticAdSelectors) && parsed.cosmeticAdSelectors.length > 0);

  const seenDomains = new Set<string>();
  for (const group of parsed.trackerRules) {
    assert.ok(group.domains.length > 0);
    assert.ok(group.estimatedBytes > 0);
    for (const domain of group.domains) {
      const norm = domain.trim().toLowerCase();
      assert.equal(domain, norm, `Domain should be trimmed lowercase: ${domain}`);
      assert.ok(!seenDomains.has(norm), `Duplicate tracker domain: ${norm}`);
      seenDomains.add(norm);
    }
  }

  const seenParams = new Set<string>();
  for (const param of parsed.trackingQueryParams) {
    const norm = param.trim().toLowerCase();
    assert.ok(norm.length > 0);
    assert.ok(!seenParams.has(norm), `Duplicate tracking query param: ${norm}`);
    seenParams.add(norm);
  }
});
