import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_ROOT } from './config.ts';

export type TrackerCategory =
  | 'Analytics'
  | 'Advertising'
  | 'Social & Pixels'
  | 'Fingerprinting'
  | 'Third-Party Scripts'
  | 'Page Scripts'
  | 'Media';

export interface TrackerRule {
  category: TrackerCategory;
  reason: string;
  estimatedBytes: number;
}

export interface StrippedParamEntry {
  name: string;
  valuePreview: string;
  source: 'request' | 'link';
}

interface RawShieldRulesFile {
  trackerRules: {
    domains: string[];
    domainPrefixes?: string[];
    category: TrackerCategory;
    reason: string;
    estimatedBytes: number;
  }[];
  trackingQueryParams: string[];
  cosmeticAdSelectors: string[];
}

function loadShieldRules(): RawShieldRulesFile {
  const rulesPath = path.join(WORKSPACE_ROOT, 'shared', 'shield-rules.json');
  const raw = fs.readFileSync(rulesPath, 'utf8');
  return JSON.parse(raw) as RawShieldRulesFile;
}

const RAW_RULES = loadShieldRules();

// Suffix-map matching (same semantics as the Rust shield): exact host or any
// parent domain. A Map keeps per-request checks O(labels) instead of testing a
// multi-thousand-alternative RegExp per group.
const TRACKER_DOMAIN_RULES = new Map<string, TrackerRule>();
const TRACKER_PREFIX_RULES: { prefix: string; rule: TrackerRule }[] = [];

for (const group of RAW_RULES.trackerRules) {
  const rule: TrackerRule = {
    category: group.category,
    reason: group.reason,
    estimatedBytes: group.estimatedBytes,
  };
  for (const domain of group.domains) {
    TRACKER_DOMAIN_RULES.set(domain.toLowerCase(), rule);
  }
  for (const prefix of group.domainPrefixes ?? []) {
    TRACKER_PREFIX_RULES.push({ prefix: prefix.toLowerCase(), rule });
  }
}

export const TRACKING_QUERY_PARAMS = new Set(
  RAW_RULES.trackingQueryParams.map((param) => param.toLowerCase()),
);

export const COSMETIC_AD_SELECTORS: string[] = RAW_RULES.cosmeticAdSelectors;

export function stripTrackingQueryParams(
  urlObj: URL,
  source: 'request' | 'link',
  outList: StrippedParamEntry[],
): URL {
  const cleaned = new URL(urlObj.toString());
  const keys = Array.from(cleaned.searchParams.keys());
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (TRACKING_QUERY_PARAMS.has(lower) || lower.startsWith('utm_')) {
      const val = cleaned.searchParams.get(key) || '';
      outList.push({
        name: key,
        valuePreview: val.length > 28 ? `${val.slice(0, 28)}...` : val,
        source,
      });
      cleaned.searchParams.delete(key);
    }
  }
  return cleaned;
}

export function matchTrackerHost(hostname: string, fullUrl: string): TrackerRule | null {
  const host = hostname.toLowerCase();
  let candidate = host;
  while (candidate) {
    const rule = TRACKER_DOMAIN_RULES.get(candidate);
    if (rule) {
      return rule;
    }
    const dot = candidate.indexOf('.');
    if (dot === -1) break;
    candidate = candidate.slice(dot + 1);
  }
  for (const { prefix, rule } of TRACKER_PREFIX_RULES) {
    if (host.startsWith(prefix) || host.includes(`.${prefix}`)) {
      return rule;
    }
  }
  if (/\/(pixel|beacon|collect|analytics|track|telemetry|impression)(\.|\/|\?|$)/i.test(fullUrl)) {
    return {
      category: 'Analytics',
      reason: 'Tracking beacon or analytics endpoint pattern',
      estimatedBytes: 18000,
    };
  }
  return null;
}
