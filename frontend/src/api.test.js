import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jsonObject, operation } from './api.js'

test('JSON fields accept objects and reject invalid shapes', () => {
 assert.deepEqual(jsonObject('{"weight_g":250}'), { weight_g: 250 })
 for (const input of ['null', '[]', '42', '"text"', '{']) assert.throws(() => jsonObject(input))
})
test('an uncertain operation keeps its key and event metadata across retries', () => {
 const memory = new Map()
 globalThis.sessionStorage = { getItem: k => memory.get(k) || null, setItem: (k,v) => memory.set(k,v), removeItem: k => memory.delete(k) }
 const input = { event_type: 'received' }
 const first = operation('event', input, body => ({ ...body, event_id: crypto.randomUUID(), occurred_at: new Date().toISOString() }))
 const retry = operation('event', input, () => { throw new Error('must not regenerate metadata') })
 assert.deepEqual(retry, first)
 const changed = operation('event', { event_type: 'shipped' })
 assert.notEqual(changed.key, first.key)
 sessionStorage.removeItem('event')
 assert.notEqual(operation('event', input).key, first.key)
 assert.notEqual(operation('another-user', input).key, first.key)
})
