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

test('structured AI findings use known evidence and static risk, not invented targets', async () => {
  const ai = {
    summary: 'The signature change may break a direct caller.',
    findings: [
      {
        target: 'b.js::g',
        why: 'Old call omits y.',
        mitigation: 'Provide a default.',
        test: 'Call g with old input.',
        evidence: ['a.js::f', 'unknown.js'],
        risk: 'Critical',
      },
      {
        target: 'unknown.js',
        why: 'Invented',
        mitigation: 'Invented',
        test: 'Invented',
        evidence: [],
      },
    ],
    limitations: ['Runtime tests are still needed.'],
  };
  const result = await explainReport(report, {
    key: 'fake-test-key',
    request: async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(ai) }] } }] }),
    }),
  });
  assert.equal(result.mode, 'gemini');
  assert.equal(result.analysis.findings.length, 1);
  assert.equal(result.analysis.findings[0].risk, 'High');
  assert.deepEqual(result.analysis.findings[0].evidence, ['a.js::f']);
  assert.match(result.analysis.findings[0].test, /old input/);
});

test('source excerpts require explicit consent and sensitive files are omitted', async () => {
  const sent = [];
  const request = async (url, options) => {
    sent.push(JSON.parse(JSON.parse(options.body).contents[0].parts[0].text));
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'Review' }] } }] }),
    };
  };
  const snippets = [
    { file: 'a.js', before: 'const password = "plainsecret";', after: 'const x = 1;' },
    { file: '.env', before: 'SECRET=private', after: '' },
  ];
  await explainReport({ ...report, snippets }, { key: 'fake', request });
  await explainReport({ ...report, snippets, includeSnippets: true }, { key: 'fake', request });
  assert.deepEqual(sent[0].snippets, []);
  assert.equal(sent[1].snippets.length, 1);
  assert.doesNotMatch(JSON.stringify(sent[1]), /plainsecret|SECRET=private/);
});

test('no change does not call the provider', async () => {
  const r = await explainReport(
    {},
    { key: 'fake', request: async () => assert.fail('provider called') }
  );
  assert.equal(r.reason, 'no_changes');
});
