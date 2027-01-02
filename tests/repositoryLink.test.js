import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDirectLink, makeDirectLink } from '../src/repositoryLink.js';

test('repository short link automatically targets the original GitHub owner and repo', () => {
  for (const host of ['gitImpact.com', 'impactlens-0xyj.onrender.com']) {
    assert.deepEqual(parseDirectLink('https://' + host + '/owner/my-project/'), {
      githubUrl: 'https://github.com/owner/my-project',
      ref: '',
    });
  }
  assert.deepEqual(parseDirectLink('https://gitimpact.com/Owner/Repo.git?ref=feature%2Fapi'), {
    githubUrl: 'https://github.com/Owner/Repo',
    ref: 'feature/api',
  });
});

test('share link uses the active app domain, with optional encoded ref', () => {
  assert.equal(
    makeDirectLink('https://gitimpact.com', 'Owner/Repo', 'develop'),
    'https://gitimpact.com/Owner/Repo?ref=develop'
  );
  assert.equal(
    makeDirectLink('https://impactlens-0xyj.onrender.com', 'Owner/Repo'),
    'https://impactlens-0xyj.onrender.com/Owner/Repo'
  );
  assert.equal(
    makeDirectLink('https://gitimpact.com', 'Owner/Repo', 'feature/api'),
    'https://gitimpact.com/Owner/Repo?ref=feature%2Fapi'
  );
});

test('invalid paths never become auto-import targets', () => {
  assert.equal(parseDirectLink('https://gitimpact.com/'), null);
  assert.equal(parseDirectLink('https://gitimpact.com/owner/repo/tree/main'), null);
  assert.equal(parseDirectLink('https://gitimpact.com/%2Fmalicious/repo'), null);
  assert.equal(makeDirectLink('https://gitimpact.com', 'owner/..'), null);
});
