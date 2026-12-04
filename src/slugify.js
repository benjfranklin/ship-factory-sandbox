// Turns a title into a URL slug: lower-case, accents removed, runs of
// anything other than letters and digits become a single hyphen.

export function slugify(text) {
  return String(text)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
