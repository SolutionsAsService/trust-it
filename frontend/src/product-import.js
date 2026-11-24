import { api, operation } from './api.js'

export function parseProductImport(text) {
  let products
  try { products = JSON.parse(text) } catch { throw new Error('Choose a JSON file containing an array of products.') }
  if (!Array.isArray(products) || products.length < 1 || products.length > 1000) throw new Error('Import 1 to 1000 products at a time.')
  return products.map((product, index) => {
    const invalid = detail => { throw new Error(`Product ${index + 1}: ${detail}`) }
    if (!product || typeof product !== 'object' || Array.isArray(product)) invalid('expected an object')
    if (Object.keys(product).some(key => !['name', 'sku', 'description', 'attributes'].includes(key))) invalid('allowed fields are name, sku, description, attributes')
    if (typeof product.name !== 'string' || !product.name.trim() || product.name.length > 500) invalid('name is required, up to 500 characters')
    if (product.sku != null && (typeof product.sku !== 'string' || product.sku.length > 200)) invalid('sku must be a string up to 200 characters')
    if (product.description != null && (typeof product.description !== 'string' || product.description.length > 10000)) invalid('description must be a string up to 10000 characters')
    if (product.attributes != null && (typeof product.attributes !== 'object' || Array.isArray(product.attributes))) invalid('attributes must be an object')
    return { name: product.name, sku: product.sku || null, description: product.description || '', attributes: product.attributes || {} }
  })
}
export async function saveProductImport(userID, products, onProgress) {
  const slot = `trustit:import:${userID}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(products)))
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  // Store a small fingerprint and operation key, rather than duplicating a large file in sessionStorage.
  const op = operation(slot, fingerprint)
  for (let index = 0; index < products.length; index++) {
    await api('/api/v1/items', { method: 'POST', headers: { 'Idempotency-Key': `${op.key}:${index}` }, body: JSON.stringify(products[index]) })
    onProgress(index + 1)
  }
  sessionStorage.removeItem(slot)
}
