import React, { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { publishPrepared } from './wallet'

const tabs = [['awaiting', 'Awaiting publication'], ['confirming', 'Confirming'], ['published', 'Published']]
function walletError(e) {
  if (e.code === 4001) return 'Transaction cancelled. The fixed batch is saved. Use Resume batch to retry.'
  if (e.code === 4902) return 'Add the configured network to MetaMask, then resume the batch.'
  return e.message
}
export function PublicationWorkspace({ user }) {
  const [tab, setTab] = useState('awaiting'), [items, setItems] = useState([]), [next, setNext] = useState('')
  const [chosen, setChosen] = useState(new Set()), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState('')
  const [request, setRequest] = useState({ tab: 'awaiting', cursor: '', revision: 0 })
  const lock = useRef(false), abortRef = useRef(null), closeRef = useRef(null)
  function refresh() { setRequest(v => ({ tab, cursor: '', revision: v.revision + 1 })) }
  useEffect(() => {
    const abort = new AbortController(); abortRef.current = abort; setLoading(true)
    const params = new URLSearchParams({ mine: 'true', publication_status: request.tab, limit: '100' })
    if (request.cursor) params.set('cursor', request.cursor)
    api(`/api/v1/items?${params}`, { signal: abort.signal }).then(data => {
      if (abort.signal.aborted) return
      setItems(old => request.cursor ? [...old.filter(x => !data.items.some(y => y.item_id === x.item_id)), ...data.items] : data.items)
      setNext(data.next_cursor)
    }).catch(e => { if (!abort.signal.aborted) setError(e.message) }).finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => abort.abort()
  }, [request])
  useEffect(() => {
    if (tab !== 'confirming' || preview || busy) return
    const timer = setInterval(() => setRequest(v => ({ tab, cursor: '', revision: v.revision + 1 })), 5000)
    return () => clearInterval(timer)
  }, [tab, preview, busy])
  useEffect(() => { if (preview) closeRef.current?.focus() }, [preview])
  function changeTab(value) {
    abortRef.current?.abort(); setTab(value); setItems([]); setNext(''); setChosen(new Set()); setError('')
    setRequest(v => ({ tab: value, cursor: '', revision: v.revision + 1 }))
  }
  function choose(id) {
    setChosen(old => { const next = new Set(old); if (next.has(id)) next.delete(id); else if (next.size < 1000) next.add(id); return next })
  }
  async function prepare(batchID) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(''); setMessage('')
    try {
      const path = batchID ? `/api/v1/publications/${batchID}/prepare` : '/api/v1/publications'
      const prepared = await api(path, { method: 'POST', ...(batchID ? {} : { body: JSON.stringify({ item_ids: [...chosen] }) }) })
      setChosen(new Set()); setPreview(prepared); refresh()
    } catch (e) { setError(e.message); refresh() }
    finally { lock.current = false; setBusy(false) }
  }
  async function confirm() {
    if (lock.current || !preview) return
    lock.current = true; setBusy(true); setError('')
    try { setMessage(await publishPrepared(preview)); setPreview(null); changeTab('confirming') }
    catch (e) { setError(walletError(e)); refresh() }
    finally { lock.current = false; setBusy(false) }
  }
  if (user.role !== 'producer') return <section className="panel"><h2>Producer workspace</h2><p>Only producers can publish product batches.</p></section>
  return <>
    <div className="page-heading"><div><div className="eyebrow">PRODUCER WORKSPACE</div><h1>Publish products together.</h1><p>Choose up to 1000 products. One batch, one MetaMask confirmation, one network fee.</p></div></div>
    <section className="panel publication-panel">
      <div className="publication-tabs" role="tablist" aria-label="Publication status">{tabs.map(([value, label]) => <button key={value} role="tab" id={`tab-${value}`} aria-controls="publication-products" aria-selected={tab === value} disabled={busy || !!preview} onClick={() => changeTab(value)}>{label}</button>)}</div>
      <div className="publication-actions">
        {tab === 'awaiting' && <><button className="secondary" disabled={busy || !!preview || loading} onClick={() => setChosen(old => { const n = new Set(old); for (const item of items) if (!item.batch_id && n.size < 1000) n.add(item.item_id); return n })}>Select loaded</button><button className="text-button" disabled={busy || !!preview || !chosen.size} onClick={() => setChosen(new Set())}>Clear selection</button><span>{chosen.size} / 1000 selected</span><button className="primary" disabled={busy || !!preview || chosen.size === 0} onClick={() => prepare()}>{busy ? 'Preparing…' : `Publish selected — ${chosen.size} products`}</button></>}
        <button className="secondary" disabled={busy || loading || !!preview} onClick={refresh}>Refresh</button>
      </div>
      {message && <div role="status" className="notice">{message}</div>}
      {error && !preview && <div role="alert" className="notice error">{error}</div>}
      <div id="publication-products" role="tabpanel" aria-labelledby={`tab-${tab}`} aria-busy={loading}>
        {items.map(item => <div className="publication-row" key={item.item_id}>
          {tab === 'awaiting' && <input type="checkbox" aria-label={`Select ${item.name}`} checked={chosen.has(item.item_id)} disabled={busy || !!preview || !!item.batch_id || (!chosen.has(item.item_id) && chosen.size >= 1000)} onChange={() => choose(item.item_id)}/>}
          <div className="publication-product"><a href={`/i/${item.item_id}`}>{item.name}</a><small>{item.sku || 'No SKU'}{item.batch_id && ` · Fixed batch of ${item.batch_count} products`}</small></div>
          {tab === 'awaiting' && item.batch_id && <button className="secondary" disabled={busy || !!preview} onClick={() => prepare(item.batch_id)}>Resume batch · {item.batch_count}</button>}
          <span className={`status-pill ${tab === 'published' ? 'success' : ''}`}>{tabs.find(([value]) => value === tab)[1]}</span>
        </div>)}
        {!items.length && <p className="catalog-empty">{loading ? 'Loading products…' : tab === 'awaiting' ? 'No products awaiting publication. Save products first.' : 'No products in this status.'}</p>}
      </div>
      <div className="publication-actions"><span>{items.length} products loaded</span>{next && <button className="secondary" disabled={loading || busy || !!preview} onClick={() => setRequest(v => ({ ...v, cursor: next }))}>Load more</button>}</div>
      <p className="muted">Prepared batches keep their exact contents, even if you cancel the wallet request. New products go into a separate batch.</p>
    </section>
    {preview && <div className="publication-overlay"><section className="panel publication-preview" role="dialog" aria-modal="true" aria-labelledby="batch-preview-title" onKeyDown={e => {
      if (e.key === 'Tab') {
        const buttons = e.currentTarget.querySelectorAll('button:not([disabled])')
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (!first) { e.preventDefault(); return }
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
      if (e.key === 'Escape' && !busy) { setPreview(null); setError(''); refresh() } }}>
      <h2 id="batch-preview-title">Publish {preview.item_count} products</h2><p>These products are fixed in one batch. MetaMask will request one transaction and show the network fee before you approve.</p>
      <ul>{preview.items.map(item => <li key={item.item_id}>{item.name}</li>)}</ul>
      <p className="mono">Batch: {preview.batch_id}</p>
      {error && <div role="alert" className="notice error">{error}</div>}
      <div className="button-row"><button ref={closeRef} className="secondary" disabled={busy} onClick={() => { setPreview(null); setError(''); refresh() }}>Close — resume later</button><button className="primary" disabled={busy} onClick={confirm}>{busy ? 'Confirm in MetaMask…' : 'Confirm in MetaMask'}</button></div>
    </section></div>}
  </>
}
