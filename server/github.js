import yauzl from 'yauzl';
import { sourceFile, acceptableSource } from './modules.js';
import { languageFor } from './languages.js';
const api = 'https://api.github.com';
const cap = 4_000_000,
  maxFiles = 200,
  maxFile = 150_000,
  archiveCap = 20_000_000;
export function parseRepo(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    throw new Error('Enter a valid GitHub repository URL.');
  }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port)
    throw new Error('Only HTTPS github.com repository URLs are accepted.');
  const a = u.pathname.split('/').filter(Boolean);
  if (
    a.length !== 2 ||
    !a.every((v) => /^[\w.-]+$/.test(v)) ||
    a.some((v) => v === '.' || v === '..')
  )
    throw new Error('Use https://github.com/owner/repository.');
  return { owner: a[0], repo: a[1].replace(/\.git$/, '') };
}
const excluded = (p) =>
  /(?:^|\/)(?:node_modules|dist|build|vendor|coverage|\.git)(?:\/|$)/.test(p) || !sourceFile(p);
async function request(p) {
  const r = await fetch(api + p, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ImpactLens',
      ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok)
    throw new Error(
      'GitHub API ' +
        r.status +
        (r.status === 403 ? ' — configure a read-only token or retry after rate reset.' : '')
    );
  return r.json();
}
export async function parseArchive(buffer) {
  if (buffer.length > archiveCap) throw new Error('Archive exceeds the 20 MB compressed limit.');
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
      (err, zip) => {
        if (err) return reject(err);
        const entries = [];
        let skipped = 0,
          finished = false;
        const fail = (e) => {
          if (!finished) {
            finished = true;
            zip.close();
            reject(e);
          }
        };
        zip.on('error', fail);
        zip.on('entry', (e) => {
          const parts = e.fileName.split('/'),
            file = parts.slice(1).join('/'),
            mode = (e.externalFileAttributes >>> 16) & 0xf000;
          if (
            file &&
            !file.endsWith('/') &&
            !parts.includes('..') &&
            !file.startsWith('/') &&
            !file.includes('\\') &&
            mode !== 0xa000 &&
            !excluded(file)
          ) {
            if (e.uncompressedSize <= maxFile) entries.push({ entry: e, file });
            else skipped++;
          }
          // Avoid scanning unbounded archive metadata.
          if (entries.length > 10000)
            return fail(new Error('Archive contains too many source entries.'));
          zip.readEntry();
        });
        // The zip must remain open while we open entries after collecting metadata.
        // yauzl's autoClose=false when fromBuffer() is used.
        zip.once('end', async () => {
          try {
            entries.sort(
              (a, b) =>
                Number(!!languageFor(b.file)) - Number(!!languageFor(a.file)) ||
                a.file.localeCompare(b.file)
            );
            const files = {};
            let used = 0;
            for (const { entry, file } of entries) {
              if (Object.keys(files).length >= maxFiles || used + entry.uncompressedSize > cap) {
                skipped++;
                continue;
              }
              const stream = await new Promise((ok, no) =>
                zip.openReadStream(entry, (e, s) => (e ? no(e) : ok(s)))
              );
              const bytes = [];
              for await (const c of stream) bytes.push(c);
              const raw = Buffer.concat(bytes),
                source = raw.toString('utf8');
              if (acceptableSource(source)) {
                files[file] = source;
                used += raw.length;
              }
            }
            finished = true;
            const sha = /^[0-9a-f]{40}$/i.test(zip.comment || '') ? zip.comment : null;
            zip.close();
            resolve({ files, skipped, partial: skipped > 0, sha });
          } catch (e) {
            fail(e);
          }
        });
        zip.readEntry();
      }
    );
  });
}
async function archiveImport(owner, repo, ref) {
  const r = await fetch(
    'https://codeload.github.com/' +
      owner +
      '/' +
      repo +
      '/zip/' +
      encodeURIComponent(ref || 'HEAD'),
    { headers: { 'User-Agent': 'ImpactLens' }, signal: AbortSignal.timeout(25000) }
  );
  if (!r.ok)
    throw Error(
      'GitHub archive request returned ' +
        r.status +
        '. Verify the repository is public and the ref exists.'
    );
  if (Number(r.headers.get('content-length')) > archiveCap)
    throw Error('Repository archive exceeds the supported compressed size.');
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > archiveCap) throw Error('Repository archive exceeds the 20 MB compressed limit.');
    chunks.push(Buffer.from(chunk));
  }
  const result = await parseArchive(Buffer.concat(chunks));
  return { ...result, name: owner + '/' + repo, ref: ref || 'HEAD', method: 'public archive' };
}
async function apiImport(owner, repo, ref) {
  const base = '/repos/' + owner + '/' + repo,
    meta = await request(base);
  if (meta.private) throw new Error('Only public repositories are supported by this importer.');
  const commit = await request(base + '/commits/' + encodeURIComponent(ref || meta.default_branch));
  const t = await request(base + '/git/trees/' + commit.commit.tree.sha + '?recursive=1');
  if (t.truncated) throw new Error('Repository tree exceeds the supported import size.');
  const entries = t.tree
    .filter((x) => x.type === 'blob' && !excluded(x.path) && x.size <= maxFile)
    .sort(
      (a, b) =>
        Number(!!languageFor(b.path)) - Number(!!languageFor(a.path)) ||
        a.path.localeCompare(b.path)
    );
  const max = process.env.GITHUB_TOKEN ? 200 : 35,
    selected = [];
  let bytes = 0;
  for (const e of entries) {
    if (selected.length >= max || bytes + e.size > cap) continue;
    selected.push(e);
    bytes += e.size;
  }
  const files = {};
  for (let i = 0; i < selected.length; i += 5)
    await Promise.all(
      selected.slice(i, i + 5).map(async (e) => {
        let b = await request(base + '/git/blobs/' + e.sha);
        if (b.encoding === 'base64') {
          const source = Buffer.from(b.content, 'base64').toString('utf8');
          if (acceptableSource(source)) files[e.path] = source;
        }
      })
    );
  return {
    name: owner + '/' + repo,
    sha: commit.sha,
    ref: ref || meta.default_branch,
    files,
    partial: entries.length > selected.length,
    skipped: Math.max(0, entries.length - selected.length),
    method: 'GitHub API',
  };
}
export async function importRepo(input, ref) {
  const { owner, repo } = parseRepo(input);
  if (
    ref !== undefined &&
    (typeof ref !== 'string' || ref.length > 200 || /[\u0000-\u001f]/.test(ref))
  )
    throw Error('Invalid GitHub ref.');
  // Official public archive download avoids per-file API requests and needs no key.
  try {
    return await archiveImport(owner, repo, ref);
  } catch (archiveError) {
    if (process.env.GITHUB_TOKEN) return apiImport(owner, repo, ref);
    throw archiveError;
  }
}
