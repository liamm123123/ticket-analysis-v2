import { useState, useEffect, useCallback } from 'react'
import { getAuditLogs } from '../api'
import { DateRangePicker } from '../components/DateRangePicker'

const METHOD_COLORS = { GET: '#6c757d', POST: '#0d6efd', PUT: '#fd7e14', DELETE: '#dc3545', PATCH: '#6f42c1' }

const PRESETS = [
  { label: '上周', preset: 'lastWeek' },
  { label: '上月', preset: 'lastMonth' },
  { label: '上季', preset: 'lastQuarter' },
  { label: '去年', preset: 'lastYear' },
]

function currentMonthStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function prevMonthStr(mon) {
  const [y, m] = mon.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}
function monthRange(mon) {
  const [y, m] = mon.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return { start: `${mon}-01`, end: `${mon}-${String(last).padStart(2, '0')}` }
}
function thisWeekRange() {
  const d = new Date(), day = d.getDay()
  const mon = new Date(d); mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1))
  const sun = new Date(mon); sun.setDate(mon.getDate() + 6)
  const fmt = x => `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`
  return { start: fmt(mon), end: fmt(sun) }
}
function lastWeekRange() {
  const r = thisWeekRange()
  const s = new Date(r.start); s.setDate(s.getDate() - 7)
  const e = new Date(r.end);   e.setDate(e.getDate() - 7)
  const fmt = x => `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`
  return { start: fmt(s), end: fmt(e) }
}
function lastQuarterRange() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1
  const q = Math.ceil(m / 3), pq = q === 1 ? 4 : q - 1, py = q === 1 ? y - 1 : y
  const s = (pq - 1) * 3 + 1
  const months = [s, s + 1, s + 2].map(mo => `${py}-${String(mo).padStart(2, '0')}`)
  return { start: months[0] + '-01', end: monthRange(months[2]).end }
}
function presetToRange(preset) {
  const cur = currentMonthStr()
  switch (preset) {
    case 'lastWeek':    return lastWeekRange()
    case 'lastMonth':   return monthRange(prevMonthStr(cur))
    case 'lastQuarter': return lastQuarterRange()
    case 'lastYear':    { const y = new Date().getFullYear() - 1; return { start: `${y}-01-01`, end: `${y}-12-31` } }
    default: return null
  }
}

function fmtTs(ms) {
  if (!ms) return '—'
  return new Date(Number(ms)).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

function fmtParams(params) {
  if (!params) return '—'
  try {
    const obj = JSON.parse(params)
    return Object.entries(obj).map(([k, v]) => `${k}=${Array.isArray(v) ? v[0] : v}`).join(' ')
  } catch {
    return params
  }
}

const PAGE_SIZE = 50

export default function AuditLog() {
  const [items, setItems]         = useState([])
  const [total, setTotal]         = useState(0)
  const [page, setPage]           = useState(1)
  const [loading, setLoading]     = useState(false)
  const [actor, setActor]         = useState('')
  const [pathFilter, setPath]     = useState('')
  const [datePreset, setPreset]   = useState('')
  const [customStart, setStart]   = useState('')
  const [customEnd, setEnd]       = useState('')

  const handlePreset = (p) => { setPreset(p); setStart(''); setEnd('') }
  const handleCustomDate = (s, e) => { setStart(s); setEnd(e); setPreset('') }

  const getRange = () => {
    if (datePreset) return presetToRange(datePreset)
    if (customStart || customEnd) return { start: customStart || '2000-01-01', end: customEnd || fmtToday() }
    return null
  }

  function fmtToday() {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  }

  const load = useCallback(async (p = 1) => {
    setLoading(true)
    try {
      const range = getRange()
      const from = range?.start ? new Date(range.start + 'T00:00:00+08:00').getTime() : undefined
      const to   = range?.end   ? new Date(range.end   + 'T23:59:59.999+08:00').getTime() : undefined
      const data = await getAuditLogs({ page: p, pageSize: PAGE_SIZE, actor: actor || undefined, path: pathFilter || undefined, from, to })
      setItems(data.items || [])
      setTotal(data.total || 0)
      setPage(p)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor, pathFilter, datePreset, customStart, customEnd])

  useEffect(() => { load(1) }, [load])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div style={{ padding: '20px 24px' }}>
      <h3 className="section-title" style={{ marginBottom: 16 }}>操作日志</h3>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
        <input
          className="filter-input"
          placeholder="用户邮箱"
          value={actor}
          onChange={e => setActor(e.target.value)}
          style={{ width: 200 }}
        />
        <input
          className="filter-input"
          placeholder="接口路径"
          value={pathFilter}
          onChange={e => setPath(e.target.value)}
          style={{ width: 220 }}
        />
        <DateRangePicker start={customStart} end={customEnd} onChange={handleCustomDate} />
        <button className="btn-primary" onClick={() => load(1)}>查询</button>
        <span style={{ marginLeft: 'auto', color: '#888', fontSize: 13 }}>共 {total} 条</span>
      </div>

      {/* Table */}
      {loading ? (
        <div className="loading">加载中...</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="user-mgmt-table" style={{ fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ whiteSpace: 'nowrap' }}>时间</th>
                <th>用户</th>
                <th>方法</th>
                <th>接口路径</th>
                <th>参数</th>
                <th>状态</th>
                <th>耗时(ms)</th>
                <th style={{ whiteSpace: 'nowrap' }}>调用AI</th>
                <th style={{ whiteSpace: 'nowrap' }}>Token用量</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', color: '#aaa', padding: 24 }}>暂无数据</td></tr>
              ) : items.map(row => (
                <tr key={row.id}>
                  <td style={{ whiteSpace: 'nowrap', color: '#888' }}>{fmtTs(row.ts)}</td>
                  <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.actor}</td>
                  <td>
                    <span style={{
                      display: 'inline-block', padding: '1px 7px', borderRadius: 4, fontSize: 11, fontWeight: 600,
                      background: METHOD_COLORS[row.method] || '#6c757d', color: '#fff'
                    }}>{row.method}</span>
                  </td>
                  <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'monospace' }}
                      title={row.path}>{row.path}</td>
                  <td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#888', fontSize: 12 }}
                      title={row.params || ''}>{fmtParams(row.params)}</td>
                  <td>
                    <span style={{ color: row.status >= 400 ? '#dc3545' : row.status >= 300 ? '#fd7e14' : '#28a745', fontWeight: 600 }}>
                      {row.status}
                    </span>
                  </td>
                  <td style={{ color: row.duration_ms > 2000 ? '#dc3545' : row.duration_ms > 500 ? '#fd7e14' : '#888' }}>
                    {row.duration_ms ?? '—'}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {row.llm_called ? <span style={{ color: '#00b87a', fontWeight: 600 }}>✓</span> : <span style={{ color: '#ccc' }}>—</span>}
                  </td>
                  <td style={{ color: row.llm_tokens > 0 ? '#0d6efd' : '#ccc' }}>
                    {row.llm_tokens > 0 ? Number(row.llm_tokens).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', gap: 6, marginTop: 14, alignItems: 'center', justifyContent: 'center' }}>
          <button className="btn-secondary" disabled={page <= 1} onClick={() => load(page - 1)}>上一页</button>
          <span style={{ fontSize: 13, color: '#888' }}>{page} / {totalPages}</span>
          <button className="btn-secondary" disabled={page >= totalPages} onClick={() => load(page + 1)}>下一页</button>
        </div>
      )}
    </div>
  )
}
