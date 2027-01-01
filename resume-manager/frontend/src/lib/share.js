// Text shared into the app from a phone (see public/manifest.webmanifest). It is
// kept for the session so that it survives signing in first.
const KEY = 'shared-post';

export function captureSharedPost(location = window.location, storage = window.sessionStorage) {
  if (location.pathname !== '/share') return;
  const params = new URLSearchParams(location.search);
  const parts = ['title', 'text', 'url'].map((name) => params.get(name)?.trim()).filter(Boolean);
  const shared = parts.filter((part, i) => !parts.some((other, j) => j !== i && other.includes(part) && (other !== part || j < i)));
  if (shared.length) storage.setItem(KEY, shared.join('\n').slice(0, 20000));
}

export const sharedPost = () => window.sessionStorage.getItem(KEY) || '';
export const clearSharedPost = () => window.sessionStorage.removeItem(KEY);
