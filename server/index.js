import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { analyze, buildGraph } from './analyzer.js';
import { importRepo } from './github.js';
import { prepareLanguages } from './languages.js';
import { acceptableSource } from './modules.js';
import { createAiReviewer } from './aiQuota.js';
import { DEFAULT_GEMINI_MODEL } from './explanations.js';
import { demo, demoChange } from './demo.js';
const app = express();
const reviewWithAI = createAiReviewer();
app.use(express.json({ limit: '8mb' }));
// Do not allow source snapshots or analysis responses to be stored in intermediary caches.
app.use('/api', (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
app.get('/api/health', (q, r) =>
  r.json({
    status: 'ok',
    ai: process.env.GEMINI_API_KEY ? 'configured' : 'not configured',
    aiModel: process.env.GEMINI_API_KEY ? process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL : null,
    database: mongoose.connection.readyState === 1 ? 'connected' : 'optional / disabled',
  })
);
app.get('/api/demo', (q, r) => r.json({ name: 'Demo / Store checkout', files: demo, demoChange }));
function validate(files) {
  if (!files || typeof files !== 'object' || Array.isArray(files))
    throw new Error('Files must be a path-to-source object.');
  const entries = Object.entries(files);
  if (entries.length > 300) throw new Error('Maximum 300 files.');
  let size = 0;
  for (const [p, s] of entries) {
    if (
      typeof s !== 'string' ||
      p.length > 250 ||
      p.startsWith('/') ||
      p.split('/').includes('..') ||
      p.includes('\\') ||
      !acceptableSource(s)
    )
      throw new Error('Invalid or binary source file: ' + p);
    size += Buffer.byteLength(s);
  }
  if (size > 4_000_000) throw new Error('Maximum 4 MB source per snapshot.');
  return files;
}
const Analysis = mongoose.model(
  'Analysis',
  new mongoose.Schema(
    {
      name: String,
      createdAt: { type: Date, default: Date.now },
      summary: Object,
      changes: Array,
      impacts: Array,
      changedFiles: Array,
      affectedFiles: Array,
    },
    { versionKey: false }
  )
);
app.post('/api/repositories/import', async (q, r) => {
  try {
    r.json(await importRepo(q.body.url, q.body.ref));
  } catch (e) {
    r.status(400).json({ error: e.message });
  }
});
app.post('/api/graph', async (q, r) => {
  try {
    const files = validate(q.body.files);
    await prepareLanguages(files);
    r.json(buildGraph(files));
  } catch (e) {
    r.status(400).json({ error: e.message });
  }
});
app.post('/api/analyze', async (q, r) => {
  try {
    const baseline = validate(q.body.baseline),
      workspace = validate(q.body.workspace);
    await prepareLanguages({ ...baseline, ...workspace });
    const result = analyze(baseline, workspace);
    if (mongoose.connection.readyState === 1 && q.body.save === true) {
      const report = await Analysis.create({
        name: q.body.name,
        summary: result.summary,
        changes: result.changes,
        impacts: result.impacts,
        changedFiles: result.changedFiles,
        affectedFiles: result.affectedFiles,
      });
      result.reportId = report.id;
    }
    r.json(result);
  } catch (e) {
    r.status(400).json({ error: e.message });
  }
});
app.get('/api/reports', async (q, r) => {
  if (mongoose.connection.readyState !== 1) return r.json([]);
  r.json(await Analysis.find().sort({ createdAt: -1 }).limit(20).lean());
});
app.post('/api/explain', async (q, r) => {
  const {
    changes = [],
    impacts = [],
    modules = [],
    moduleImpacts = [],
    warnings = [],
    snippets = [],
    includeSnippets = false,
  } = q.body || {};
  if (
    !Array.isArray(changes) ||
    !Array.isArray(impacts) ||
    !Array.isArray(modules) ||
    !Array.isArray(moduleImpacts) ||
    !Array.isArray(warnings) ||
    !Array.isArray(snippets)
  )
    return r.status(400).json({ error: 'Invalid report' });
  r.json(
    await reviewWithAI({
      changes,
      impacts,
      modules,
      moduleImpacts,
      warnings,
      snippets,
      includeSnippets,
    })
  );
});
app.use(express.static(path.resolve('dist')));
app.get(/.*/, (q, r) => r.sendFile(path.resolve('dist/index.html')));
export { app };
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.env.MONGODB_URI)
    await mongoose
      .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
      .catch((e) => console.warn('MongoDB unavailable:', e.message));
  app.listen(process.env.PORT || 3001, () => console.log('ImpactLens API ready'));
}
