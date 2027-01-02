const validSegment = (value) =>
  typeof value === 'string' && /^[\w.-]+$/.test(value) && value !== '.' && value !== '..';

const validRef = (value) =>
  typeof value === 'string' && value.length <= 200 && !/[\u0000-\u001f]/.test(value);

function repositoryParts(parts) {
  if (parts.length !== 2 || !parts.every(validSegment)) return null;
  const repo = parts[1].replace(/\.git$/i, '');
  return validSegment(repo) ? [parts[0], repo] : null;
}

// Accept the repository root, a commit, or normal GitHub branch/file pages.
// An explicit ?ref=... supports multi-segment branch names unambiguously.
export function parseDirectLink(href) {
  try {
    const url = new URL(href);
    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const parts = repositoryParts(segments.slice(0, 2));
    if (!parts) return null;
    const [kind, target, ...rest] = segments.slice(2);
    let ref = url.searchParams.get('ref') || '';
    if (kind === 'commit') {
      if (!target || !/^[a-f0-9]{7,40}$/i.test(target) || rest.length) return null;
      // A commit URL always identifies this exact snapshot.
      ref = target;
    } else if (kind === 'tree' || kind === 'blob') {
      if (!target || (kind === 'blob' && !rest.length)) return null;
      ref = ref || target;
    } else if (kind !== undefined) {
      return null;
    }
    if (!validRef(ref)) return null;
    return { githubUrl: 'https://github.com/' + parts.join('/'), ref };
  } catch {
    return null;
  }
}

export function parseGitHubLink(input) {
  try {
    const url = new URL(input.trim());
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'github.com' ||
      url.port ||
      url.username ||
      url.password
    )
      return null;
    return parseDirectLink(url.href);
  } catch {
    return null;
  }
}

export function makeDirectLink(origin, repository, ref = '') {
  const parts = repositoryParts(repository.split('/'));
  if (!parts || !validRef(ref)) return null;
  const url = new URL('/' + parts.map(encodeURIComponent).join('/'), origin);
  if (ref && ref !== 'HEAD') url.searchParams.set('ref', ref);
  return url.href;
}
