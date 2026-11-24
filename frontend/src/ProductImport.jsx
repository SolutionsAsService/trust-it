import React, { useRef, useState } from 'react'
import { parseProductImport, saveProductImport } from './product-import.js'

export function ProductImport({ user }) {
  const [products, setProducts] = useState([]), [busy, setBusy] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState(''), [done, setDone] = useState(false)
  const lock = useRef(false)
  async function choose(event) {
    const file = event.target.files?.[0]; setError(''); setDone(false); setProducts([]); setProgress(0)
    if (!file) return
    try { if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file smaller than 5 MiB.'); setProducts(parseProductImport(await file.text())) } catch (e) { setError(e.message) }
  }
  async function save() {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { await saveProductImport(user.id, products, setProgress); setDone(true) }
    catch (e) { setError(`${e.message} Saved products remain available. Retry the same file to continue without duplicates.`) }
    finally { lock.current = false; setBusy(false) }
  }
  return <section className="panel spaced"><h3>Import products from JSON</h3><p className="muted">Save up to 1000 products, then publish them together. Importing does not open MetaMask.</p><pre className="import-example">{'[{"name":"Coffee","sku":"CF-001","attributes":{"origin":"Brazil"}}]'}</pre><label className="field"><span>Product JSON file</span><input type="file" accept=".json,application/json" disabled={busy} onChange={choose}/></label>{products.length > 0 && <p>{products.length} products ready. {progress} saved.</p>}{error && <div className="notice error" role="alert">{error}</div>}{done ? <div className="notice" role="status">Products saved. <a href="/publications">Choose products to publish</a>.</div> : <button className="secondary" disabled={busy || !products.length} onClick={save}>{busy ? `Saving ${progress} / ${products.length}…` : `Save ${products.length || ''} products`}</button>}</section>
}
