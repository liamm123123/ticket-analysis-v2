import { useState, useEffect, useCallback } from 'react'
import { getRecentVoc, troubleshootVoc } from '../api'
import { ticketUrl } from '../utils/colors'

function vocColor(code) {
  const COLORS = {
    'P1': '#EF553B', 'P2': '#636EFA', 'P3': '#FFA15A', 'P4': '#19D3F3',
    'P5': '#00CC96', 'P6': '#AB63FA', 'P7': '#FECB52', 'P8': '#FF6692',
  }
  const prefix = (code || '').slice(0, 2)
  return COLORS[prefix] || '#999'
}

function CodeTag({ code }) {
  const color = vocColor(code)
  return (
    <span style={{
      display: 'inline-block', background: color + '18', color,
      border: `1px solid ${color}40`, borderRadius: 4,
      padding: '1px 7px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap',
    }}>
      {code}
    </span>
  )
}

function renderInline(text) {
  if (!text) return null
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((p, i) => {
    if (/^\*\*.*\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>
    if (/^`.*`$/.test(p))       return <code key={i} style={{ background: '#f0f0f0', borderRadius: 3, padding: '1px 4px', fontSize: '0.9em' }}>{p.slice(1, -1)}</code>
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
    if (/^##### /.test(line))      elements.push(<h6 key={i} style={{ margin: '10px 0 3px', fontSize: 12, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(6))}</h6>)
    else if (/^#### /.test(line))  elements.push(<h5 key={i} style={{ margin: '12px 0 4px', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(5))}</h5>)
    else if (/^### /.test(line))      elements.push(<h4 key={i} style={{ margin: '14px 0 4px', fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{renderInline(line.slice(4))}</h4>)
    else if (/^## /.test(line))  elements.push(<h3 key={i} style={{ margin: '16px 0 6px', fontSize: 14, fontWeight: 700, color: '#1a1a2e', borderBottom: '1px solid #eee', paddingBottom: 4 }}>{renderInline(line.slice(3))}</h3>)
    else if (/^# /.test(line))   elements.push(<h2 key={i} style={{ margin: '16px 0 6px', fontSize: 15, fontWeight: 700 }}>{renderInline(line.slice(2))}</h2>)
    else if (/^!\[.*?\]\(.*?\)/.test(line)) {
      const m = line.match(/^!\[(.*?)\]\((.*?)\)/)
      if (m) elements.push(<img key={i} src={m[2]} alt={m[1]} style={{ maxWidth: '100%', borderRadius: 6, margin: '6px 0', display: 'block' }} />)
    }
    else if (/^(\d+)\. /.test(line)) elements.push(<div key={i} style={{ display: 'flex', gap: 6, margin: '3px 0', fontSize: 13, lineHeight: 1.6 }}><span style={{ color: '#636EFA', fontWeight: 600, minWidth: 20, flexShrink: 0 }}>{line.match(/^(\d+)/)[1]}.</span><span>{renderInline(line.replace(/^\d+\. /, ''))}</span></div>)
    else if (/^[-*] /.test(line)) elements.push(<div key={i} style={{ display: 'flex', gap: 6, margin: '3px 0', fontSize: 13, lineHeight: 1.6 }}><span style={{ color: '#636EFA', flexShrink: 0 }}>•</span><span>{renderInline(line.slice(2))}</span></div>)
    else if (/^[-_*]{3,}$/.test(line.trim())) elements.push(<hr key={i} style={{ border: 'none', borderTop: '1px solid #e8e8e8', margin: '10px 0' }} />)
    else if (/^\s{0,3}```/.test(line)) {
      const codeLines = []
      i++
      while (i < lines.length && !/^\s{0,3}```/.test(lines[i])) { codeLines.push(lines[i].replace(/^ {0,4}/, '')); i++ }
      elements.push(<pre key={i} style={{ background: '#f6f8fa', border: '1px solid #e8e8e8', borderRadius: 6, padding: '10px 14px', margin: '8px 0', overflowX: 'auto', fontSize: 12, lineHeight: 1.6, color: '#333', fontFamily: 'monospace' }}><code>{codeLines.join('\n')}</code></pre>)
    }
    else if (/^> /.test(line)) elements.push(<div key={i} style={{ borderLeft: '3px solid #d0d7de', paddingLeft: 12, margin: '4px 0', color: '#666', fontSize: 13, lineHeight: 1.7 }}>{renderInline(line.slice(2))}</div>)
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
    else if (line.trim() === '')  elements.push(<div key={i} style={{ height: 6 }} />)
    else                          elements.push(<div key={i} style={{ fontSize: 13, lineHeight: 1.7, margin: '2px 0' }}>{renderInline(line)}</div>)
    i++
  }
  return <div>{elements}</div>
}

export default function RecentVocSection() {
  const [since, setSince]           = useState('')
  const [sinceLabel, setSinceLabel] = useState('')
  const [rows, setRows]             = useState([])
  const [loading, setLoading]       = useState(false)
  const [expandedNo, setExpandedNo] = useState(null)
  const [loadingNo, setLoadingNo]   = useState(null)
  const [aiResults, setAiResults]   = useState({})

  const fetchRecent = useCallback(async (date) => {
    setLoading(true)
    try {
      const data = await getRecentVoc(date || '')
      setRows(data?.rows || [])
      setSinceLabel(data?.sinceLabel || '')
    } catch { setRows([]) }
    setLoading(false)
  }, [])

  useEffect(() => { fetchRecent(since) }, [since, fetchRecent])

  const handleAiClick = async (row) => {
    const no = row.no
    if (expandedNo === no) { setExpandedNo(null); return }
    if (aiResults[no]) { setExpandedNo(no); return }
    setLoadingNo(no); setExpandedNo(no)
    try {
      const data = await troubleshootVoc(no)
      setAiResults(prev => ({ ...prev, [no]: { content: data.content, cached: data.cached } }))
    } catch {
      setAiResults(prev => ({ ...prev, [no]: { content: '分析失败，请稍后重试。', cached: false } }))
    } finally { setLoadingNo(null) }
  }

  const handleReanalyze = async (no) => {
    setLoadingNo(no)
    setAiResults(prev => { const n = { ...prev }; delete n[no]; return n })
    try {
      const data = await troubleshootVoc(no, true)
      setAiResults(prev => ({ ...prev, [no]: { content: data.content, cached: false } }))
    } catch {
      setAiResults(prev => ({ ...prev, [no]: { content: '分析失败，请稍后重试。', cached: false } }))
    } finally { setLoadingNo(null) }
  }

  return (
    <div style={{ background: '#fff', borderRadius: 8, padding: '18px 20px', marginTop: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 700, fontSize: 14, color: '#1a1a2e' }}>最近更新的 VOC 问题</span>
        {sinceLabel && !loading && (
          <span style={{ fontSize: 12, color: '#888' }}>
            基准时间：<span style={{ color: '#636EFA', fontWeight: 600 }}>{sinceLabel}</span> 之后
          </span>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, color: '#aaa' }}>自定义：</span>
          <input type="date" value={since} onChange={e => setSince(e.target.value)}
            style={{ padding: '3px 8px', border: '1px solid #ddd', borderRadius: 4, fontSize: 12, color: '#333', cursor: 'pointer' }} />
          {since && (
            <button onClick={() => setSince('')}
              style={{ fontSize: 11, padding: '2px 6px', border: '1px solid #eee', borderRadius: 4, cursor: 'pointer', background: '#fafafa', color: '#999' }}>
              重置
            </button>
          )}
        </div>
        {!loading && <span style={{ fontSize: 12, color: '#aaa' }}>{rows.length} 条</span>}
        <button onClick={() => fetchRecent(since)} disabled={loading}
          style={{ fontSize: 11, padding: '3px 10px', border: '1px solid #ddd', borderRadius: 4, cursor: loading ? 'default' : 'pointer', background: '#fff', color: '#666' }}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#fafafa', borderBottom: '1px solid #eee' }}>
              {['工单编号', '发生日期', '项目名称', '标题', '最近修改', '现象分类', 'AI 排查'].map(h => (
                <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600, color: '#555', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const no = row.no
              const isExpanded = expandedNo === no
              const isLoading  = loadingNo === no
              const hasResult  = !!aiResults[no]
              const isCached   = aiResults[no]?.cached
              return [
                <tr key={no} style={{ borderBottom: isExpanded ? 'none' : '1px solid #f5f5f5', background: i % 2 === 0 ? '#fff' : '#fafbff' }}>
                  <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                    <a href={row.voc_id
                          ? `https://portal.geekplus.com/static/rsmp/#/ticket/createRCA/${row.voc_id}`
                          : ticketUrl(no)}
                       target="_blank" rel="noreferrer"
                       style={{ color: '#636EFA', textDecoration: 'none', fontWeight: 600 }}>{no}</a>
                  </td>
                  <td style={{ padding: '7px 10px', color: '#666', whiteSpace: 'nowrap', fontSize: 11 }}>{row.receive_date || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#666', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.project_name || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#444', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.title || ''}>{row.title || '-'}</td>
                  <td style={{ padding: '7px 10px', color: '#888', whiteSpace: 'nowrap', fontSize: 11 }}>{String(row.last_modified || '').slice(0, 16)}</td>
                  <td style={{ padding: '7px 10px', maxWidth: 200 }}>
                    {row.phenomenonMain
                      ? <><CodeTag code={row.phenomenonMain} />{row.phenomenonSub && <span style={{ color: '#999', fontSize: 11 }}> › {row.phenomenonSub}</span>}</>
                      : <span style={{ color: '#ccc', fontSize: 11 }}>未分类</span>}
                  </td>
                  <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                    <button onClick={() => handleAiClick(row)} disabled={isLoading}
                      style={{
                        padding: '2px 10px', fontSize: 11, fontWeight: 600, borderRadius: 4,
                        cursor: isLoading ? 'default' : 'pointer', border: '1px solid',
                        borderColor: isExpanded ? '#636EFA' : '#ddd',
                        background: isExpanded ? '#636EFA' : '#fff',
                        color: isExpanded ? '#fff' : '#636EFA',
                      }}>
                      {isLoading ? '分析中…' : isExpanded ? '收起' : 'AI 排查'}
                    </button>
                  </td>
                </tr>,
                isExpanded && (
                  <tr key={`${no}-ai`} style={{ borderBottom: '1px solid #f5f5f5' }}>
                    <td colSpan={7} style={{ padding: 0 }}>
                      <div style={{ background: '#f7f8ff', borderLeft: '3px solid #636EFA', padding: '16px 20px', margin: '0 0 2px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#636EFA' }}>
                            AI 排查分析 · {no}
                            {isCached && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 400, color: '#aaa', border: '1px solid #e0e0e0', borderRadius: 3, padding: '1px 5px' }}>已缓存</span>}
                          </span>
                          {hasResult && !isLoading && (
                            <button onClick={() => handleReanalyze(no)}
                              style={{ fontSize: 11, padding: '2px 8px', border: '1px solid #ddd', borderRadius: 3, cursor: 'pointer', background: '#fff', color: '#888' }}>
                              重新分析
                            </button>
                          )}
                        </div>
                        {isLoading && !hasResult
                          ? <div style={{ color: '#aaa', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid #636EFA', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                              正在调用 AI 分析，请稍候…
                            </div>
                          : <MdBlock text={aiResults[no]?.content} />
                        }
                      </div>
                    </td>
                  </tr>
                ),
              ]
            })}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: '#ccc', padding: 24 }}>该时间段内无更新记录</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
