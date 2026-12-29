/**
 * Random, never counted up: learners' answers and XP are stored under these ids, so an id must not
 * come back for something else after a deletion. `getRandomValues` also works off HTTPS, unlike
 * `randomUUID`.
 */
export function randomId(prefix: string, length: number): string {
  const values = crypto.getRandomValues(new Uint8Array(length));
  return prefix + Array.from(values, (v) => (v % 36).toString(36)).join('');
}
