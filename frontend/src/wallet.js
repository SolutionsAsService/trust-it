import { api } from './api.js'

export function walletProvider() {
  const injected = window.ethereum
  const provider = injected?.providers?.find(p => p.isMetaMask) || (injected?.isMetaMask ? injected : null)
  if (!provider) throw new Error('Install and unlock the MetaMask browser extension to continue.')
  return provider
}
export async function walletSignIn(role) {
  const provider = walletProvider()
  const [address] = await provider.request({ method: 'eth_requestAccounts' })
  const { message } = await api('/api/auth/wallet/challenge', { method: 'POST', body: JSON.stringify({ address, role }) })
  const encoded = '0x' + Array.from(new TextEncoder().encode(message), b => b.toString(16).padStart(2, '0')).join('')
  const signature = await provider.request({ method: 'personal_sign', params: [encoded, address] })
  return api('/api/auth/wallet/login', { method: 'POST', body: JSON.stringify({ signature }) })
}
const publications = new Map()
export function publishProduct(id) {
  if (publications.has(`item:${id}`)) return publications.get(`item:${id}`)
  const pending = sendPublication(id).finally(() => publications.delete(`item:${id}`))
  publications.set(`item:${id}`, pending)
  return pending
}
async function sendPublication(id) {
  const prepared = await api(`/api/v1/items/${encodeURIComponent(id)}/publication`, { method: 'POST' })
  return publishPrepared(prepared)
}
export function publishPrepared(prepared) {
  const key = `batch:${prepared.batch_id}`
  if (publications.has(key)) return publications.get(key)
  const pending = sendPrepared(prepared).finally(() => publications.delete(key))
  publications.set(key, pending)
  return pending
}
async function reportTransaction(prepared, hash) {
  try {
    await api(`/api/v1/publications/${prepared.batch_id}/transaction`, { method: 'POST', body: JSON.stringify({ transaction_hash: hash }) })
    return true
  } catch { return false } // Mining discovery remains independent of this browser hint.
}
async function sendPrepared(prepared) {
  const provider = walletProvider()
  const [account] = await provider.request({ method: 'eth_requestAccounts' })
  if (account?.toLowerCase() !== prepared.transaction.from.toLowerCase()) throw new Error('Select the MetaMask account used to sign in, then retry publication.')
  if (await provider.request({ method: 'eth_chainId' }) !== prepared.chain_id) {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: prepared.chain_id }] })
  }
  const accounts = await provider.request({ method: 'eth_accounts' })
  if (accounts[0]?.toLowerCase() !== prepared.transaction.from.toLowerCase() || await provider.request({ method: 'eth_chainId' }) !== prepared.chain_id) throw new Error('Wallet account or network changed. Please retry.')
  // Check the registry before retrying a transaction whose browser response was lost.
  if (prepared.registry_read) {
    const stored = await provider.request({ method: 'eth_call', params: [prepared.registry_read, 'latest'] })
    if (stored.toLowerCase() === prepared.batch_root.toLowerCase()) return 'Published. Waiting for blockchain confirmations.'
    if (!/^0x0{64}$/.test(stored)) throw new Error('The registry returned an unexpected product hash. Publication stopped.')
  }
  const slot = `trustit:transaction:${prepared.chain_id}:${prepared.batch_id}`
  let previous
  try { previous = localStorage.getItem(slot) } catch { /* storage may be disabled */ }
  if (previous) {
    const receipt = await provider.request({ method: 'eth_getTransactionReceipt', params: [previous] })
    if (receipt?.status === '0x1') { await reportTransaction(prepared, previous); return 'Transaction already sent. Waiting for blockchain confirmations.' }
    if (!receipt && await provider.request({ method: 'eth_getTransactionByHash', params: [previous] })) { await reportTransaction(prepared, previous); return 'Transaction pending in MetaMask. Wait for confirmation, or use MetaMask to speed up or cancel it.' }
    try { localStorage.removeItem(slot) } catch { /* optional storage */ }
  }
  const hash = await provider.request({ method: 'eth_sendTransaction', params: [prepared.transaction] })
  try { localStorage.setItem(slot, hash) } catch { /* observer still discovers the event */ }
  await reportTransaction(prepared, hash)
  return 'Transaction sent. The network fee is paid by your wallet. Waiting for confirmations.'
}
