const validSegment = (value) =>
  typeof value === 'string' && /^[\w.-]+$/.test(value) && value !== '.' && value !== '..';

function repositoryParts(pathname) {
  try {
    const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.length !== 2 || !parts.every(validSegment)) return null;
    const repo = parts[1].replace(/\.git$/i, '');
    return validSegment(repo) ? [parts[0], repo] : null;
  } catch {
    return null;
  }
}

// The current host may be Render or a future verified custom domain.
export function parseDirectLink(href) {
  try {
    const url = new URL(href);
    const parts = repositoryParts(url.pathname);
    if (!parts) return null;
    return {
      githubUrl: 'https://github.com/' + parts.join('/'),
      ref: url.searchParams.get('ref') || '',
    };
  } catch {
    return null;
  }
}

export function makeDirectLink(origin, repository, ref = '') {
  const parts = repositoryParts('/' + repository);
  if (!parts) return null;
  const url = new URL('/' + parts.map(encodeURIComponent).join('/'), origin);
  if (ref && ref !== 'HEAD') url.searchParams.set('ref', ref);
  return url.href;
}
