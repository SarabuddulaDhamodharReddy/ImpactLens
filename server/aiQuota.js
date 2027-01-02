import { createHash } from 'node:crypto';
import { explainReport, explanationEvidence, ruleBased } from './explanations.js';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const CACHE_TTL = 60 * MINUTE;

// Conservative, process-local limits for the single-instance free demo.
// The provider's own project quota remains the hard limit across restarts.
export function createAiReviewer({
  dailyLimit = Math.min(20, Math.max(1, Number(process.env.GEMINI_DAILY_LIMIT) || 10)),
  minuteLimit = 2,
  now = Date.now,
  generate = explainReport,
  configured = () => Boolean(process.env.GEMINI_API_KEY),
} = {}) {
  const attempts = [];
  const cache = new Map();
  let active = false;
  let cooldownUntil = 0;

  return async function review(report) {
    const facts = explanationEvidence(report);
    const fallback = (reason, warning) => ({
      mode: 'deterministic',
      reason,
      text: ruleBased(facts),
      ...(warning ? { warning } : {}),
    });

    if (!configured()) return fallback('not_configured');
    if (!facts.changes.length && !facts.modules.length) return fallback('no_changes');

    const time = now();
    while (attempts.length && time - attempts[0] >= DAY) attempts.shift();
    // Do not cache source excerpts or AI answers derived from them.
    const cacheKey = facts.snippets.length
      ? null
      : createHash('sha256').update(JSON.stringify(facts)).digest('hex');
    const hit = cacheKey && cache.get(cacheKey);
    if (hit && time - hit.time < CACHE_TTL) return { ...hit.result, cached: true };
    if (hit) cache.delete(cacheKey);

    if (time < cooldownUntil)
      return fallback(
        'cooldown',
        'Gemini is cooling down after a provider limit; try again later.'
      );
    if (attempts.length >= dailyLimit)
      return fallback(
        'daily_limit',
        'The shared AI allowance has been used. Static analysis still works.'
      );
    if (attempts.filter((t) => time - t < MINUTE).length >= minuteLimit)
      return fallback('minute_limit', 'AI request limit reached. Try again in about a minute.');
    if (active) return fallback('busy', 'Gemini is reviewing another report. Try again shortly.');

    attempts.push(time);
    active = true;
    try {
      const result = await generate(report);
      if (result.reason === 'provider_quota') cooldownUntil = now() + MINUTE;
      if (result.reason === 'provider_access') cooldownUntil = now() + 5 * MINUTE;
      if (result.mode === 'gemini' && cacheKey) {
        if (cache.size >= 32) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, { time: now(), result });
      }
      return result;
    } catch {
      return fallback('provider_unavailable', 'Gemini is unavailable; showing static guidance.');
    } finally {
      active = false;
    }
  };
}
