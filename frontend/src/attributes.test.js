import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attributesFromRows } from './attributes.js'

test('parameter values remain strings, preserving leading zeroes and JSON-like text', () => {
  assert.deepEqual(attributesFromRows([
    { key: ' Color ', value: 'Blue' },
    { key: 'code', value: '0012' },
    { key: 'enabled', value: 'false' },
    { key: 'details', value: '{"size":42}' },
  ]), { Color: 'Blue', code: '0012', enabled: 'false', details: '{"size":42}' })
})
test('blank rows are ignored, empty string values are preserved, incomplete names are rejected', () => {
  assert.deepEqual(attributesFromRows([{ key: ' ', value: '' }]), {})
  assert.deepEqual(attributesFromRows([{ key: 'note', value: '' }]), { note: '' })
  assert.throws(() => attributesFromRows([{ key: ' ', value: 'Blue' }]), /parameter name/)
})
test('duplicate names cannot silently overwrite attributes', () => {
  assert.throws(() => attributesFromRows([{ key: 'Color', value: 'Blue' }, { key: ' Color ', value: 'Red' }]), /repeated/)
})
test('special JSON keys serialize as regular own properties', () => {
  const result = attributesFromRows([{ key: '__proto__', value: 'test' }, { key: 'constructor', value: 'string' }])
  assert.equal(Object.getPrototypeOf(result), Object.prototype)
  assert.equal(JSON.stringify(result), '{"__proto__":"test","constructor":"string"}')
})
