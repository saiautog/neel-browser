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
  pattern: RegExp;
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function loadShieldRules(): RawShieldRulesFile {
  const rulesPath = path.join(WORKSPACE_ROOT, 'shared', 'shield-rules.json');
  const raw = fs.readFileSync(rulesPath, 'utf8');
  return JSON.parse(raw) as RawShieldRulesFile;
}

const RAW_RULES = loadShieldRules();

export const TRACKER_RULES: TrackerRule[] = RAW_RULES.trackerRules.map((group) => {
  const parts = [
    ...group.domains.map((domain) => escapeRegex(domain)),
    ...(group.domainPrefixes ?? []).map((prefix) => `${escapeRegex(prefix)}.*`),
  ];
  return {
    pattern: new RegExp(`(^|\\.)(${parts.join('|')})$`, 'i'),
    category: group.category,
    reason: group.reason,
    estimatedBytes: group.estimatedBytes,
  };
});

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
  for (const rule of TRACKER_RULES) {
    if (rule.pattern.test(hostname)) {
      return rule;
    }
  }
  if (/\/(pixel|beacon|collect|analytics|track|telemetry|impression)(\.|\/|\?|$)/i.test(fullUrl)) {
    return {
      pattern: /.*/,
      category: 'Analytics',
      reason: 'Tracking beacon or analytics endpoint pattern',
      estimatedBytes: 18000,
    };
  }
  return null;
}
