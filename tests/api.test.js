import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../server/index.js';
import { parseRepo, parseArchive } from '../server/github.js';
test('HTTP demo to analysis and explanation', async () => {
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((ok, fail) => {
      server.once('listening', ok);
      server.once('error', fail);
    });
    const root = 'http://127.0.0.1:' + server.address().port + '/api/';
    async function req(p, body) {
      let r = await fetch(
        root + p,
        body === undefined
          ? {}
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
      );
      return { status: r.status, body: await r.json() };
    }
    assert.equal((await req('health')).status, 200);
    const demo = (await req('demo')).body;
    const workspace = { ...demo.files, 'src/discount.js': demo.demoChange };
    const response = await req('analyze', { baseline: demo.files, workspace });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.summary, { changes: 1, direct: 1, transitive: 1 });
    assert.equal(
      (await req('explain', { changes: response.body.changes, impacts: response.body.impacts }))
        .status,
      200
    );
    assert.equal((await req('graph', { files: { '../unsafe.js': 'const a=1' } })).status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
test('GitHub URL validation', () => {
  assert.deepEqual(parseRepo('https://github.com/user/project.git'), {
    owner: 'user',
    repo: 'project',
  });
  assert.throws(() => parseRepo('https://github.com.evil.test/user/project'));
  assert.throws(() => parseRepo('http://github.com/user/project'));
});

test('public ZIP importer pins commit and enforces source filters and size limits', async () => {
  const archive = Buffer.from(
    'UEsDBBQAAAAIAOS5IV6FW4qnJQAAACYAAAARAAAAcmVwby1tYWluL21haW4ucHlLK8rPVchIzSlILVLIzC3ILypRSE7MSeYqKMrMK9EAMTU0NbkAUEsDBBQAAAAIAOS5IV5Ji1w7GAAAABYAAAATAAAAcmVwby1tYWluL2hlbHBlci5weUtJTVNITsxJ1tC04lIoSi0pLcpTMOQCAFBLAwQUAAAACADkuSFe2lWDQQ0AAAALAAAAEQAAAHJlcG8tbWFpbi9mb28ueHl6K84vLUpOVShJrSgBAFBLAwQUAAAACADkuSFecv3bbAQAAAACAAAAEwAAAHJlcG8tbWFpbi9waG90by5wbmdj+A8AUEsDBBQAAAAIAOS5IV6UrdFWFwAAABUAAAAOAAAAcmVwby1tYWluLy5lbnYLdnUOcg2xzcsv0U3LL9LNzC3ILyoBAFBLAwQUAAAACADkuSFe9jMi9QgAAAAGAAAAGQAAAHJlcG8tbWFpbi92ZW5kb3IvY2FjaGUuanMrS81LyS8CAFBLAwQUAAAACADkuSFe24ewAKMAAADxSQIAEAAAAHJlcG8tbWFpbi9iaWcuanPtwTEBAAAAwqCs61/CFl5AAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAxUEsBAhQDFAAAAAgA5LkhXoVbiqclAAAAJgAAABEAAAAAAAAAAAAAAIABAAAAAHJlcG8tbWFpbi9tYWluLnB5UEsBAhQDFAAAAAgA5LkhXkmLXDsYAAAAFgAAABMAAAAAAAAAAAAAAIABVAAAAHJlcG8tbWFpbi9oZWxwZXIucHlQSwECFAMUAAAACADkuSFe2lWDQQ0AAAALAAAAEQAAAAAAAAAAAAAAgAGdAAAAcmVwby1tYWluL2Zvby54eXpQSwECFAMUAAAACADkuSFecv3bbAQAAAACAAAAEwAAAAAAAAAAAAAAgAHZAAAAcmVwby1tYWluL3Bob3RvLnBuZ1BLAQIUAxQAAAAIAOS5IV6UrdFWFwAAABUAAAAOAAAAAAAAAAAAAACAAQ4BAAByZXBvLW1haW4vLmVudlBLAQIUAxQAAAAIAOS5IV72MyL1CAAAAAYAAAAZAAAAAAAAAAAAAACAAVEBAAByZXBvLW1haW4vdmVuZG9yL2NhY2hlLmpzUEsBAhQDFAAAAAgA5LkhXtuHsACjAAAA8UkCABAAAAAAAAAAAAAAAIABkAEAAHJlcG8tbWFpbi9iaWcuanNQSwUGAAAAAAcABwDBAQAAYQIAACgAMTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MA==',
    'base64'
  );
  const result = await parseArchive(archive);
  assert.equal(result.sha, '1234567890123456789012345678901234567890');
  assert.deepEqual(Object.keys(result.files).sort(), ['foo.xyz', 'helper.py', 'main.py']);
  assert.equal(result.partial, true);
  assert.equal(result.skipped, 1);
});
