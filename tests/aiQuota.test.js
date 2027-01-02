import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiReviewer } from '../server/aiQuota.js';

const report = (id, snippets = []) => ({
  changes: [{ id, type: 'MODIFIED' }],
  snippets,
  includeSnippets: !!snippets.length,
});

test('AI uses bounded rolling quota, caches repeats, and resets expired attempts', async () => {
  let time = 0;
  let calls = 0;
  const review = createAiReviewer({
    dailyLimit: 2,
    minuteLimit: 1,
    now: () => time,
    configured: () => true,
    generate: async () => {
      calls++;
      return { mode: 'gemini', text: 'AI review' };
    },
  });
  assert.equal((await review(report('a'))).mode, 'gemini');
  assert.equal((await review(report('a'))).cached, true);
  assert.equal((await review(report('b'))).reason, 'minute_limit');
  time += 60000;
  assert.equal((await review(report('b'))).mode, 'gemini');
  assert.equal((await review(report('c'))).reason, 'daily_limit');
  assert.equal(calls, 2);
  time += 86400000;
  assert.equal((await review(report('c'))).mode, 'gemini');
});

test('AI limits concurrent requests and provider-quota failures back off', async () => {
  let time = 0;
  let finish;
  const review = createAiReviewer({
    now: () => time,
    configured: () => true,
    generate: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const pending = review(report('a'));
  assert.equal((await review(report('b'))).reason, 'busy');
  finish({ mode: 'deterministic', reason: 'provider_quota', text: 'Fallback' });
  assert.equal((await pending).reason, 'provider_quota');
  assert.equal((await review(report('c'))).reason, 'cooldown');
  time += 60001;
  const next = review(report('c'));
  finish({ mode: 'gemini', text: 'AI review' });
  assert.equal((await next).mode, 'gemini');
});

test('source excerpt results are not cached, and missing key is local-only', async () => {
  let calls = 0;
  const review = createAiReviewer({
    configured: () => true,
    minuteLimit: 10,
    generate: async () => {
      calls++;
      return { mode: 'gemini', text: 'AI review' };
    },
  });
  const withSource = report('a', [{ file: 'a.js', before: 'a()', after: 'b()' }]);
  await review(withSource);
  assert.equal((await review(withSource)).cached, undefined);
  assert.equal(calls, 2);
  const noKey = createAiReviewer({
    configured: () => false,
    generate: async () => assert.fail('provider called'),
  });
  assert.equal((await noKey(report('a'))).reason, 'not_configured');
});
