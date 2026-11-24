import { test } from 'node:test'
import assert from 'node:assert/strict'
import { walletSignIn, publishProduct, publishPrepared } from './wallet.js'
const address = '0x1111111111111111111111111111111111111111'
const prepared = { batch_id: 'batch', chain_id: '0x5316', batch_root: '0x'+'a'.repeat(64), transaction: { from: address, to: '0x2222222222222222222222222222222222222222', data: '0x1234', value: '0x0' }, registry_read: { to: address, data: '0x1234' } }
function setup(method) {
  const calls = [], memory = new Map()
  globalThis.localStorage = { getItem: k => memory.get(k), setItem: (k,v) => memory.set(k,v), removeItem: k => memory.delete(k) }
  globalThis.window = { ethereum: { isMetaMask: true, request: async req => { calls.push(req); return method(req) } } }
  globalThis.fetch = async path => ({ ok: true, status: 200, json: async () => path.endsWith('/challenge') ? { message: 'Sign in 🦊' } : path.endsWith('/login') ? { wallet_address: address } : prepared })
  return { calls, memory }
}
test('wallet login signs UTF-8 challenge using personal_sign', async () => {
 const { calls } = setup(({method}) => method === 'eth_requestAccounts' ? [address] : '0xsignature')
 const u = await walletSignIn('producer')
 assert.equal(u.wallet_address, address)
 assert.equal(calls[1].method, 'personal_sign')
 assert.equal(Buffer.from(calls[1].params[0].slice(2), 'hex').toString(), 'Sign in 🦊')
})
test('publication switches network, sends once and recovers pending retry', async () => {
 let chain = '0x1'
 const { calls } = setup(({method}) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address]
  if (method === 'eth_chainId') return chain
  if (method === 'wallet_switchEthereumChain') { chain = prepared.chain_id; return null }
  if (method === 'eth_call') return '0x'+'0'.repeat(64)
  if (method === 'eth_sendTransaction') return '0xhash'
  if (method === 'eth_getTransactionReceipt') return null
  if (method === 'eth_getTransactionByHash') return { hash: '0xhash' }
  throw new Error(method)
 })
 await publishProduct('item'); await publishProduct('item')
 assert.equal(calls.filter(c => c.method === 'eth_sendTransaction').length, 1)
 assert.deepEqual(calls.find(c => c.method === 'eth_sendTransaction').params, [prepared.transaction])
 assert.ok(calls.find(c => c.method === 'wallet_switchEthereumChain'))
})
test('foreign account rejected before sending', async () => {
 const { calls } = setup(() => ['0x3333333333333333333333333333333333333333'])
 await assert.rejects(publishProduct('item'), /account used to sign in/)
 assert.ok(!calls.find(c => c.method === 'eth_sendTransaction'))
})
test('already committed product does not prompt another transaction', async () => {
 const { calls } = setup(({method}) => method === 'eth_requestAccounts' || method === 'eth_accounts' ? [address] : method === 'eth_chainId' ? prepared.chain_id : prepared.batch_root)
 await publishProduct('item')
 assert.ok(!calls.find(c => c.method === 'eth_sendTransaction'))
})
test('user rejection propagates and retry can submit', async () => {
 let rejected = true
 const { calls } = setup(({method}) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address]
  if (method === 'eth_chainId') return prepared.chain_id
  if (method === 'eth_call') return '0x'+'0'.repeat(64)
  if (method === 'eth_sendTransaction') { if (rejected) throw Object.assign(new Error('Rejected'),{code:4001}); return '0xhash' }
 })
 await assert.rejects(publishProduct('item'), { code: 4001 }); rejected = false
 await publishProduct('item')
 assert.equal(calls.filter(c => c.method === 'eth_sendTransaction').length, 2)
})
test('concurrent publication requests share one wallet prompt', async () => {
 const { calls } = setup(({method}) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address]
  if (method === 'eth_chainId') return prepared.chain_id
  if (method === 'eth_call') return '0x'+'0'.repeat(64)
  if (method === 'eth_sendTransaction') return '0xhash'
 })
 await Promise.all([publishProduct('item'), publishProduct('item')])
 assert.equal(calls.filter(c => c.method === 'eth_sendTransaction').length, 1)
})

test('a fixed 1000-product batch uses one wallet approval and one transaction', async () => {
 const batch = { ...prepared, item_count: 1000, items: Array.from({length:1000},(_,i)=>({item_id:String(i)})), transaction: {...prepared.transaction, data:'0x'+'1'.repeat(192)+'000003e8'} }
 const { calls } = setup(({method}) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address]
  if (method === 'eth_chainId') return prepared.chain_id
  if (method === 'eth_call') return '0x'+'0'.repeat(64)
  if (method === 'eth_sendTransaction') return '0xhash'
 })
 await Promise.all([publishPrepared(batch),publishPrepared(batch)])
 const sent=calls.filter(c=>c.method==='eth_sendTransaction')
 assert.equal(sent.length,1);assert.deepEqual(sent[0].params,[batch.transaction])
})
test('lost transaction reporting never resubmits an already sent batch', async () => {
 const { calls } = setup(({method}) => {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address]
  if (method === 'eth_chainId') return prepared.chain_id
  if (method === 'eth_call') return '0x'+'0'.repeat(64)
  if (method === 'eth_sendTransaction') return '0xhash'
  if (method === 'eth_getTransactionReceipt') return null
  if (method === 'eth_getTransactionByHash') return {hash:'0xhash'}
 })
 globalThis.fetch=async()=>{throw new Error('Lost browser callback')}
 await publishPrepared(prepared);await publishPrepared(prepared)
 assert.equal(calls.filter(c=>c.method==='eth_sendTransaction').length,1)
})
