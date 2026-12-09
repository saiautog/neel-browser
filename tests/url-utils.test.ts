import assert from 'node:assert/strict';
import test from 'node:test';
import { stripTrackingParamsFromUrl } from '../src/utils/browserHelpers';

test('stripTrackingParamsFromUrl removes tracking query parameters', () => {
  assert.equal(
    stripTrackingParamsFromUrl('https://example.com/?utm_source=foo&utm_campaign=bar'),
    'https://example.com/',
  );
});

test('stripTrackingParamsFromUrl strips utm_* and known tracking params', () => {
  assert.equal(
    stripTrackingParamsFromUrl(
      'https://example.com/page?utm_source=newsletter&utm_medium=email&fbclid=123&gclid=abc&normal=keep',
    ),
    'https://example.com/page?normal=keep',
  );
});

test('stripTrackingParamsFromUrl leaves normal URLs untouched', () => {
  assert.equal(
    stripTrackingParamsFromUrl('https://example.com/page?a=1&b=2'),
    'https://example.com/page?a=1&b=2',
  );
  assert.equal(stripTrackingParamsFromUrl('https://example.com/page'), 'https://example.com/page');
});

test('stripTrackingParamsFromUrl preserves hash and keeps non-tracking params', () => {
  assert.equal(
    stripTrackingParamsFromUrl('https://example.com/page?utm_source=x&id=7#section'),
    'https://example.com/page?id=7#section',
  );
});

test('stripTrackingParamsFromUrl handles URLs without query', () => {
  assert.equal(stripTrackingParamsFromUrl('https://example.com'), 'https://example.com/');
  assert.equal(stripTrackingParamsFromUrl('https://example.com/'), 'https://example.com/');
});

test('stripTrackingParamsFromUrl strips all known tracking parameters', () => {
  const url =
    'https://example.com/p?utm_source=s&utm_medium=m&utm_campaign=c&utm_term=t&utm_content=ci&fbclid=f&gclid=g&gbraid=gb&wbraid=wb&dclid=dc&msclkid=mc&mc_cid=mcid&mc_eid=meid&igshid=ig&yclid=yc&_hsenc=hs&_hsmi=hsi&mkt_tok=mt&vero_id=vi&s_cid=sc&ref_src=rs&ref_url=ru&si=si&oly_anon_id=oa&oly_enc_id=oe&_openstat=os&rb_clickid=rc&normal=keep';
  assert.equal(stripTrackingParamsFromUrl(url), 'https://example.com/p?normal=keep');
});
