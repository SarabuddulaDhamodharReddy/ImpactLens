import test from 'node:test';
import assert from 'node:assert/strict';
import { explainReport } from '../server/explanations.js';
const report = {
  changes: [
    {
      id: 'a.js::f',
      type: 'MODIFIED',
      signatureChanged: true,
      previousSignature: 'f(x)',
      signature: 'f(x,y)',
    },
  ],
  impacts: [{ id: 'b.js::g', level: 'direct', risk: 'High', path: ['b.js::g', 'a.js::f'] }],
  modules: [
    {
      file: 'a.js',
      risk: 'High',
      label: 'Entry-point dependency affected',
      entryPoints: ['main.js'],
      suggestions: ['Add a compatibility wrapper.'],
    },
  ],
};
test('rule-based explanation includes actual module and contract evidence without API', async () => {
  const r = await explainReport(report, { key: '' });
  assert.equal(r.mode, 'deterministic');
  assert.match(r.text, /compatibility wrapper/);
  assert.match(r.text, /f\(x,y\)/);
  assert.match(r.text, /b.js::g → a.js::f/);
});
test('model integration transmits bounded evidence with source opt-in and safe system instruction', async () => {
  let body;
  const r = await explainReport(report, {
    key: 'fake-test-key',
    model: 'model-test',
    request: async (url, options) => {
      body = JSON.parse(options.body);
      assert.equal(options.headers['x-goog-api-key'], 'fake-test-key');
      assert.ok(url.endsWith('model-test:generateContent'));
      return {
        ok: true,
        json: async () => ({
          candidates: [
            { content: { parts: [{ text: 'Add a compatible default and test the caller.' }] } },
          ],
        }),
      };
    },
  });
  assert.equal(r.mode, 'gemini');
  assert.ok(body.systemInstruction.parts[0].text.includes('untrusted data'));
  assert.deepEqual(JSON.parse(body.contents[0].parts[0].text).snippets, []);
});
test('provider failure preserves working guidance without exposing provider errors', async () => {
  const r = await explainReport(report, {
    key: 'fake-test-key',
    request: async () => ({ ok: false, status: 429 }),
  });
  assert.equal(r.mode, 'deterministic');
  assert.ok(r.warning);
  assert.match(r.text, /compatibility wrapper/);
});
