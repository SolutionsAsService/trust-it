import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseProductImport, saveProductImport } from './product-import.js'

test('validates entire import before saving and caps it at 1000', () => {
 const products = parseProductImport('[{"name":"Coffee","attributes":{"lot":"001"}}]')
 assert.equal(products[0].attributes.lot, '001')
 assert.equal(products[0].sku, null)
 for (const value of ['{}', '[]', '[{"name":""}]', '[{"name":"x","producer_id":"other"}]', '[{"name":"x","attributes":[]}]', JSON.stringify(Array.from({length:1001},()=>({name:'x'})))]) assert.throws(()=>parseProductImport(value))
 assert.equal(parseProductImport(JSON.stringify(Array.from({length:1000},()=>({name:'x'})))).length,1000)
})
test('uncertain import resumes using the same per-product idempotency keys', async () => {
 const memory = new Map(), keys = []; let calls = 0, fail = true
 globalThis.sessionStorage = { getItem:k=>memory.get(k), setItem:(k,v)=>memory.set(k,v), removeItem:k=>memory.delete(k) }
 globalThis.fetch = async (path, options) => { keys.push(options.headers['Idempotency-Key']); calls++; if (fail && calls===2) throw new Error('Lost response'); return {ok:true,status:201,json:async()=>({})} }
 const products = parseProductImport('[{"name":"A"},{"name":"B"}]')
 await assert.rejects(saveProductImport('producer',products,()=>{}), /Lost response/)
 fail = false; await saveProductImport('producer',products,()=>{})
 assert.equal(keys[0],keys[2]); assert.equal(keys[1],keys[3]); assert.equal(memory.size,0)
})
