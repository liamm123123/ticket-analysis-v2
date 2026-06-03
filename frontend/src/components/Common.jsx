import React, { useState, useMemo, useRef, useEffect } from 'react'
import * as XLSX from 'xlsx'
import { ticketUrl, mainLabel } from '../utils/colors'
import { updateTicketClassify } from '../api'

function methodLabel(method) {
  if (method === 'llm') return { label: 'AI语义分类', cls: 'm-llm' }
  if (method === 'keyword') return { label: '关键词分类', cls: 'm-keyword' }
  if (method === 'NEW') return { label: 'AI无法分类', cls: 'm-new' }
  if (method === 'llm_v2') return { label: 'LLM分类', cls: 'm-llm' }
  if (method === 'llm_v2_failed') return { label: '分类失败', cls: 'm-new' }
  return { label: method || '', cls: '' }
}

function CompletenessBadge({ score }) {
  if (score == null) return <span style={{ color: '#ccc' }}>—</span>
  const color = score >= 4 ? '#00b87a' : score >= 3 ? '#f5a623' : '#ef553b'
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <span style={{ display: 'inline-block', width: 42, height: 5, borderRadius: 3, background: '#eee', verticalAlign: 'middle', overflow: 'hidden' }}>
        <span style={{ display: 'block', width: `${score / 5 * 100}%`, height: '100%', background: color, borderRadius: 3 }} />
      </span>
      <span style={{ fontSize: 11, color, fontWeight: 600, minWidth: 20 }}>{score}</span>
    </span>
  )
}

function ConfidenceBadge({ value }) {
  if (!value) return <span style={{ color: '#ccc' }}>—</span>
  const map = { '高': [0.9, '#00b87a'], '中': [0.6, '#f5a623'], '低': [0.3, '#ef553b'] }
  const [pct, color] = map[value] || [0.5, '#aaa']
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <span style={{ display: 'inline-block', width: 42, height: 5, borderRadius: 3, background: '#eee', verticalAlign: 'middle', overflow: 'hidden' }}>
        <span style={{ display: 'block', width: `${pct * 100}%`, height: '100%', background: color, borderRadius: 3 }} />
      </span>
      <span style={{ fontSize: 11, color, fontWeight: 600, minWidth: 16 }}>{value}</span>
    </span>
  )
}

export function SearchableSelect({ value, onChange, options, placeholder = '全部', showClear = true }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef(null)

  const filtered = useMemo(() =>
    options.filter(o => o.toLowerCase().includes(query.toLowerCase()))
  , [options, query])

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const select = (val) => { onChange(val); setQuery(''); setOpen(false) }
  const displayText = value || placeholder

  return (
    <div className="ss-wrap" ref={ref}>
      <div className={`ss-trigger${open ? ' open' : ''}`} onClick={() => setOpen(o => !o)}>
        <span className={value ? '' : 'ss-placeholder'}>{displayText}</span>
        <span className="ss-arrow">
          <svg width="10" height="6" viewBox="0 0 10 6" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M1 1l4 4 4-4" stroke="#aaa" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </span>
      </div>
      {open && (
        <div className="ss-dropdown">
          <input
            className="ss-input"
            autoFocus
            placeholder="搜索..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onClick={e => e.stopPropagation()}
          />
            <div className="ss-list">
            {showClear && <div className="ss-option" onMouseDown={() => select('')}>{placeholder}</div>}
            {filtered.map(o => (
              <div key={o}
                className={`ss-option${o === value ? ' active' : ''}`}
                onMouseDown={() => select(o)}>
                {o}
              </div>
            ))}
            {filtered.length === 0 && <div className="ss-empty">无匹配结果</div>}
          </div>
        </div>
      )}
    </div>
  )
}

export function StatCard({ label, value, color }) {
  return (
    <div className="stat-card" style={{ borderTop: `3px solid ${color || '#636EFA'}` }}>
      <div className="stat-value">{value ?? '-'}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}

export function MetricCards({ items }) {
  return (
    <div className="metric-grid">
      {items.map((item, i) => (
        <StatCard key={i} {...item} />
      ))}
    </div>
  )
}

const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50, 100]

export function TicketTable({ tickets, onExportCsv, showV2Cols = false, editMainOptions, editSubsByMain }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [editingNo, setEditingNo]         = useState(null)
  const [editMain, setEditMain]           = useState('')
  const [editSub, setEditSub]             = useState('')
  const [saving, setSaving]               = useState(false)
  const [localOverrides, setLocalOverrides] = useState({})

  const safeTickets = tickets || []

  const allMains = useMemo(() =>
    editMainOptions ?? [...new Set(safeTickets.map(t => t.main).filter(Boolean))].sort()
  , [editMainOptions, safeTickets])

  const subsForEditMain = useMemo(() => {
    if (editSubsByMain) {
      if (editMain) return editSubsByMain[editMain] || []
      return [...new Set(Object.values(editSubsByMain).flat())].sort()
    }
    const src = editMain ? safeTickets.filter(t => t.main === editMain) : safeTickets
    return [...new Set(src.map(t => t.sub).filter(Boolean))].sort()
  }, [editSubsByMain, editMain, safeTickets])

  const startEdit = (t) => {
    const ov = localOverrides[t.no]
    setEditMain(ov?.main ?? t.main ?? '')
    setEditSub(ov?.sub ?? t.sub ?? '')
    setEditingNo(t.no)
  }

  const handleSaveClassify = async (no) => {
    setSaving(true)
    try {
      await updateTicketClassify(no, editMain, editSub)
      setLocalOverrides(prev => ({ ...prev, [no]: { main: editMain, sub: editSub } }))
      setEditingNo(null)
    } catch { /* silent */ } finally {
      setSaving(false)
    }
  }

  const totalPages = Math.ceil(safeTickets.length / pageSize) || 1

  const pageTickets = useMemo(() => {
    return safeTickets.slice((page - 1) * pageSize, page * pageSize)
  }, [safeTickets, page, pageSize])

  // Reset to page 1 when tickets or pageSize changes
  React.useEffect(() => { setPage(1) }, [tickets, pageSize])

  const EXPORT_HEADERS = ['NO', 'problem_no', 'project_name', 'region', 'product_line', 'status', 'title', 'created_by', 'pic_name', 'case_analysis', 'resolve_method', 'created_date', '分类', '子类别', '分类方式',
    ...(showV2Cols ? ['工单完整性', '分类准确度', '影响系统'] : [])]
  const toRow = t => [
    t.no, t.problemNo, t.projectName, t.region, t.productLine, t.status,
    t.title, t.createdBy, t.picName, t.caseAnalysis, t.resolveMethod,
    t.createdDate, mainLabel(t.main), t.sub, methodLabel(t.method).label,
    ...(showV2Cols ? [t.completenessScore ?? '', t.confidence ?? '', t.affectedSystems ?? ''] : []),
  ]

  const handleExportCsv = () => {
    if (onExportCsv) { onExportCsv(); return }
    const csv = [EXPORT_HEADERS, ...safeTickets.map(toRow)]
      .map(r => r.map(c => `"${(c||'').replace(/"/g,'""')}"`).join(',')).join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `tickets_${new Date().toISOString().slice(0,10)}.csv`
    a.click()
  }

  const handleExportXlsx = () => {
    const ws = XLSX.utils.aoa_to_sheet([EXPORT_HEADERS, ...safeTickets.map(toRow)])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '工单明细')
    XLSX.writeFile(wb, `tickets_${new Date().toISOString().slice(0,10)}.xlsx`)
  }

  // Build page number list with ellipsis
  const pageNums = useMemo(() => {
    const pages = Array.from({ length: totalPages }, (_, i) => i + 1)
      .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 2)
    const result = []
    pages.forEach((p, i) => {
      if (i > 0 && p - pages[i - 1] > 1) result.push('…')
      result.push(p)
    })
    return result
  }, [page, totalPages])

  if (!safeTickets.length) return <div className="empty">暂无工单数据</div>

  return (
    <div className="table-wrapper">
      <div className="table-toolbar">
        <span className="table-count">共 {safeTickets.length} 条</span>
        <div className="export-btns">
          <button className="btn-outline" onClick={handleExportCsv}>导出 CSV</button>
          <button className="btn-outline" onClick={handleExportXlsx}>导出 Excel</button>
        </div>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>工单编号</th>
              <th>项目</th>
              <th>大区</th>
              <th>主类别</th>
              <th>子类别</th>
              <th>分类方式</th>
              {showV2Cols && <th>工单完整性</th>}
              {showV2Cols && <th>分类准确度</th>}
              {showV2Cols && <th>影响系统</th>}
              <th>标题</th>
              <th>创建时间</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {pageTickets.flatMap(t => {
              const isEditing = editingNo === t.no
              const effectiveMain = localOverrides[t.no]?.main ?? t.main
              const effectiveSub  = localOverrides[t.no]?.sub  ?? t.sub
              const rows = [
                <tr key={t.no}>
                  <td>
                    {t.ticketId
                      ? <a href={ticketUrl(t.ticketId)} target="_blank" rel="noreferrer">{t.no}</a>
                      : t.no}
                  </td>
                  <td>{t.projectName}</td>
                  <td>{t.region}</td>
                  <td><span className="badge" data-main={effectiveMain}>{mainLabel(effectiveMain)}</span></td>
                  <td>{effectiveSub}</td>
                  <td><span className={`method-badge ${methodLabel(t.method).cls}`}>{methodLabel(t.method).label}</span></td>
                  {showV2Cols && <td className="v2-score"><CompletenessBadge score={t.completenessScore} /></td>}
                  {showV2Cols && <td className="v2-confidence"><ConfidenceBadge value={t.confidence} /></td>}
                  {showV2Cols && <td className="v2-systems">{t.affectedSystems || '—'}</td>}
                  <td className="title-cell">{t.title}</td>
                  <td>{t.createdDate?.slice(0, 10)}</td>
                  <td>{t.status}</td>
                  <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                    <button
                      onClick={() => isEditing ? setEditingNo(null) : startEdit(t)}
                      title={isEditing ? '取消编辑' : '修改分类'}
                      style={{ padding: '2px 7px', fontSize: 12, borderRadius: 4, border: '1px solid', cursor: 'pointer', transition: 'all 0.15s',
                        borderColor: isEditing ? '#ef553b' : '#ddd',
                        background: isEditing ? '#fff0ee' : '#fff',
                        color: isEditing ? '#ef553b' : '#888' }}>
                      {isEditing ? '✕' : '✎'}
                    </button>
                  </td>
                </tr>
              ]
              if (isEditing) {
                rows.push(
                  <tr key={`${t.no}-edit`}>
                    <td colSpan={20} style={{ padding: 0 }}>
                      <div style={{ background: '#fffbf0', borderLeft: '3px solid #f5a623', padding: '12px 20px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>修改分类：</span>
                        <select value={editMain} onChange={e => { setEditMain(e.target.value); setEditSub('') }}
                          style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #ddd', minWidth: 140 }}>
                          <option value="">（未分类）</option>
                          {allMains.map(m => <option key={m} value={m}>{mainLabel(m)}</option>)}
                        </select>
                        <select value={editSub} onChange={e => setEditSub(e.target.value)}
                          style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #ddd', minWidth: 160 }}>
                          <option value="">（子类别）</option>
                          {subsForEditMain.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button onClick={() => handleSaveClassify(t.no)} disabled={saving}
                          style={{ fontSize: 11, padding: '3px 12px', borderRadius: 4, border: '1px solid #00b87a', background: '#00b87a', color: '#fff', cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
                          {saving ? '保存中…' : '确认'}
                        </button>
                        <button onClick={() => setEditingNo(null)}
                          style={{ fontSize: 11, padding: '3px 12px', borderRadius: 4, border: '1px solid #ddd', background: '#fff', cursor: 'pointer' }}>
                          取消
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              }
              return rows
            })}
          </tbody>
        </table>
      </div>
      <div className="table-pagination">
        <PageSizeSelect value={pageSize} onChange={v => setPageSize(v)} />
        <button className="pg-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>‹</button>
        {pageNums.map((p, i) => typeof p === 'string'
          ? <span key={`e${i}`} className="pg-ellipsis">…</span>
          : <button key={p} className={`pg-btn${p === page ? ' active' : ''}`} onClick={() => setPage(p)}>{p}</button>
        )}
        <button className="pg-btn" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>›</button>
      </div>
    </div>
  )
}

function PageSizeSelect({ value, onChange }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="pg-size-select" onBlur={() => setOpen(false)} tabIndex={0}>
      <div className="pg-size-trigger" onClick={() => setOpen(o => !o)}>
        {value}条/页 <span className="pg-size-arrow">{open ? '∧' : '∨'}</span>
      </div>
      {open && (
        <div className="pg-size-dropdown">
          {PAGE_SIZE_OPTIONS.map(s => (
            <div key={s}
              className={`pg-size-option${s === value ? ' active' : ''}`}
              onMouseDown={() => { onChange(s); setOpen(false) }}>
              {s}条/页
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ProgressBar({ current, total, message, status }) {
  if (status === 'idle') return null
  const pct = total > 0 ? Math.round((current / total) * 100) : 0
  const isDone = status === 'done'
  const isError = status === 'error'
  return (
    <div className={`progress-bar-wrap ${isError ? 'error' : ''}`}>
      <div className="progress-message">{message}</div>
      {!isDone && !isError && (
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  )
}
