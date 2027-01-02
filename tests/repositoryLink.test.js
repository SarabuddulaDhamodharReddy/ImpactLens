import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDirectLink, makeDirectLink, parseGitHubLink } from '../src/repositoryLink.js';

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
  assert.equal(parseDirectLink('https://gitimpact.com/owner/repo/commit/not-a-sha'), null);
  assert.equal(parseDirectLink('https://gitimpact.com/owner/repo/issues/1'), null);
  assert.equal(parseDirectLink('https://gitimpact.com/%2Fmalicious/repo'), null);
  assert.equal(makeDirectLink('https://gitimpact.com', 'owner/..'), null);
});

test('commit URLs open the exact immutable repository snapshot', () => {
  const sha = 'a2f995d079b5279a5875c4463c82a9360d4456ee';
  const expected = {
    githubUrl: 'https://github.com/SarabuddulaDhamodharReddy/ImpactLens',
    ref: sha,
  };
  assert.deepEqual(
    parseDirectLink(
      'https://impactlens-0xyj.onrender.com/SarabuddulaDhamodharReddy/ImpactLens/commit/' + sha
    ),
    expected
  );
  assert.deepEqual(
    parseGitHubLink('https://github.com/SarabuddulaDhamodharReddy/ImpactLens/commit/' + sha),
    expected
  );
});
test('branch and file routes import the repository at their ref', () => {
  assert.deepEqual(parseDirectLink('https://gitimpact.com/owner/repo/tree/develop'), {
    githubUrl: 'https://github.com/owner/repo',
    ref: 'develop',
  });
  assert.deepEqual(parseDirectLink('https://gitimpact.com/owner/repo/blob/main/src/index.js'), {
    githubUrl: 'https://github.com/owner/repo',
    ref: 'main',
  });
  assert.deepEqual(parseGitHubLink('https://github.com/owner/repo/tree/feature%2Fapi'), {
    githubUrl: 'https://github.com/owner/repo',
    ref: 'feature/api',
  });
  assert.equal(parseGitHubLink('https://github.com.evil.test/owner/repo'), null);
});
