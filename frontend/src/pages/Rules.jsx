import { useState, useEffect } from 'react'
import { getRules, addRule, updateRule, deleteRule, previewImport, importRules } from '../api'
import { getPending, resolvePending, deletePending, createRuleFromPending } from '../api'
import { ticketUrl } from '../utils/colors'

export default function RulesPage() {
  const [activeTab, setActiveTab] = useState('pending')
  const tabs = [
    { key: 'pending', label: '待分类问题' },
    { key: 'add', label: '新增/编辑规则' },
    { key: 'import', label: '导入规则' },
    { key: 'view', label: '查看规则' },
  ]

  return (
    <div className="rules-page">
      <div className="sub-tabs">
        {tabs.map(t => (
          <button key={t.key} className={activeTab === t.key ? 'active' : ''}
            onClick={() => setActiveTab(t.key)}>{t.label}</button>
        ))}
      </div>
      {activeTab === 'pending' && <PendingTab />}
      {activeTab === 'add' && <AddRuleTab />}
      {activeTab === 'import' && <ImportTab />}
      {activeTab === 'view' && <ViewRulesTab />}
    </div>
  )
}

// ── Pending Tab ────────────────────────────────────────────────────────────────

function PendingTab() {
  const [source, setSource] = useState('sa')
  const [pending, setPending] = useState([])
  const [rules, setRules] = useState([])
  // id → { main, sub, addKeywords, mode, newSub, newDesc, newKws }
  const [stateMap, setStateMap] = useState({})
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState({}) // id → message string

  const load = async () => {
    setLoading(true)
    const [p, r] = await Promise.all([getPending(source), getRules()])
    setPending(p)
    setRules(r)
    setLoading(false)
  }
  useEffect(() => { load() }, [source])

  const mains = [...new Set(rules.map(r => r.main))]
  const subsFor = (main) => rules.filter(r => r.main === main).map(r => r.sub)
  const patch = (id, updates) => setStateMap(m => ({ ...m, [id]: { ...m[id], ...updates } }))

  const handleResolve = async (id) => {
    const s = stateMap[id] || {}
    if (!s.main || !s.sub) { setMsg(m => ({ ...m, [id]: '请选择主类别和子类别' })); return }
    const res = await resolvePending(id, s.main, s.sub, !!s.addKeywords)
    setMsg(m => ({ ...m, [id]: res.ruleUpdated ? `✓ 已归类，并将关键词写入规则「${s.sub}」` : '✓ 已归类' }))
    setTimeout(load, 800)
  }

  const handleCreateRule = async (id, p) => {
    const s = stateMap[id] || {}
    if (!s.main || !s.newSub) { setMsg(m => ({ ...m, [id]: '请填写主类别和新子类别名' })); return }
    const kws = s.newKws ? s.newKws.split('\n').map(k => k.trim()).filter(Boolean) : (p.suggestedKws || [])
    await createRuleFromPending(id, s.main, s.newSub, s.newDesc || '', kws)
    setMsg(m => ({ ...m, [id]: `✓ 已新建规则「${s.main} > ${s.newSub}」并归类` }))
    setTimeout(load, 800)
  }

  const handleIgnore = async (id) => {
    if (!confirm('确认忽略此条？')) return
    await deletePending(id)
    load()
  }

  return (
    <div className="pending-tab">
      <div className="source-tabs">
        <button className={source === 'sa' ? 'active' : ''} onClick={() => setSource('sa')}>SA</button>
        <button className={source === 'nsa' ? 'active' : ''} onClick={() => setSource('nsa')}>非SA</button>
      </div>
      {loading ? <div className="loading">加载中...</div> : (
        pending.length === 0 ? <div className="empty">暂无待分类问题</div> : (
          <div className="pending-list">
            {pending.map(p => {
              const s = stateMap[p.id] || {}
              const mode = s.mode || 'existing' // 'existing' | 'new'
              return (
                <div key={p.id} className="pending-item">
                  <div className="pending-header">
                    {p.ticketId
                      ? <a href={ticketUrl(p.ticketId)} target="_blank" rel="noreferrer" className="pending-no">{p.no}</a>
                      : <span className="pending-no">{p.no}</span>}
                    <span className="pending-project">{p.projectName}</span>
                    <span className="pending-ai-desc">AI描述：{p.sub}</span>
                  </div>
                  <div className="pending-title">{p.title}</div>
                  {p.suggestedKws?.length > 0 && (
                    <div className="suggested-kws">
                      AI建议关键词：{p.suggestedKws.map(k => (
                        <span key={k} className="kw-tag">{k}</span>
                      ))}
                    </div>
                  )}

                  {/* Mode toggle */}
                  <div className="pending-mode-toggle">
                    <button className={`mode-btn ${mode === 'existing' ? 'active' : ''}`}
                      onClick={() => patch(p.id, { mode: 'existing' })}>归入已有类别</button>
                    <button className={`mode-btn ${mode === 'new' ? 'active' : ''}`}
                      onClick={() => patch(p.id, { mode: 'new' })}>新建子类别</button>
                  </div>

                  {mode === 'existing' && (
                    <div className="pending-actions">
                      <select value={s.main || ''}
                        onChange={e => patch(p.id, { main: e.target.value, sub: '' })}>
                        <option value="">选择主类别</option>
                        {mains.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                      <select value={s.sub || ''}
                        onChange={e => patch(p.id, { sub: e.target.value })}
                        disabled={!s.main}>
                        <option value="">选择子类别</option>
                        {subsFor(s.main || '').map(sv => <option key={sv} value={sv}>{sv}</option>)}
                      </select>
                      {p.suggestedKws?.length > 0 && (
                        <label className="kw-checkbox">
                          <input type="checkbox" checked={!!s.addKeywords}
                            onChange={e => patch(p.id, { addKeywords: e.target.checked })} />
                          将AI关键词写入规则
                        </label>
                      )}
                      <button className="btn-primary btn-sm" onClick={() => handleResolve(p.id)}>确认</button>
                      <button className="btn-outline btn-sm" onClick={() => handleIgnore(p.id)}>忽略</button>
                    </div>
                  )}

                  {mode === 'new' && (
                    <div className="pending-new-rule">
                      <div className="new-rule-row">
                        <select value={s.main || ''}
                          onChange={e => patch(p.id, { main: e.target.value })}>
                          <option value="">选择主类别</option>
                          {mains.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                        <input placeholder="新子类别名称" value={s.newSub || ''}
                          onChange={e => patch(p.id, { newSub: e.target.value })} />
                        <input placeholder="描述（可选）" value={s.newDesc || ''}
                          onChange={e => patch(p.id, { newDesc: e.target.value })} />
                      </div>
                      <textarea
                        placeholder={`关键词（每行一个，默认使用AI建议：${(p.suggestedKws || []).join('、')}）`}
                        value={s.newKws !== undefined ? s.newKws : (p.suggestedKws || []).join('\n')}
                        onChange={e => patch(p.id, { newKws: e.target.value })}
                        rows={3}
                      />
                      <div className="new-rule-actions">
                        <button className="btn-primary btn-sm" onClick={() => handleCreateRule(p.id, p)}>新建规则并归类</button>
                        <button className="btn-outline btn-sm" onClick={() => handleIgnore(p.id)}>忽略</button>
                      </div>
                    </div>
                  )}

                  {msg[p.id] && <div className="pending-msg">{msg[p.id]}</div>}
                </div>
              )
            })}
          </div>
        )
      )}
    </div>
  )
}

// ── Add Rule Tab ───────────────────────────────────────────────────────────────

function AddRuleTab() {
  const [rules, setRules] = useState([])
  const [form, setForm] = useState({ main: '', sub: '', desc: '', keywords: '' })
  const [editId, setEditId] = useState(null)
  const [msg, setMsg] = useState('')

  useEffect(() => { getRules().then(setRules) }, [])

  const mains = [...new Set(rules.map(r => r.main))]

  const handleSubmit = async (e) => {
    e.preventDefault()
    const rule = {
      ...form,
      keywords: form.keywords.split('\n').map(k => k.trim()).filter(Boolean),
    }
    try {
      if (editId) {
        await updateRule(editId, rule)
        setMsg('规则已更新')
      } else {
        await addRule(rule)
        setMsg('规则已添加')
      }
      setForm({ main: '', sub: '', desc: '', keywords: '' })
      setEditId(null)
      getRules().then(setRules)
    } catch (e) {
      setMsg('操作失败：' + e.message)
    }
  }

  return (
    <div className="add-rule-tab">
      <form className="rule-form" onSubmit={handleSubmit}>
        <h4>{editId ? '编辑规则' : '新增规则'}</h4>
        <div className="form-row">
          <label>主类别</label>
          <input list="main-list" value={form.main} onChange={e => setForm(f => ({ ...f, main: e.target.value }))} required placeholder="输入或选择主类别" />
          <datalist id="main-list">
            {mains.map(m => <option key={m} value={m} />)}
          </datalist>
        </div>
        <div className="form-row">
          <label>子类别</label>
          <input value={form.sub} onChange={e => setForm(f => ({ ...f, sub: e.target.value }))} required placeholder="子类别名称" />
        </div>
        <div className="form-row">
          <label>描述</label>
          <input value={form.desc} onChange={e => setForm(f => ({ ...f, desc: e.target.value }))} placeholder="简短描述（可选）" />
        </div>
        <div className="form-row">
          <label>关键词（每行一个）</label>
          <textarea value={form.keywords} onChange={e => setForm(f => ({ ...f, keywords: e.target.value }))}
            rows={6} placeholder="每行一个关键词，支持正则" />
        </div>
        <div className="form-actions">
          <button type="submit" className="btn-primary">{editId ? '保存修改' : '添加规则'}</button>
          {editId && <button type="button" className="btn-outline" onClick={() => { setEditId(null); setForm({ main: '', sub: '', desc: '', keywords: '' }) }}>取消</button>}
        </div>
        {msg && <div className="form-msg">{msg}</div>}
      </form>
    </div>
  )
}

// ── Import Tab ─────────────────────────────────────────────────────────────────

function ImportTab() {
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState('')

  const handlePreview = async () => {
    if (!file) return
    setLoading(true)
    try {
      const data = await previewImport(file)
      setPreview(data)
      setMsg('')
    } catch (e) {
      setMsg('预览失败：' + e.message)
    } finally {
      setLoading(false)
    }
  }

  const handleImport = async () => {
    if (!file || !confirm('确认替换全部规则？')) return
    setLoading(true)
    try {
      const data = await importRules(file)
      setMsg(`成功导入 ${data.imported} 条规则`)
      setPreview(null)
    } catch (e) {
      setMsg('导入失败：' + e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="import-tab">
      <div className="file-upload">
        <input type="file" accept=".xlsx" onChange={e => { setFile(e.target.files[0]); setPreview(null) }} />
        <button className="btn-outline" onClick={handlePreview} disabled={!file || loading}>预览差异</button>
        <button className="btn-primary" onClick={handleImport} disabled={!file || loading}>确认导入</button>
      </div>
      {msg && <div className="form-msg">{msg}</div>}
      {preview && (
        <div className="import-preview">
          <div className="preview-summary">
            共 {preview.total} 条 | 新增 {preview.added?.length} | 修改 {preview.modified?.length} | 删除 {preview.removed?.length}
          </div>
          {preview.added?.length > 0 && <DiffSection title="新增" items={preview.added} color="green" />}
          {preview.modified?.length > 0 && <DiffSection title="修改" items={preview.modified} color="orange" />}
          {preview.removed?.length > 0 && <DiffSection title="删除" items={preview.removed} color="red" />}
        </div>
      )}
    </div>
  )
}

function DiffSection({ title, items, color }) {
  return (
    <div className="diff-section">
      <h5 style={{ color }}>{title}（{items.length}）</h5>
      {items.map((r, i) => (
        <div key={i} className="diff-item">{r.main} &gt; {r.sub}</div>
      ))}
    </div>
  )
}

// ── View Rules Tab ─────────────────────────────────────────────────────────────

function ViewRulesTab() {
  const [rules, setRules] = useState([])
  const [editId, setEditId] = useState(null)
  const [editForm, setEditForm] = useState({})

  useEffect(() => { getRules().then(setRules) }, [])

  const byMain = rules.reduce((acc, r) => {
    if (!acc[r.main]) acc[r.main] = []
    acc[r.main].push(r)
    return acc
  }, {})

  const handleDelete = async (id) => {
    if (!confirm('确认删除此规则？')) return
    await deleteRule(id)
    setRules(rules.filter(r => r.id !== id))
  }

  const handleSave = async (id) => {
    await updateRule(id, {
      ...editForm,
      keywords: (editForm.keywords || '').split('\n').map(k => k.trim()).filter(Boolean),
    })
    const updated = await getRules()
    setRules(updated)
    setEditId(null)
  }

  return (
    <div className="view-rules-tab">
      {Object.entries(byMain).map(([main, subs]) => (
        <div key={main} className="rule-main-group">
          <h4 className="rule-main-name">{main}</h4>
          {subs.map(r => (
            <div key={r.id} className="rule-item">
              {editId === r.id ? (
                <div className="rule-edit-form">
                  <input value={editForm.sub} onChange={e => setEditForm(f => ({ ...f, sub: e.target.value }))} placeholder="子类别" />
                  <input value={editForm.desc} onChange={e => setEditForm(f => ({ ...f, desc: e.target.value }))} placeholder="描述" />
                  <textarea value={editForm.keywords} onChange={e => setEditForm(f => ({ ...f, keywords: e.target.value }))} rows={4} />
                  <div className="rule-edit-actions">
                    <button className="btn-primary btn-sm" onClick={() => handleSave(r.id)}>保存</button>
                    <button className="btn-outline btn-sm" onClick={() => setEditId(null)}>取消</button>
                  </div>
                </div>
              ) : (
                <div className="rule-view">
                  <div className="rule-header">
                    <span className="rule-sub">{r.sub}</span>
                    {r.desc && <span className="rule-desc">{r.desc}</span>}
                  </div>
                  <div className="rule-kws">
                    {(r.keywords || []).map(k => <span key={k} className="kw-tag">{k}</span>)}
                  </div>
                  <div className="rule-actions">
                    <button className="btn-outline btn-sm" onClick={() => {
                      setEditId(r.id)
                      setEditForm({ main: r.main, sub: r.sub, desc: r.desc || '', keywords: (r.keywords || []).join('\n') })
                    }}>编辑</button>
                    <button className="btn-danger btn-sm" onClick={() => handleDelete(r.id)}>删除</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
