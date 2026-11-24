export async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } })
  if (response.status === 204) return null
  const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(body.message || 'Request failed. Please try again.'), { status: response.status })
  return body
}
export function jsonObject(text) {
  let value
  try { value = JSON.parse(text) } catch { throw new Error('Please enter valid JSON.') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON must be an object, for example {"color": "blue"}.')
  return value
}
// Persist an operation before sending it. Retrying an identical operation after a
// lost response (including a page reload) uses the original key and timestamp.
export function operation(slot, input, makeBody = x => x) {
  const fingerprint = JSON.stringify(input)
  let previous
  try { previous = JSON.parse(sessionStorage.getItem(slot)) } catch { /* no saved operation */ }
  if (previous?.fingerprint === fingerprint) return previous
  const next = { fingerprint, key: crypto.randomUUID(), body: makeBody(input) }
  sessionStorage.setItem(slot, JSON.stringify(next))
  return next
}
