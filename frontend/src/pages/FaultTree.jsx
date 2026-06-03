import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  getVocStats, getVocTrees, getVocTreeContent, generateVocTree,
  updateVocTree, deleteVocTree, createVocTreeFromDocument,
  getFaultTreeSkill, saveFaultTreeSkill, diagnoseIssue,
  getDiagnoseHistory, deleteDiagnoseHistoryItem,
  syncSubcategoryToSkillVoc,
} from '../api'
import RecentVocSection from '../components/RecentVocSection'

const VOC_COLORS = {
  'P1': '#EF553B', 'P2': '#636EFA', 'P3': '#FFA15A', 'P4': '#19D3F3',
  'P5': '#00CC96', 'P6': '#AB63FA', 'P7': '#FECB52', 'P8': '#FF6692',
}
function vocColor(code) {
  return VOC_COLORS[(code || '').slice(0, 2)] || '#888'
}

const TREE_TEMPLATE = `## 典型现象

-

## 通用处置步骤

1.

## 根因分析

### 根因1：[根因名称]

**排查步骤**
1.

**处置建议**
[处置方法]

## 预防措施

- `

function safeParse(str) {
  if (!str) return null
  let s = str.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/m, '').trim()
  s = s.replace(/,(\s*[}\]])/g, '$1')
  try { return JSON.parse(s) } catch { return null }
}

function isLegacyJson(content) {
  return content && content.trimStart().startsWith('{')
}

function jsonTreeToMarkdown(json) {
  if (!json) return ''
  const { typicalSymptoms = [], generalSteps = [], rootCauses = [], prevention = [] } = json
  const lines = []
  if (typicalSymptoms.length > 0) {
    lines.push('## 典型现象', '')
    typicalSymptoms.forEach(s => lines.push(`- ${s}`))
    lines.push('')
  }
  if (generalSteps.length > 0) {
    lines.push('## 通用处置步骤', '')
    generalSteps.forEach((s, i) => lines.push(`${i + 1}. ${s}`))
    lines.push('')
  }
  if (rootCauses.length > 0) {
    lines.push('## 根因分析', '')
    rootCauses.forEach(rc => {
      const freq = rc.frequency != null ? `（出现 ${rc.frequency} 次）` : ''
      lines.push(`### 根因：${rc.name}${freq}`, '')
      if (rc.checkSteps?.length > 0) {
        lines.push('**排查步骤**', '')
        rc.checkSteps.forEach((s, i) => lines.push(`${i + 1}. ${s}`))
        lines.push('')
      }
      if (rc.resolution) {
        lines.push('**处置建议**', '', rc.resolution, '')
      }
    })
  }
  if (prevention.length > 0) {
    lines.push('## 预防措施', '')
    prevention.forEach(s => lines.push(`- ${s}`))
    lines.push('')
  }
  return lines.join('\n')
}

function slugify(text) {
  return text.toLowerCase().replace(/\s+/g, '-').replace(/[^\w一-鿿\-]/g, '')
}

function renderInline(text) {
  if (!text) return null
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((p, i) => {
    if (/^\*\*.*\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>
    if (/^`.*`$/.test(p))       return <code key={i} style={{ background: '#f0f0f0', borderRadius: 3, padding: '1px 4px', fontSize: '0.9em' }}>{p.slice(1, -1)}</code>
    if (/^\[.*?\]\(.*?\)$/.test(p)) {
      const m = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (m) {
        const [, label, href] = m
        if (href.startsWith('#')) {
          return <a key={i} href={href} style={{ color: '#636EFA', textDecoration: 'none' }}
            onClick={e => { e.preventDefault(); document.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth' }) }}>
            {label}
          </a>
        }
        return <a key={i} href={href} target="_blank" rel="noreferrer" style={{ color: '#636EFA', textDecoration: 'none' }}>{label}</a>
      }
    }
    return p
  })
}

function MdBlock({ text }) {
  if (!text) return null
  const lines = text.split('\n')
  const elements = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^##### /.test(line)) {
      const t = line.slice(6)
      elements.push(<h6 key={i} id={slugify(t)} style={{ margin: '10px 0 3px', fontSize: 12, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(t)}</h6>)
    }
    else if (/^#### /.test(line)) {
      const t = line.slice(5)
      elements.push(<h5 key={i} id={slugify(t)} style={{ margin: '12px 0 4px', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(t)}</h5>)
    }
    else if (/^### /.test(line)) {
      const t = line.slice(4)
      elements.push(<h4 key={i} id={slugify(t)} style={{ margin: '14px 0 4px', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(t)}</h4>)
    }
    else if (/^## /.test(line)) {
      const t = line.slice(3)
      elements.push(<h3 key={i} id={slugify(t)} style={{ margin: '16px 0 6px', fontSize: 14, fontWeight: 700, color: '#1a1a2e', borderBottom: '1px solid #eee', paddingBottom: 4 }}>{renderInline(t)}</h3>)
    }
    else if (/^# /.test(line)) {
      const t = line.slice(2)
      elements.push(<h2 key={i} id={slugify(t)} style={{ margin: '16px 0 6px', fontSize: 15, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(t)}</h2>)
    }
    else if (/^!\[.*?\]\(.*?\)/.test(line)) {
      const m = line.match(/^!\[(.*?)\]\((.*?)\)/)
      if (m) elements.push(<img key={i} src={m[2]} alt={m[1]} style={{ maxWidth: '100%', borderRadius: 6, margin: '6px 0', display: 'block' }} />)
    }
    else if (/^\s{0,3}```/.test(line)) {
      const codeLines = []
      i++
      while (i < lines.length && !/^\s{0,3}```/.test(lines[i])) { codeLines.push(lines[i].replace(/^ {0,4}/, '')); i++ }
      elements.push(<pre key={i} style={{ background: '#f6f8fa', border: '1px solid #e8e8e8', borderRadius: 6, padding: '10px 14px', margin: '8px 0', overflowX: 'auto', fontSize: 12, lineHeight: 1.6, color: '#333', fontFamily: 'monospace' }}><code>{codeLines.join('\n')}</code></pre>)
    }
    else if (/^\|/.test(line)) {
      const tableLines = []
      while (i < lines.length && /^\|/.test(lines[i])) { tableLines.push(lines[i]); i++ }
      const isSep = r => /^[\s|:\-]+$/.test(r)
      const parseRow = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const dataRows = tableLines.filter(r => !isSep(r))
      if (dataRows.length > 0) {
        const [head, ...body] = dataRows
        elements.push(
          <div key={`t${i}`} style={{ overflowX: 'auto', margin: '10px 0' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
              <thead>
                <tr>{parseRow(head).map((c, j) => (
                  <th key={j} style={{ padding: '5px 10px', background: '#f5f6fa', border: '1px solid #e8e8e8', fontWeight: 600, color: '#444', whiteSpace: 'nowrap', textAlign: 'left' }}>{renderInline(c)}</th>
                ))}</tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri} style={{ background: ri % 2 === 0 ? '#fff' : '#fafbff' }}>
                    {parseRow(r).map((c, j) => (
                      <td key={j} style={{ padding: '5px 10px', border: '1px solid #e8e8e8', color: '#555', verticalAlign: 'top' }}>{renderInline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
      continue
    }
    else if (/^(\d+)\. /.test(line)) elements.push(
      <div key={i} style={{ display: 'flex', gap: 6, margin: '3px 0', fontSize: 13, lineHeight: 1.6 }}>
        <span style={{ color: '#636EFA', fontWeight: 600, minWidth: 20, flexShrink: 0 }}>{line.match(/^(\d+)/)[1]}.</span>
        <span>{renderInline(line.replace(/^\d+\. /, ''))}</span>
      </div>
    )
    else if (/^( {2,}|\t)[-*] /.test(line)) {
      const indent = line.match(/^( +|\t)/)[0].length
      const t = line.replace(/^[ \t]*[-*] /, '')
      elements.push(
        <div key={i} style={{ display: 'flex', gap: 6, margin: '2px 0', fontSize: 13, lineHeight: 1.6, paddingLeft: Math.min(indent, 6) * 6 }}>
          <span style={{ color: '#aaa', flexShrink: 0 }}>–</span>
          <span>{renderInline(t)}</span>
        </div>
      )
    }
    else if (/^[-*] /.test(line)) elements.push(
      <div key={i} style={{ display: 'flex', gap: 6, margin: '3px 0', fontSize: 13, lineHeight: 1.6 }}>
        <span style={{ color: '#636EFA', flexShrink: 0 }}>•</span>
        <span>{renderInline(line.slice(2))}</span>
      </div>
    )
    else if (/^[-_*]{3,}$/.test(line.trim())) elements.push(<hr key={i} style={{ border: 'none', borderTop: '1px solid #eee', margin: '10px 0' }} />)
    else if (/^> /.test(line)) elements.push(
      <div key={i} style={{ borderLeft: '3px solid #636EFA40', paddingLeft: 10, margin: '4px 0', color: '#666', fontSize: 13, lineHeight: 1.7 }}>{renderInline(line.slice(2))}</div>
    )
    else if (line.trim() === '') elements.push(<div key={i} style={{ height: 6 }} />)
    else elements.push(<div key={i} style={{ fontSize: 13, lineHeight: 1.7, margin: '2px 0' }}>{renderInline(line)}</div>)
    i++
  }
  return <div>{elements}</div>
}

// ── Diagnose Tab ──────────────────────────────────────────────────────────────
function DiagnoseSection() {
  const [history, setHistory]       = useState([])
  const [histLoading, setHistLoading] = useState(true)
  const [selectedId, setSelectedId] = useState(null)
  const [viewMode, setViewMode]     = useState('new')   // 'new' | 'history'
  const [problem, setProblem]       = useState('')
  const [loading, setLoading]       = useState(false)
  const [error, setError]           = useState('')
  const [hoverId, setHoverId]       = useState(null)
  const abortRef                    = useRef(null)

  useEffect(() => {
    getDiagnoseHistory()
      .then(data => setHistory(Array.isArray(data) ? data : []))
      .catch(() => setHistory([]))
      .finally(() => setHistLoading(false))
  }, [])

  const selectedItem = history.find(h => h.id === selectedId) || null

  const handleCancel = () => {
    abortRef.current?.abort()
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!problem.trim()) return
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true); setError('')
    try {
      const result = await diagnoseIssue({ problem }, controller.signal)
      const newItem = {
        id:             result.id,
        problem:        problem,
        matched_main:   result.matchedMain || '',
        matched_sub:    result.matchedSub  || '',
        result_content: result.content     || '',
        created_at:     new Date().toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-'),
      }
      setHistory(prev => [newItem, ...prev])
      setSelectedId(newItem.id)
      setViewMode('history')
      setProblem('')
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED' && err?.name !== 'CanceledError') {
        setError('分析失败，请稍后重试')
      }
    }
    setLoading(false)
  }

  const handleDelete = async (e, id) => {
    e.stopPropagation()
    try {
      await deleteDiagnoseHistoryItem(id)
      setHistory(prev => prev.filter(h => h.id !== id))
      if (selectedId === id) { setSelectedId(null); setViewMode('new') }
    } catch { /* ignore */ }
  }

  const exportMd = () => {
    if (!selectedItem) return
    const matchLine = selectedItem.matched_sub
      ? `> 参考排查树：**${selectedItem.matched_main ? selectedItem.matched_main + ' › ' : ''}${selectedItem.matched_sub}**`
      : '> 未匹配到已有排查树，基于通用知识诊断'
    const md = `# 问题诊断报告\n\n## 问题信息\n\n${selectedItem.problem}\n\n${matchLine}\n\n---\n\n${selectedItem.result_content}`
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `诊断报告_${new Date().toISOString().slice(0, 10)}.md`; a.click()
    URL.revokeObjectURL(url)
  }

  const sidebarItemStyle = (id) => ({
    padding: '10px 12px',
    cursor: 'pointer',
    borderRadius: 6,
    margin: '2px 6px',
    background: selectedId === id ? '#636EFA0e' : hoverId === id ? '#f7f8ff' : 'transparent',
    borderLeft: selectedId === id ? '2px solid #636EFA' : '2px solid transparent',
    position: 'relative',
    transition: 'background 0.15s',
  })

  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'stretch', minHeight: 460 }}>

      {/* ── Left: History Sidebar ── */}
      <div style={{ width: 220, flexShrink: 0, background: '#fff', borderRadius: 8, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '12px 12px 8px', borderBottom: '1px solid #f0f0f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>诊断历史</span>
          <button
            onClick={() => { setViewMode('new'); setSelectedId(null) }}
            className="btn-primary"
            style={{ fontSize: 11, padding: '3px 10px' }}>
            + 新建
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '6px 0' }}>
          {histLoading ? (
            <div style={{ color: '#ccc', fontSize: 12, padding: '16px 14px' }}>加载中…</div>
          ) : history.length === 0 ? (
            <div style={{ color: '#ccc', fontSize: 12, padding: '16px 14px' }}>暂无历史记录</div>
          ) : history.map(item => (
            <div key={item.id}
              style={sidebarItemStyle(item.id)}
              onClick={() => { setSelectedId(item.id); setViewMode('history') }}
              onMouseEnter={() => setHoverId(item.id)}
              onMouseLeave={() => setHoverId(null)}>
              <div style={{ fontSize: 12, color: selectedId === item.id ? '#636EFA' : '#333', lineHeight: 1.4, marginBottom: 4, paddingRight: 18, wordBreak: 'break-all' }}>
                {item.problem.length > 42 ? item.problem.slice(0, 42) + '…' : item.problem}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {item.matched_sub
                  ? <span style={{ fontSize: 10, background: '#636EFA12', color: '#636EFA', border: '1px solid #636EFA30', borderRadius: 3, padding: '1px 5px', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.matched_sub}</span>
                  : <span style={{ fontSize: 10, color: '#ccc' }}>通用知识</span>
                }
                <span style={{ fontSize: 10, color: '#bbb', marginLeft: 'auto' }}>{String(item.created_at || '').slice(0, 16)}</span>
              </div>
              {(hoverId === item.id || selectedId === item.id) && (
                <button
                  onClick={(e) => handleDelete(e, item.id)}
                  style={{ position: 'absolute', top: 6, right: 6, border: 'none', background: 'none', cursor: 'pointer', color: '#ccc', fontSize: 14, lineHeight: 1, padding: '1px 3px', borderRadius: 3 }}
                  title="删除">×</button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* ── Right: Query Form or History View ── */}
      <div style={{ flex: 1, minWidth: 0, background: '#fff', borderRadius: 8, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', padding: '18px 20px' }}>

        {viewMode === 'new' ? (
          <>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#1a1a2e', marginBottom: 14 }}>问题诊断</div>
            <form onSubmit={handleSubmit}>
              <textarea value={problem} onChange={e => setProblem(e.target.value)}
                placeholder="请描述问题现象，可包含项目、仓库、设备型号、报错信息、复现步骤等"
                rows={6} style={{ border: '1px solid #e0e0e0', borderRadius: 6, padding: '8px 10px', fontSize: 13, color: '#333', background: '#fff', outline: 'none', width: '100%', boxSizing: 'border-box', resize: 'vertical', lineHeight: 1.7, marginBottom: 10 }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button type="submit" className="btn-primary" disabled={loading || !problem.trim()} style={{ fontSize: 13, padding: '6px 18px' }}>
                  {loading ? '分析中...' : 'AI 排查'}
                </button>
                {loading && (
                  <>
                    <span style={{ fontSize: 12, color: '#aaa', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ display: 'inline-block', width: 12, height: 12, border: '2px solid #636EFA', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                      正在调用 AI 分析，预计需要 30–60 秒…
                    </span>
                    <button type="button" onClick={handleCancel}
                      style={{ fontSize: 12, padding: '4px 12px', border: '1px solid #ef553b60', borderRadius: 4, color: '#ef553b', background: '#fff5f5', cursor: 'pointer' }}>
                      取消
                    </button>
                  </>
                )}
                {error && <span style={{ fontSize: 12, color: '#ef553b' }}>{error}</span>}
              </div>
            </form>
          </>
        ) : selectedItem ? (
          <>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1a2e', lineHeight: 1.6, marginBottom: 6 }}>{selectedItem.problem}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {selectedItem.matched_sub
                    ? <span style={{ fontSize: 11, background: '#636EFA18', color: '#636EFA', border: '1px solid #636EFA40', borderRadius: 4, padding: '2px 8px', fontWeight: 600 }}>
                        匹配排查树：{selectedItem.matched_main && `${selectedItem.matched_main} › `}{selectedItem.matched_sub}
                      </span>
                    : <span style={{ fontSize: 11, color: '#bbb' }}>未匹配到已有排查树，基于通用知识诊断</span>
                  }
                  <span style={{ fontSize: 11, color: '#ccc' }}>{String(selectedItem.created_at || '').slice(0, 16)}</span>
                </div>
              </div>
              <button onClick={exportMd}
                style={{ flexShrink: 0, fontSize: 11, color: '#555', border: '1px solid #ddd', background: '#fafafa', borderRadius: 4, padding: '4px 10px', cursor: 'pointer' }}>
                导出 MD
              </button>
            </div>
            <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 14 }}>
              <MdBlock text={selectedItem.result_content} />
            </div>
          </>
        ) : (
          <div style={{ color: '#bbb', fontSize: 13, paddingTop: 20 }}>从左侧选择历史记录，或点击「+ 新建」开始诊断</div>
        )}
      </div>
    </div>
  )
}

// ── Knowledge Base Settings Tab ───────────────────────────────────────────────
function SkillEditor() {
  const [content, setContent] = useState('')
  const [mode, setMode]       = useState('preview')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [saveOk, setSaveOk]   = useState(false)
  const [dirty, setDirty]     = useState(false)
  const [showBackTop, setShowBackTop] = useState(false)
  const taRef      = useRef(null)
  const scrollRef  = useRef(null)

  const load = useCallback(() => {
    setLoading(true)
    getFaultTreeSkill().then(d => { setContent(d?.content || ''); setDirty(false) }).catch(() => {}).finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveFaultTreeSkill(content)
      setDirty(false); setSaveOk(true)
      setTimeout(() => setSaveOk(false), 2500)
    } catch {}
    setSaving(false)
  }

  const handlePaste = useCallback((e) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault()
        const file = item.getAsFile()
        const reader = new FileReader()
        reader.onload = ev => {
          const dataUrl = ev.target.result
          const ta = taRef.current
          if (!ta) return
          const before = content.slice(0, ta.selectionStart)
          const after  = content.slice(ta.selectionEnd)
          const insert = `\n![image](${dataUrl})\n`
          setContent(before + insert + after)
          setDirty(true)
          setTimeout(() => { ta.selectionStart = ta.selectionEnd = before.length + insert.length; ta.focus() }, 0)
        }
        reader.readAsDataURL(file)
        return
      }
    }
  }, [content])

  return (
    <div style={{ background: '#fff', borderRadius: 8, padding: '18px 20px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
      <div style={{ fontWeight: 700, fontSize: 14, color: '#1a1a2e', marginBottom: 14 }}>故障排查知识库（全局）</div>
      <div style={{ fontSize: 12, color: '#aaa', marginBottom: 12 }}>
        这里维护通用运维知识（命令、日志路径、参数名等），在 AI 生成排查手册和诊断时自动注入为背景知识。
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        {['preview', 'edit'].map(m => (
          <button key={m} onClick={() => setMode(m)} style={{
            fontSize: 12, padding: '3px 12px', borderRadius: 4, cursor: 'pointer',
            border: `1px solid ${mode === m ? '#636EFA' : '#ddd'}`,
            background: mode === m ? '#636EFA' : '#fff',
            color: mode === m ? '#fff' : '#666', fontWeight: mode === m ? 600 : 400,
          }}>
            {m === 'preview' ? '预览' : '编辑'}
          </button>
        ))}
        <button onClick={load} disabled={loading}
          style={{ fontSize: 11, padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, cursor: loading ? 'default' : 'pointer', background: '#fafafa', color: '#666' }}>
          {loading ? '加载中…' : '刷新'}
        </button>
        {mode === 'edit' && (
          <>
            <button onClick={handleSave} disabled={saving || !dirty} className="btn-primary"
              style={{ fontSize: 12, padding: '3px 14px', marginLeft: 4, opacity: dirty ? 1 : 0.5 }}>
              {saving ? '保存中…' : '保存'}
            </button>
            {saveOk && <span style={{ fontSize: 12, color: '#00CC96' }}>已保存</span>}
            <span style={{ fontSize: 11, color: '#bbb', marginLeft: 4 }}>可 Ctrl+V 粘贴截图</span>
          </>
        )}
      </div>
      {mode === 'edit' ? (
        <textarea ref={taRef} value={content}
          onChange={e => { setContent(e.target.value); setDirty(true) }}
          onPaste={handlePaste}
          placeholder="（暂无内容）" rows={24}
          style={{ border: '1px solid #e0e0e0', borderRadius: 6, padding: '10px 12px', fontSize: 12, color: '#333', background: '#fff', outline: 'none', width: '100%', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'monospace', lineHeight: 1.7 }} />
      ) : (
        <div ref={scrollRef}
          onScroll={e => setShowBackTop(e.target.scrollTop > 300)}
          style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: '12px 16px', minHeight: 200, background: '#fafbff', maxHeight: '75vh', overflowY: 'auto', position: 'relative' }}>
          {content ? <MdBlock text={content} /> : <span style={{ color: '#ccc', fontSize: 13 }}>（暂无内容）</span>}
          {showBackTop && (
            <button
              onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
              style={{
                position: 'sticky', bottom: 16, float: 'right',
                fontSize: 12, padding: '5px 12px', borderRadius: 20,
                background: '#636EFA', color: '#fff', border: 'none',
                cursor: 'pointer', boxShadow: '0 2px 8px rgba(99,110,250,0.4)',
                display: 'flex', alignItems: 'center', gap: 4,
              }}>
              ↑ 返回目录
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ── Main Component ─────────────────────────────────────────────────────────────
export default function FaultTree() {
  const [activeTab, setActiveTab]         = useState('diagnose')
  const [vocTrees, setVocTrees]           = useState([])
  const [vocStats, setVocStats]           = useState(null)
  const [selectedMain, setSelectedMain]   = useState(null)
  const [selectedSub, setSelectedSub]     = useState(null)
  const [treeContent, setTreeContent]     = useState('')
  const [treeInfo, setTreeInfo]           = useState(null)
  const [treeLoading, setTreeLoading]     = useState(false)
  const [editMode, setEditMode]           = useState(false)
  const [editContent, setEditContent]     = useState('')
  const [saving, setSaving]               = useState(false)
  const [generating, setGenerating]       = useState(false)
  const [deleting, setDeleting]           = useState(false)
  const [expandedMains, setExpandedMains] = useState(new Set())
  const [pendingNewMains, setPendingNewMains] = useState([])
  const [addingMain, setAddingMain]       = useState(false)
  const [newMainName, setNewMainName]     = useState('')
  const [syncNotice, setSyncNotice]       = useState('')  // 同步提示
  const [addingSubFor, setAddingSubFor]   = useState(null)
  const [newSubName, setNewSubName]       = useState('')
  const [showImport, setShowImport]       = useState(false)
  const [importDoc, setImportDoc]         = useState('')
  const [importing, setImporting]         = useState(false)
  const [importError, setImportError]     = useState('')
  const [showCompleteManual, setShowCompleteManual] = useState(false)
  const [completeManualText, setCompleteManualText] = useState('')
  const [loadingComplete, setLoadingComplete]       = useState(false)

  useEffect(() => {
    getVocStats().then(setVocStats).catch(() => {})
    getVocTrees().then(setVocTrees).catch(() => {})
  }, [])

  // Respond to AI badge clicks (#ai hash) → jump to AI 排查 tab
  useEffect(() => {
    const consumeHash = () => {
      if (window.location.hash === '#ai') {
        setActiveTab('diagnose')
        const url = window.location.pathname + window.location.search
        window.history.replaceState(window.history.state, '', url)
      }
    }
    consumeHash()
    window.addEventListener('hashchange', consumeHash)
    return () => window.removeEventListener('hashchange', consumeHash)
  }, [])

  // Auto-expand all mains on first load
  useEffect(() => {
    if (vocTrees.length > 0) {
      const mains = [...new Set(vocTrees.map(t => t.phenomenon_main).filter(Boolean))]
      setExpandedMains(prev => new Set([...prev, ...mains]))
    }
  }, [vocTrees.length]) // eslint-disable-line

  const phenMains = useMemo(() => {
    const fromTrees = vocTrees.map(t => t.phenomenon_main)
    return [...new Set([...fromTrees, ...pendingNewMains])].filter(Boolean).sort()
  }, [vocTrees, pendingNewMains])

  const subsForMain = useCallback((main) => {
    const fromTrees = vocTrees.filter(t => t.phenomenon_main === main).map(t => t.phenomenon_sub)
    return [...new Set(fromTrees)].filter(Boolean).sort()
  }, [vocTrees])

  const hasTree = useCallback((main, sub) =>
    vocTrees.some(t => t.phenomenon_main === main && t.phenomenon_sub === sub)
  , [vocTrees])

  const treeInfoOf = useCallback((main, sub) =>
    vocTrees.find(t => t.phenomenon_main === main && t.phenomenon_sub === sub)
  , [vocTrees])

  // Load tree content for selected (main, sub)
  const loadTree = useCallback(async (main, sub) => {
    setTreeLoading(true)
    setTreeContent(''); setTreeInfo(null)
    try {
      const row = await getVocTreeContent(main, sub)
      if (row?.content) {
        const raw = row.content
        const md  = isLegacyJson(raw) ? jsonTreeToMarkdown(safeParse(raw)) : raw
        setTreeContent(md)
        setTreeInfo({ record_count: row.record_count, generated_at: row.generated_at })
      }
    } catch {}
    setTreeLoading(false)
  }, [])

  const handleSelectSub = useCallback((main, sub) => {
    setSelectedMain(main); setSelectedSub(sub)
    setEditMode(false); setShowImport(false); setImportDoc(''); setImportError('')
    if (hasTree(main, sub)) loadTree(main, sub)
    else { setTreeContent(''); setTreeInfo(null) }
  }, [hasTree, loadTree])

  // Toggle expand
  const toggleMain = (main) => setExpandedMains(prev => {
    const s = new Set(prev); s.has(main) ? s.delete(main) : s.add(main); return s
  })

  // Create new main category
  const handleCreateMain = () => {
    const name = newMainName.trim()
    if (!name) return
    const maxP = phenMains.reduce((max, m) => {
      const match = m.match(/^P(\d+)/)
      return match ? Math.max(max, parseInt(match[1])) : max
    }, 0)
    const fullName = `P${maxP + 1} ${name}`
    setPendingNewMains(prev => [...prev, fullName])
    setExpandedMains(prev => new Set([...prev, fullName]))
    setAddingMain(false); setNewMainName('')
    setAddingSubFor(fullName)
  }

  // Create new sub category (saves empty tree to DB)
  const handleCreateSub = async (main) => {
    const name = newSubName.trim()
    if (!name) return
    try {
      await updateVocTree(main, name, ' ')
      const trees = await getVocTrees()
      setVocTrees(trees)
      setPendingNewMains(prev => prev.filter(m => m !== main))
      setAddingSubFor(null); setNewSubName('')
      setSelectedMain(main); setSelectedSub(name)
      setTreeContent(''); setTreeInfo(null)
      setEditMode(true); setEditContent(TREE_TEMPLATE)
      setShowImport(false)

      // 异步同步到 skill_voc（不阻塞 UI）
      setSyncNotice('正在同步到分类提示词…')
      syncSubcategoryToSkillVoc(main, name)
        .then(() => {
          setSyncNotice('已同步到分类提示词')
          setTimeout(() => setSyncNotice(''), 3000)
        })
        .catch(() => {
          setSyncNotice('分类提示词同步失败，可手动在知识库设置中补充')
          setTimeout(() => setSyncNotice(''), 5000)
        })
    } catch { /* ignore */ }
  }

  // Generate from VOC history
  const handleGenerate = async () => {
    if (!selectedMain || !selectedSub) return
    setGenerating(true)
    try {
      const result = await generateVocTree(selectedMain, selectedSub)
      const raw = result?.content || ''
      const md  = isLegacyJson(raw) ? jsonTreeToMarkdown(safeParse(raw)) : raw
      setTreeContent(md)
      setTreeInfo({ record_count: null, generated_at: new Date().toISOString().slice(0, 10) })
      const trees = await getVocTrees(); setVocTrees(trees)
    } catch (e) {
      alert('生成失败：' + (e?.response?.data?.error || e.message || '请重试'))
    }
    setGenerating(false)
  }

  // Save manual edits
  const handleSave = async () => {
    if (!selectedMain || !selectedSub) return
    setSaving(true)
    try {
      await updateVocTree(selectedMain, selectedSub, editContent)
      setTreeContent(editContent); setEditMode(false)
      const trees = await getVocTrees(); setVocTrees(trees)
    } catch {}
    setSaving(false)
  }

  // Import from document
  const handleImport = async () => {
    if (!importDoc.trim() || !selectedMain || !selectedSub) return
    setImporting(true); setImportError('')
    try {
      const result = await createVocTreeFromDocument(selectedMain, selectedSub, importDoc)
      const raw = result?.content || ''
      const md  = isLegacyJson(raw) ? jsonTreeToMarkdown(safeParse(raw)) : raw
      setTreeContent(md)
      setTreeInfo({ record_count: null, generated_at: new Date().toISOString().slice(0, 10) })
      setImportDoc(''); setShowImport(false)
      const trees = await getVocTrees(); setVocTrees(trees)
    } catch { setImportError('处理失败，请稍后重试') }
    setImporting(false)
  }

  // Delete tree
  const handleDelete = async () => {
    if (!selectedSub || !window.confirm(`确定删除「${selectedSub}」的排查手册吗？`)) return
    setDeleting(true)
    try {
      await deleteVocTree(selectedMain, selectedSub)
      setTreeContent(''); setTreeInfo(null); setEditMode(false)
      const trees = await getVocTrees(); setVocTrees(trees)
    } catch {}
    setDeleting(false)
  }

  // Export single tree as MD
  const exportMd = () => {
    if (!treeContent) return
    const blob = new Blob([treeContent], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `${selectedSub}_排查手册.md`; a.click()
    URL.revokeObjectURL(url)
  }

  // Load & show complete manual
  const openCompleteManual = async () => {
    setShowCompleteManual(true); setLoadingComplete(true); setCompleteManualText('')
    try {
      const grouped = {}
      vocTrees.forEach(t => {
        if (!grouped[t.phenomenon_main]) grouped[t.phenomenon_main] = []
        grouped[t.phenomenon_main].push(t.phenomenon_sub)
      })
      const mains = Object.keys(grouped).sort()
      const results = await Promise.all(
        vocTrees.map(t => getVocTreeContent(t.phenomenon_main, t.phenomenon_sub).catch(() => null))
      )
      let idx = 0
      let md = '# 极智嘉仓储机器人故障排查手册\n\n'
      for (const main of mains) {
        md += `---\n\n# ${main}\n\n`
        for (const sub of grouped[main].sort()) {
          const row = results[idx++]
          if (row?.content) {
            const content = isLegacyJson(row.content) ? jsonTreeToMarkdown(safeParse(row.content)) : row.content
            md += `## ${sub}\n\n${content}\n\n`
          }
        }
      }
      setCompleteManualText(md)
    } catch {}
    setLoadingComplete(false)
  }

  const exportCompleteManual = () => {
    if (!completeManualText) return
    const blob = new Blob([completeManualText], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = '极智嘉故障排查手册.md'; a.click()
    URL.revokeObjectURL(url)
  }

  // ── Render ───────────────────────────────────────────────────────────────────
  const tabStyle = (key) => ({
    padding: '8px 18px', fontSize: 13, cursor: 'pointer', border: 'none', background: 'none',
    fontWeight: activeTab === key ? 700 : 400,
    color: activeTab === key ? '#636EFA' : '#888',
    borderBottom: activeTab === key ? '2px solid #636EFA' : '2px solid transparent',
  })

  const btnStyle = {
    fontSize: 12, padding: '4px 12px', borderRadius: 4, cursor: 'pointer',
    border: '1px solid #ddd', background: '#fff', color: '#555',
  }

  return (
    <div style={{ padding: '0 8px' }}>
      {/* Sub-tab bar */}
      <div style={{ display: 'flex', borderBottom: '1px solid #eee', marginBottom: 16 }}>
        <button style={tabStyle('diagnose')} onClick={() => setActiveTab('diagnose')}>AI 排查</button>
        <button style={tabStyle('manual')}   onClick={() => setActiveTab('manual')}>排查手册</button>
        <button style={tabStyle('settings')} onClick={() => setActiveTab('settings')}>知识库设置</button>
      </div>

      {/* ── Manual Tab ── */}
      {activeTab === 'manual' && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'stretch' }}>

          {/* Left panel: category nav */}
          <div style={{ width: 240, flexShrink: 0, background: '#fff', borderRadius: 8, padding: '12px 0', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', minHeight: 400 }}>
            {/* Header */}
            <div style={{ padding: '0 12px 10px', borderBottom: '1px solid #f0f0f0', marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>分类导航</span>
                <button onClick={openCompleteManual}
                  style={{ fontSize: 11, color: '#636EFA', border: '1px solid #636EFA40', borderRadius: 4, background: 'none', padding: '2px 7px', cursor: 'pointer' }}>
                  完整手册
                </button>
              </div>
              {addingMain ? (
                <div style={{ display: 'flex', gap: 4 }}>
                  <input value={newMainName} onChange={e => setNewMainName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleCreateMain(); if (e.key === 'Escape') { setAddingMain(false); setNewMainName('') } }}
                    placeholder="分类名（自动加 P 编号）" autoFocus
                    style={{ flex: 1, fontSize: 11, border: '1px solid #ddd', borderRadius: 4, padding: '3px 6px', outline: 'none' }} />
                  <button onClick={handleCreateMain}
                    style={{ fontSize: 11, color: '#fff', background: '#636EFA', border: 'none', borderRadius: 4, padding: '3px 8px', cursor: 'pointer' }}>✓</button>
                  <button onClick={() => { setAddingMain(false); setNewMainName('') }}
                    style={{ fontSize: 11, color: '#888', border: '1px solid #ddd', background: '#fff', borderRadius: 4, padding: '3px 6px', cursor: 'pointer' }}>✕</button>
                </div>
              ) : (
                <button onClick={() => setAddingMain(true)}
                  style={{ fontSize: 11, color: '#636EFA', border: '1px dashed #636EFA60', borderRadius: 4, background: 'none', padding: '3px 0', cursor: 'pointer', width: '100%' }}>
                  + 新建大分类
                </button>
              )}
            </div>

            {/* Tree list */}
            <div style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 300px)' }}>
              {phenMains.length === 0 && (
                <div style={{ color: '#bbb', fontSize: 12, padding: '14px 14px' }}>暂无分类数据</div>
              )}
              {phenMains.map(main => {
                const subs     = subsForMain(main)
                const expanded = expandedMains.has(main)
                const color    = vocColor(main)
                return (
                  <div key={main}>
                    {/* Main row */}
                    <div onClick={() => toggleMain(main)} style={{
                      display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px',
                      cursor: 'pointer', userSelect: 'none',
                    }}>
                      <span style={{ fontSize: 9, color: color, flexShrink: 0, width: 10 }}>
                        {expanded ? '▼' : '▶'}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#1a1a2e', flex: 1, lineHeight: 1.35 }}>{main}</span>
                      <span style={{ fontSize: 10, color: '#ccc', flexShrink: 0 }}>{subs.length}</span>
                    </div>

                    {/* Sub rows */}
                    {expanded && (
                      <>
                        {subs.map(sub => {
                          const exists     = hasTree(main, sub)
                          const isSelected = selectedMain === main && selectedSub === sub
                          return (
                            <div key={sub} onClick={() => handleSelectSub(main, sub)} style={{
                              display: 'flex', alignItems: 'center', gap: 6,
                              padding: '5px 12px 5px 26px', cursor: 'pointer',
                              background: isSelected ? '#636EFA0e' : 'transparent',
                              borderLeft: isSelected ? '2px solid #636EFA' : '2px solid transparent',
                            }}>
                              <span style={{ color: exists ? color : '#ccc', fontSize: 10, flexShrink: 0 }}>
                                {exists ? '●' : '○'}
                              </span>
                              <span style={{ fontSize: 12, color: isSelected ? '#636EFA' : '#444', flex: 1, lineHeight: 1.35 }}>{sub}</span>
                            </div>
                          )
                        })}

                        {/* Add sub input */}
                        {addingSubFor === main ? (
                          <div style={{ padding: '4px 12px 6px 26px', display: 'flex', gap: 4 }}>
                            <input value={newSubName} onChange={e => setNewSubName(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') handleCreateSub(main); if (e.key === 'Escape') { setAddingSubFor(null); setNewSubName('') } }}
                              placeholder="子分类名称" autoFocus
                              style={{ flex: 1, fontSize: 11, border: '1px solid #ddd', borderRadius: 4, padding: '3px 6px', outline: 'none' }} />
                            <button onClick={() => handleCreateSub(main)}
                              style={{ fontSize: 10, color: '#fff', background: '#636EFA', border: 'none', borderRadius: 4, padding: '2px 6px', cursor: 'pointer' }}>✓</button>
                            <button onClick={() => { setAddingSubFor(null); setNewSubName('') }}
                              style={{ fontSize: 10, color: '#888', border: '1px solid #ddd', background: '#fff', borderRadius: 4, padding: '2px 4px', cursor: 'pointer' }}>✕</button>
                          </div>
                        ) : (
                          <div style={{ padding: '2px 12px 8px 26px' }}>
                            <button onClick={() => { setAddingSubFor(main); setNewSubName('') }}
                              style={{ fontSize: 11, color: '#bbb', border: '1px dashed #e0e0e0', borderRadius: 4, background: 'none', padding: '2px 0', cursor: 'pointer', width: '100%' }}>
                              + 新建子分类
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Right panel: content editor */}
          <div style={{ flex: 1, minWidth: 0, background: '#fff', borderRadius: 8, padding: '16px 20px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', minHeight: 400 }}>
            {/* 同步提示 */}
            {syncNotice && (
              <div style={{
                marginBottom: 10, padding: '6px 12px', borderRadius: 6, fontSize: 12,
                background: syncNotice.includes('失败') ? '#fff5f5' : '#f0f7ff',
                color: syncNotice.includes('失败') ? '#e53e3e' : '#636EFA',
                border: `1px solid ${syncNotice.includes('失败') ? '#fed7d7' : '#c3d9ff'}`,
              }}>
                {syncNotice.includes('正在') ? '⏳ ' : syncNotice.includes('失败') ? '⚠️ ' : '✓ '}{syncNotice}
              </div>
            )}
            {!selectedSub ? (
              <div style={{ color: '#bbb', fontSize: 13, padding: '24px 0' }}>
                从左侧选择或新建子分类
              </div>
            ) : (
              <>
                {/* Header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: '#aaa' }}>{selectedMain}</span>
                  <span style={{ color: '#ddd' }}>›</span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#1a1a2e' }}>{selectedSub}</span>
                  {treeInfo?.record_count > 0 && (
                    <span style={{ fontSize: 11, color: '#bbb' }}>· 基于 {treeInfo.record_count} 条记录</span>
                  )}
                  {treeInfo?.generated_at && (
                    <span style={{ fontSize: 11, color: '#ccc' }}>· {String(treeInfo.generated_at).slice(0, 10)}</span>
                  )}
                </div>

                {/* Toolbar */}
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
                  {editMode ? (
                    <>
                      <button onClick={handleSave} disabled={saving} className="btn-primary" style={{ fontSize: 12, padding: '4px 14px' }}>
                        {saving ? '保存中…' : '保存'}
                      </button>
                      <button onClick={() => setEditMode(false)} disabled={saving} style={btnStyle}>取消</button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => { setEditMode(true); setEditContent(treeContent || TREE_TEMPLATE) }} style={btnStyle}>编辑</button>
                      <button onClick={handleGenerate} disabled={generating} style={btnStyle}>
                        {generating ? 'AI 生成中…' : 'AI 重新生成'}
                      </button>
                      <button onClick={() => { setShowImport(v => !v); setImportError('') }}
                        style={{ ...btnStyle, background: showImport ? '#f5f5f5' : '#fff' }}>
                        {showImport ? '收起导入' : '从文档导入'}
                      </button>
                      {treeContent && treeContent.trim() && treeContent.trim() !== ' ' && (
                        <button onClick={exportMd} style={btnStyle}>导出 MD</button>
                      )}
                      <button onClick={handleDelete} disabled={deleting || !hasTree(selectedMain, selectedSub)}
                        style={{ ...btnStyle, border: '1px solid #ef553b50', color: '#ef553b', marginLeft: 'auto', opacity: hasTree(selectedMain, selectedSub) ? 1 : 0.4 }}>
                        {deleting ? '删除中…' : '删除'}
                      </button>
                    </>
                  )}
                </div>

                {/* Import panel */}
                {showImport && !editMode && (
                  <div style={{ border: '1px solid #e8eeff', borderRadius: 6, padding: '12px 14px', marginBottom: 14, background: '#f7f8ff' }}>
                    <div style={{ fontSize: 12, color: '#555', marginBottom: 6 }}>
                      粘贴故障排查文档，AI 将自动解析并合并到「{selectedSub}」中：
                    </div>
                    <textarea value={importDoc} onChange={e => { setImportDoc(e.target.value); setImportError('') }}
                      placeholder="粘贴文档内容…" rows={8}
                      style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #ddd', borderRadius: 4, padding: '6px 8px', fontSize: 12, fontFamily: 'monospace', lineHeight: 1.6, resize: 'vertical', outline: 'none', background: '#fff' }} />
                    <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                      <button onClick={handleImport} disabled={importing || !importDoc.trim()} className="btn-primary" style={{ fontSize: 12, padding: '4px 14px' }}>
                        {importing ? 'AI 处理中…' : 'AI 导入合并'}
                      </button>
                      {importing && (
                        <span style={{ fontSize: 12, color: '#aaa', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ display: 'inline-block', width: 12, height: 12, border: '2px solid #636EFA', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                          AI 处理中，请稍候…
                        </span>
                      )}
                      {importError && <span style={{ fontSize: 12, color: '#ef553b' }}>{importError}</span>}
                    </div>
                  </div>
                )}

                {/* Content area */}
                {treeLoading ? (
                  <div style={{ color: '#aaa', fontSize: 13, padding: '20px 0' }}>加载中…</div>
                ) : editMode ? (
                  <textarea value={editContent} onChange={e => setEditContent(e.target.value)}
                    rows={28} style={{
                      width: '100%', boxSizing: 'border-box', border: '1px solid #ddd', borderRadius: 6,
                      padding: '10px 12px', fontSize: 13, fontFamily: 'monospace', lineHeight: 1.7,
                      resize: 'vertical', outline: 'none',
                    }} />
                ) : treeContent && treeContent.trim() && treeContent.trim() !== ' ' ? (
                  <div style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: '14px 16px', background: '#fafbff' }}>
                    <MdBlock text={treeContent} />
                  </div>
                ) : (
                  <div style={{ padding: '20px 0' }}>
                    <div style={{ color: '#bbb', fontSize: 13, marginBottom: 14 }}>该子分类暂无排查手册</div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={handleGenerate} disabled={generating} className="btn-primary" style={{ fontSize: 12, padding: '5px 16px' }}>
                        {generating ? 'AI 生成中…' : 'AI 生成排查手册'}
                      </button>
                      <button onClick={() => { setEditMode(true); setEditContent(TREE_TEMPLATE) }} style={btnStyle}>手动新建</button>
                      <button onClick={() => setShowImport(true)} style={btnStyle}>从文档导入</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div style={{ display: activeTab === 'diagnose' ? 'block' : 'none' }}>
        <DiagnoseSection />
        <RecentVocSection />
      </div>
      <div style={{ display: activeTab === 'settings' ? 'block' : 'none' }}>
        <SkillEditor />
      </div>

      {/* Complete manual modal */}
      {showCompleteManual && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 10, width: '80vw', maxWidth: 900, height: '88vh', display: 'flex', flexDirection: 'column', padding: '20px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexShrink: 0 }}>
              <span style={{ fontSize: 16, fontWeight: 700, color: '#1a1a2e' }}>完整排查手册</span>
              <div style={{ display: 'flex', gap: 8 }}>
                {completeManualText && (
                  <button onClick={exportCompleteManual} style={btnStyle}>导出 MD</button>
                )}
                <button onClick={() => setShowCompleteManual(false)}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 22, color: '#aaa', lineHeight: 1, padding: '0 4px' }}>×</button>
              </div>
            </div>
            <div style={{ flex: 1, overflow: 'auto', background: '#fafbff', borderRadius: 6, padding: '14px 18px' }}>
              {loadingComplete
                ? <div style={{ color: '#aaa', fontSize: 13 }}>加载中…</div>
                : <MdBlock text={completeManualText} />
              }
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
