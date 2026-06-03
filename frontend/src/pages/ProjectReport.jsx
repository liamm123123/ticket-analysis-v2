import { useState, useEffect } from 'react'
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
         HeadingLevel, AlignmentType, WidthType, BorderStyle } from 'docx'
import { getReportProjects, generateReport } from '../api'
import { DateRangePicker } from '../components/DateRangePicker'
import { StatCard } from '../components/Common'
import { ticketUrl } from '../utils/colors'

function toMon(dateStr) {
  return dateStr ? dateStr.slice(0, 7) : ''
}

function fmtGeneratedAt(ts) {
  if (!ts) return ''
  try {
    const d = new Date(ts)
    if (isNaN(d)) return ts  // fallback for old "yyyy-MM-dd HH:mm" strings
    return d.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\//g, '-')
  } catch { return ts }
}

const CACHE_KEY = (type) => `projectReport_cache_${type}`

export default function ProjectReport({ type = 'sa' }) {
  const [projects, setProjects] = useState([])
  const [projectInput, setProjectInput] = useState('')
  const [startDate, setStartDate] = useState('2026-01-01')
  const [endDate, setEndDate] = useState('2026-03-31')
  const [loading, setLoading] = useState(false)
  const [loadingProjects, setLoadingProjects] = useState(true)
  const [error, setError] = useState(null)
  const [report, setReport] = useState(null)
  const [showNeedsReview, setShowNeedsReview] = useState(false)
  const [fromCache, setFromCache] = useState(false)

  useEffect(() => {
    setLoadingProjects(true)
    getReportProjects(type)
      .then(data => { setProjects(data || []); setLoadingProjects(false) })
      .catch(() => { setLoadingProjects(false) })
    try {
      const saved = localStorage.getItem(CACHE_KEY(type))
      if (saved) {
        const { projectInput: pi, startDate: sd, endDate: ed, report: r } = JSON.parse(saved)
        if (pi) setProjectInput(pi)
        if (sd) setStartDate(sd)
        if (ed) setEndDate(ed)
        if (r) { setReport(r); setFromCache(true) }
      }
    } catch (e) { /* ignore */ }
  }, [])

  const handleGenerate = async () => {
    if (!projectInput.trim()) { setError('请输入或选择项目'); return }
    if (!startDate || !endDate) { setError('请选择日期范围'); return }
    const startMon = toMon(startDate)
    const endMon = toMon(endDate)
    if (startDate > endDate) { setError('起始日期不能晚于结束日期'); return }
    setError(null)
    setLoading(true)
    setReport(null)
    setFromCache(false)
    try {
      const data = await generateReport({ project: projectInput.trim(), startDate, endDate, type })
      setReport(data)
      try {
        localStorage.setItem(CACHE_KEY(type), JSON.stringify({
          projectInput: projectInput.trim(), startDate, endDate, report: data
        }))
      } catch (e) { /* ignore storage errors */ }
    } catch (e) {
      setError(e.response?.data?.error || e.message)
    } finally {
      setLoading(false)
    }
  }

  const handleExportMd = () => {
    if (!report) return
    const md = buildMarkdown(report)
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `报告_${report.projectName || projectInput}_${toMon(startDate)}_${toMon(endDate)}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportWord = async () => {
    if (!report) return
    const doc = buildWordDoc(report)
    const blob = await Packer.toBlob(doc)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `报告_${report.projectName || projectInput}_${toMon(startDate)}_${toMon(endDate)}.docx`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <style>{`
        .report-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 4px; }
        .report-table th, .report-table td {
          border: 1px solid #e8e8e8; padding: 5px 8px; text-align: right;
        }
        .report-table th { background: #fafafa; font-weight: 600; text-align: center; }
        .report-table td:first-child { text-align: left; }
        .report-table tr:hover td { background: #f5f9ff; }
        .growth-up { color: #ef553b; }
        .growth-dn { color: #00b87a; }
        .growth-na { color: #aaa; }

        @media print {
          @page { size: A4; margin: 12mm 12mm 12mm 12mm; }

          body { background: white !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

          #root, .app-layout { display: block !important; height: auto !important; overflow: visible !important; }
          .sidebar { display: none !important; }
          .main-content { margin: 0 !important; padding: 0 !important; overflow: visible !important; width: 100% !important; flex: none !important; }
          .tab-header { display: none !important; }
          .tab-body { padding: 0 !important; }

          .report-filter { display: none !important; }
          .report-actions { display: none !important; }

          .section {
            box-shadow: none !important;
            border: 1px solid #ddd !important;
            border-radius: 4px !important;
            break-inside: avoid;
            margin-bottom: 10px !important;
            padding: 10px 12px !important;
          }
          .section-title { font-size: 13px !important; margin-bottom: 8px !important; }

          .metric-grid { display: flex !important; flex-wrap: nowrap !important; gap: 8px !important; margin-bottom: 12px !important; break-inside: avoid; }

          .table-wrapper, .table-scroll { overflow: visible !important; max-height: none !important; }

          .report-table { font-size: 10px; }
          .report-table th, .report-table td { padding: 3px 5px; }
          .report-table tr { break-inside: avoid; }

          .data-table { font-size: 10px; }
          .data-table th, .data-table td { padding: 4px 6px; }
          .data-table tr { break-inside: avoid; }

          h3 { break-after: avoid; }
        }
      `}</style>

      {/* 筛选区 */}
      <div className="section report-filter" style={{ marginBottom: 16 }}>
        <h3 className="section-title" style={{ marginBottom: 14 }}>生成项目工单分析报告</h3>

        <datalist id="project-list">
          {projects.map(p => <option key={p} value={p} />)}
        </datalist>

        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 300px', minWidth: 200 }}>
            <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>项目名称</div>
            <input
              type="text"
              list="project-list"
              className="lookup-input"
              style={{ width: '100%', boxSizing: 'border-box' }}
              placeholder={loadingProjects ? '加载中…' : '输入关键字搜索项目...'}
              value={projectInput}
              onChange={e => setProjectInput(e.target.value)}
            />
          </div>

          <div>
            <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>日期范围</div>
            <DateRangePicker
              start={startDate}
              end={endDate}
              onChange={(s, e) => { setStartDate(s); setEndDate(e) }}
            />
          </div>

          <button
            className="btn-primary"
            onClick={handleGenerate}
            disabled={loading || !projectInput.trim() || !startDate || !endDate}
            style={{ alignSelf: 'flex-end' }}
          >
            {loading ? 'LLM 分析中…' : '生成报告'}
          </button>
        </div>
        {error && <div style={{ color: '#ef553b', fontSize: 12, marginTop: 6 }}>{error}</div>}
      </div>

      {/* 报告内容 */}
      {report && (
        <div className="report-content">
          {/* 报告头 */}
          <div className="section" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                {report.projectName || projectInput}
              </h3>
              <span style={{ fontSize: 12, color: '#666' }}>
                {report.startDate || report.startMon} ~ {report.endDate || report.endMon}
              </span>
              <span style={{ fontSize: 11, color: '#aaa' }}>
                生成于 {fmtGeneratedAt(report.generatedAt)}
              </span>
              {fromCache && (
                <span style={{ fontSize: 11, color: '#aaa', background: '#f5f5f5', borderRadius: 4, padding: '1px 6px' }}>
                  已缓存
                </span>
              )}
              <div className="report-actions" style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                <button className="btn-outline btn-sm" onClick={handleExportMd}>导出 MD</button>
                <button className="btn-outline btn-sm" onClick={handleExportWord}>导出 Word</button>
              </div>
            </div>
          </div>

          {/* 汇总统计 */}
          {(report.totalTickets != null) && (
            <div className="metric-grid" style={{ marginBottom: 16 }}>
              <StatCard label="工单总数" value={report.totalTickets} color="#00ADEF" />
              <StatCard label="分类成功" value={report.totalSuccess ?? '-'} color="#00CC96" />
              <div onClick={() => report.needsReviewTickets?.length && setShowNeedsReview(v => !v)}
                style={{ cursor: report.needsReviewTickets?.length ? 'pointer' : 'default' }}>
                <StatCard label={`需关注 ${report.needsReviewTickets?.length ? (showNeedsReview ? '▲' : '▼') : ''}`}
                  value={report.totalNeedsReview ?? '-'} color="#EF553B" />
              </div>
            </div>
          )}

          {/* 需关注工单明细 */}
          {showNeedsReview && report.needsReviewTickets?.length > 0 && (
            <div className="section" style={{ marginBottom: 16 }}>
              <h3 className="section-title" style={{ marginBottom: 10, color: '#EF553B' }}>
                需关注工单（分类置信度低，共 {report.needsReviewTickets.length} 条）
              </h3>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>工单编号</th>
                      <th>月份</th>
                      <th>主类别</th>
                      <th>子类别</th>
                      <th>分类方式</th>
                      <th>置信度</th>
                      <th>创建时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.needsReviewTickets.map(t => (
                      <tr key={t.no}>
                        <td>
                          {t.ticket_id
                            ? <a href={ticketUrl(t.ticket_id)} target="_blank" rel="noreferrer">{t.no}</a>
                            : t.no}
                        </td>
                        <td>{t.mon}</td>
                        <td><span className="badge" data-main={t.main}>{t.main}</span></td>
                        <td>{t.sub}</td>
                        <td>{t.method}</td>
                        <td><span style={{ color: '#EF553B', fontWeight: 600 }}>{t.confidence}</span></td>
                        <td>{t.created_date?.slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 执行摘要（LLM 叙述） */}
          <div className="section" style={{ marginBottom: 16 }}>
            <h3 className="section-title" style={{ marginBottom: 10 }}>执行摘要</h3>
            <NarrativeBlock text={report.narrative} />
          </div>

          {/* partial 范围提示 */}
          {report.isFullMonths === false && (
            <div className="section" style={{
              marginBottom: 16, background: '#fff8e6', borderLeft: '3px solid #f5a623',
              padding: '10px 14px', fontSize: 13, color: '#7a5800'
            }}>
              所选日期非整月范围，已隐藏月度/季度对比表（环比/同比无可比性）。如需完整月度分析，请将起止日期设为月初/月末。
            </div>
          )}

          {/* 月度工单量汇总（仅整月范围显示） */}
          {report.isFullMonths !== false && (
            <div className="section" style={{ marginBottom: 16 }}>
              <h3 className="section-title" style={{ marginBottom: 10 }}>
                月度工单量汇总（共 {report.totalTickets} 条）
              </h3>
              <MonthlyTotalsTable
                months={report.months}
                totals={report.monthlyTotals}
                moM={report.monthlyMoM}
                yoY={report.monthlyYoY}
              />
            </div>
          )}

          {/* 季度汇总（仅整月范围） */}
          {report.isFullMonths !== false && Object.keys(report.quarterlyTotals || {}).length > 0 && (
            <div className="section" style={{ marginBottom: 16 }}>
              <h3 className="section-title" style={{ marginBottom: 10 }}>季度汇总</h3>
              <QuarterlyTable
                totals={report.quarterlyTotals}
                moM={report.quarterlyMoM}
              />
            </div>
          )}

          {/* 主类别分布：整月→月度分布表；partial→简化合计/占比表 */}
          {report.isFullMonths !== false ? (
            <div className="section" style={{ marginBottom: 16 }}>
              <h3 className="section-title" style={{ marginBottom: 10 }}>主类别月度分布</h3>
              <CategoryMonthlyTable
                months={report.months}
                categories={report.categoryBreakdown}
              />
            </div>
          ) : (
            report.categoryBreakdown?.length > 0 && (
              <div className="section" style={{ marginBottom: 16 }}>
                <h3 className="section-title" style={{ marginBottom: 10 }}>主类别合计与占比</h3>
                <CategorySimpleTable categories={report.categoryBreakdown} />
              </div>
            )
          )}

          {/* 各类别月环比变化（仅整月） */}
          {report.isFullMonths !== false && report.months?.length > 1 && (
            <div className="section" style={{ marginBottom: 16 }}>
              <h3 className="section-title" style={{ marginBottom: 10 }}>各类别月环比变化</h3>
              <CategoryMoMTable
                months={report.months}
                categories={report.categoryBreakdown}
              />
            </div>
          )}

          {/* 周维度分布 */}
          {report.weeks?.length > 0 && (
            <div className="section" style={{ marginBottom: 16 }}>
              <h3 className="section-title" style={{ marginBottom: 10 }}>
                主类别周度分布（近 {report.weeks.length} 周）
              </h3>
              <CategoryWeeklyTable
                weeks={report.weeks}
                categories={report.categoryWeeklyBreakdown}
                weeklyTotals={report.weeklyTotals}
                weeklyWoW={report.weeklyWoW}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── 子组件 ────────────────────────────────────────────────────────────────

function NarrativeBlock({ text }) {
  if (!text) return <div style={{ color: '#aaa', fontSize: 13 }}>暂无</div>
  const sections = text.split(/(?=【)/)
  return (
    <div>
      {sections.map((sec, i) => {
        const m = sec.match(/^【(.+?)】(.*)$/s)
        if (m) {
          return (
            <div key={i} style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 600, fontSize: 13, color: '#333', marginBottom: 4 }}>
                {m[1]}
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.8, color: '#444', whiteSpace: 'pre-wrap' }}>
                {m[2].trim()}
              </div>
            </div>
          )
        }
        return <div key={i} style={{ fontSize: 13, lineHeight: 1.8, color: '#444', whiteSpace: 'pre-wrap' }}>{sec.trim()}</div>
      })}
    </div>
  )
}

function GrowthCell({ value }) {
  if (!value || value === '—') return <td style={{ color: '#ccc', textAlign: 'center' }}>—</td>
  if (value === 'N/A') return <td className="growth-na" style={{ textAlign: 'right' }}>N/A</td>
  const up = value.startsWith('▲')
  return <td className={up ? 'growth-up' : 'growth-dn'} style={{ textAlign: 'right' }}>{value}</td>
}

function MonthlyTotalsTable({ months, totals, moM, yoY }) {
  const total = months.reduce((s, m) => s + (totals[m] || 0), 0)
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto' }}>
      <table className="report-table">
        <thead>
          <tr>
            <th>月份</th>
            <th>工单数</th>
            <th>月环比</th>
            <th>同比</th>
          </tr>
        </thead>
        <tbody>
          {months.map(m => (
            <tr key={m}>
              <td>{m}</td>
              <td>{totals[m] || 0}</td>
              <GrowthCell value={moM[m] || '—'} />
              <GrowthCell value={yoY[m] || 'N/A'} />
            </tr>
          ))}
          <tr style={{ fontWeight: 600, background: '#f7f7f7' }}>
            <td>合计</td>
            <td>{total}</td>
            <td></td>
            <td></td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function QuarterlyTable({ totals, moM }) {
  const quarters = Object.keys(totals)
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto' }}>
      <table className="report-table">
        <thead>
          <tr>
            <th>季度</th>
            <th>工单数</th>
            <th>季环比 / 同比</th>
          </tr>
        </thead>
        <tbody>
          {quarters.map(q => (
            <tr key={q}>
              <td>{q}</td>
              <td>{totals[q]}</td>
              <GrowthCell value={moM[q] || '—'} />
            </tr>
          ))}
          {Object.keys(moM).filter(k => k.includes('同比')).map(k => (
            <tr key={k} style={{ color: '#888' }}>
              <td>{k}</td>
              <td></td>
              <GrowthCell value={moM[k]} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CategoryMonthlyTable({ months, categories }) {
  if (!categories?.length) return <div style={{ color: '#aaa', fontSize: 13 }}>无分类数据</div>
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto', maxHeight: 420 }}>
      <table className="report-table">
        <thead>
          <tr>
            <th>主类别</th>
            {months.map(m => <th key={m}>{m.slice(5)}</th>)}
            <th>合计</th>
            <th>占比</th>
          </tr>
        </thead>
        <tbody>
          {categories.map(c => (
            <tr key={c.category}>
              <td>{c.category}</td>
              {months.map(m => <td key={m}>{c.monthly[m] || 0}</td>)}
              <td style={{ fontWeight: 600 }}>{c.total}</td>
              <td style={{ color: '#888' }}>{c.pct}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CategorySimpleTable({ categories }) {
  if (!categories?.length) return <div style={{ color: '#aaa', fontSize: 13 }}>无分类数据</div>
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto', maxHeight: 420 }}>
      <table className="report-table">
        <thead>
          <tr>
            <th>主类别</th>
            <th>合计</th>
            <th>占比</th>
          </tr>
        </thead>
        <tbody>
          {categories.map(c => (
            <tr key={c.category}>
              <td>{c.category}</td>
              <td style={{ fontWeight: 600 }}>{c.total}</td>
              <td style={{ color: '#888' }}>{c.pct}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CategoryMoMTable({ months, categories }) {
  if (!categories?.length) return null
  const pairs = []
  for (let i = 1; i < months.length; i++) pairs.push([months[i - 1], months[i]])
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto', maxHeight: 420 }}>
      <table className="report-table">
        <thead>
          <tr>
            <th>主类别</th>
            {pairs.map(([a, b]) => <th key={b}>{a.slice(5)}→{b.slice(5)}</th>)}
          </tr>
        </thead>
        <tbody>
          {categories.map(c => (
            <tr key={c.category}>
              <td>{c.category}</td>
              {pairs.map(([, b]) => (
                <GrowthCell key={b} value={c.momTrend[b] || '—'} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function weekLabel(w) {
  try {
    const d = new Date(w + 'T00:00:00')
    const sun = new Date(d)
    sun.setDate(d.getDate() + 6)
    const fmt = dt => `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')}`
    return `${fmt(d)}~${fmt(sun)}`
  } catch { return w }
}

function CategoryWeeklyTable({ weeks = [], categories = [], weeklyTotals = {}, weeklyWoW = {} }) {
  if (!weeks.length) return null
  const lastWeek = weeks[weeks.length - 1]
  const prevWeek = weeks[weeks.length - 2]
  const wowHeader = prevWeek && lastWeek ? `${weekLabel(prevWeek)}→${weekLabel(lastWeek)}` : null
  const grandTotal = weeks.reduce((s, w) => s + (weeklyTotals[w] || 0), 0)
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto', maxHeight: 420 }}>
      <table className="report-table">
        <thead>
          <tr>
            <th>主类别</th>
            {weeks.map(w => <th key={w} style={{ whiteSpace: 'nowrap' }}>{weekLabel(w)}</th>)}
            <th>合计</th>
            {wowHeader && <th style={{ whiteSpace: 'nowrap' }}>{wowHeader}</th>}
          </tr>
        </thead>
        <tbody>
          {categories.map(c => (
            <tr key={c.category}>
              <td>{c.category}</td>
              {weeks.map(w => <td key={w}>{(c.weekly || {})[w] || 0}</td>)}
              <td style={{ fontWeight: 600 }}>{c.total}</td>
              {wowHeader && <GrowthCell value={lastWeek ? (c.wowTrend || {})[lastWeek] || '—' : '—'} />}
            </tr>
          ))}
          <tr style={{ fontWeight: 600, background: '#f5f5f5', borderTop: '2px solid #e0e0e0' }}>
            <td>合计</td>
            {weeks.map(w => <td key={w}>{weeklyTotals[w] || 0}</td>)}
            <td>{grandTotal}</td>
            {wowHeader && <GrowthCell value={lastWeek ? weeklyWoW[lastWeek] || '—' : '—'} />}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ── Markdown 导出 ─────────────────────────────────────────────────────────

function buildMarkdown(report) {
  const { projectName, startMon, endMon, totalTickets, months,
          monthlyTotals, monthlyMoM, monthlyYoY,
          quarterlyTotals, quarterlyMoM,
          categoryBreakdown, narrative, generatedAt, isFullMonths } = report
  const displayStart = report.startDate || startMon
  const displayEnd   = report.endDate   || endMon
  const fullMonths = isFullMonths !== false

  const lines = []
  lines.push(`# 工单分析报告：${projectName}`)
  lines.push(``)
  lines.push(`**时间范围**：${displayStart} ~ ${displayEnd}　**生成时间**：${fmtGeneratedAt(generatedAt)}`)
  lines.push(``)
  lines.push(`## 执行摘要`)
  lines.push(``)
  lines.push(narrative || '暂无')
  lines.push(``)

  if (!fullMonths) {
    lines.push(`> 所选日期非整月范围，已隐藏月度/季度对比表（环比/同比无可比性）。`)
    lines.push(``)
  }

  if (fullMonths) {
    lines.push(`## 月度工单量汇总（共 ${totalTickets} 条）`)
    lines.push(``)
    lines.push(`| 月份 | 工单数 | 月环比 | 同比 |`)
    lines.push(`|------|--------|--------|------|`)
    months.forEach(m => {
      lines.push(`| ${m} | ${monthlyTotals[m] || 0} | ${monthlyMoM[m] || '—'} | ${monthlyYoY[m] || 'N/A'} |`)
    })
    const tot = months.reduce((s, m) => s + (monthlyTotals[m] || 0), 0)
    lines.push(`| **合计** | **${tot}** | | |`)
    lines.push(``)
  }

  if (fullMonths && quarterlyTotals && Object.keys(quarterlyTotals).length) {
    lines.push(`## 季度汇总`)
    lines.push(``)
    lines.push(`| 季度 | 工单数 | 季环比/同比 |`)
    lines.push(`|------|--------|------------|`)
    Object.keys(quarterlyTotals).forEach(q => {
      lines.push(`| ${q} | ${quarterlyTotals[q]} | ${quarterlyMoM[q] || '—'} |`)
    })
    lines.push(``)
  }

  if (categoryBreakdown?.length) {
    if (fullMonths) {
      lines.push(`## 主类别月度分布`)
      lines.push(``)
      const header = ['主类别', ...months.map(m => m.slice(5)), '合计', '占比']
      lines.push(`| ${header.join(' | ')} |`)
      lines.push(`| ${header.map(() => '---').join(' | ')} |`)
      categoryBreakdown.forEach(c => {
        const row = [c.category, ...months.map(m => (c.monthly || {})[m] || 0), c.total, c.pct]
        lines.push(`| ${row.join(' | ')} |`)
      })
      lines.push(``)

      if (months.length > 1) {
        lines.push(`## 各类别月环比变化`)
        lines.push(``)
        const pairs = []
        for (let i = 1; i < months.length; i++) pairs.push([months[i - 1], months[i]])
        const header2 = ['主类别', ...pairs.map(([a, b]) => `${a.slice(5)}→${b.slice(5)}`)]
        lines.push(`| ${header2.join(' | ')} |`)
        lines.push(`| ${header2.map(() => '---').join(' | ')} |`)
        categoryBreakdown.forEach(c => {
          const row = [c.category, ...pairs.map(([, b]) => (c.momTrend || {})[b] || '—')]
          lines.push(`| ${row.join(' | ')} |`)
        })
        lines.push(``)
      }
    } else {
      lines.push(`## 主类别合计与占比`)
      lines.push(``)
      lines.push(`| 主类别 | 合计 | 占比 |`)
      lines.push(`|--------|------|------|`)
      categoryBreakdown.forEach(c => {
        lines.push(`| ${c.category} | ${c.total} | ${c.pct} |`)
      })
      lines.push(``)
    }
  }

  if (report.weeks?.length > 0) {
    lines.push(`## 周度工单分布（近 ${report.weeks.length} 周）`)
    lines.push(``)
    lines.push(`| 周（起始周一）| 工单数 | 周环比 |`)
    lines.push(`|------------|--------|--------|`)
    report.weeks.forEach(w => {
      lines.push(`| ${w} | ${report.weeklyTotals[w] || 0} | ${report.weeklyWoW[w] || '—'} |`)
    })
    lines.push(``)
  }

  return lines.join('\n')
}

// ── Word 导出 ─────────────────────────────────────────────────────────────

const BORDER = { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC' }
const CELL_BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER }
const COLOR_UP   = 'C0392B'
const COLOR_DN   = '27AE60'
const COLOR_NA   = 'AAAAAA'
const COLOR_HEAD = '1A5276'

function growthColor(text) {
  const s = String(text ?? '')
  if (s.startsWith('▲')) return COLOR_UP
  if (s.startsWith('▼')) return COLOR_DN
  if (s === 'N/A') return COLOR_NA
  return undefined
}

function wCell(text, opts = {}) {
  const str = String(text ?? '')
  const color = opts.color || (opts.header ? undefined : growthColor(str))
  return new TableCell({
    borders: CELL_BORDERS,
    shading: opts.header ? { fill: 'DCE8F5' } : opts.total ? { fill: 'EBEBEB' } : undefined,
    children: [new Paragraph({
      alignment: opts.center ? AlignmentType.CENTER : (opts.right ? AlignmentType.RIGHT : AlignmentType.LEFT),
      keepNext: !opts.lastRow,
      children: [new TextRun({ text: str, bold: opts.bold || opts.header || opts.total, size: 20, color })],
    })],
  })
}

function wTable(headers, rows, { totalLastRow = false } = {}) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ cantSplit: true, children: headers.map(h => wCell(h, { header: true, center: true, bold: true })) }),
      ...rows.map((cells, rowIdx) => {
        const isTotal = totalLastRow && rowIdx === rows.length - 1
        const isLast = rowIdx === rows.length - 1
        return new TableRow({ cantSplit: true, children: cells.map((c, i) => wCell(c, { right: i > 0, total: isTotal, lastRow: isLast })) })
      }),
    ],
  })
}

function wHeading(text, level = HeadingLevel.HEADING_2) {
  return new Paragraph({ heading: level, keepNext: true, children: [new TextRun({ text, bold: true, color: COLOR_HEAD })] })
}

function wPara(text, opts = {}) {
  return new Paragraph({
    spacing: { after: 80 },
    children: [new TextRun({ text: String(text ?? ''), size: opts.size || 22, color: opts.color, bold: opts.bold })],
  })
}

// 解析叙述文本：处理 **markdown粗体**，并将数字/百分比/增长符号加粗上色
function parseNarrativeRuns(line, size = 22) {
  const runs = []
  // 先按 **bold** 分割
  const mdParts = line.split(/(\*\*[^*]+\*\*)/g)
  mdParts.forEach(part => {
    const isMdBold = part.startsWith('**') && part.endsWith('**')
    const text = isMdBold ? part.slice(2, -2) : part
    // 再按数字/百分比/增长符号分割
    const subParts = text.split(/(▲[+\-]?\d+\.?\d*%|▼\d+\.?\d*%|\d+\.?\d*%|\d{2,}条)/g)
    subParts.forEach(sub => {
      if (!sub) return
      if (/^▲/.test(sub)) runs.push(new TextRun({ text: sub, bold: true, size, color: COLOR_UP }))
      else if (/^▼/.test(sub)) runs.push(new TextRun({ text: sub, bold: true, size, color: COLOR_DN }))
      else if (/^\d+\.?\d*%$/.test(sub) || /^\d{2,}条$/.test(sub))
        runs.push(new TextRun({ text: sub, bold: true, size, color: COLOR_HEAD }))
      else runs.push(new TextRun({ text: sub, bold: isMdBold, size }))
    })
  })
  return runs
}

function buildWordDoc(report) {
  const { projectName, startMon, endMon, totalTickets, months,
          monthlyTotals, monthlyMoM, monthlyYoY,
          quarterlyTotals, quarterlyMoM,
          categoryBreakdown, narrative, generatedAt, weeks,
          weeklyTotals, weeklyWoW, categoryWeeklyBreakdown, isFullMonths } = report
  const displayStart = report.startDate || startMon
  const displayEnd   = report.endDate   || endMon
  const fullMonths = isFullMonths !== false

  const children = []

  // 标题
  children.push(new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text: `工单分析报告：${projectName}`, bold: true, color: COLOR_HEAD })],
  }))
  children.push(wPara(`时间范围：${displayStart} ~ ${displayEnd}　生成时间：${fmtGeneratedAt(generatedAt)}`, { color: '888888' }))
  children.push(new Paragraph({}))

  // 执行摘要（LLM 叙述，带格式解析）
  children.push(wHeading('执行摘要'))
  if (narrative) {
    narrative.split(/(?=【)/).forEach(sec => {
      const m = sec.match(/^【(.+?)】(.*)$/s)
      if (m) {
        children.push(new Paragraph({
          spacing: { before: 160, after: 80 },
          children: [new TextRun({ text: `【${m[1]}】`, bold: true, size: 24, color: COLOR_HEAD })],
        }))
        m[2].trim().split('\n').filter(l => l.trim()).forEach(line => {
          children.push(new Paragraph({ spacing: { after: 80 }, children: parseNarrativeRuns(line.trim()) }))
        })
      } else if (sec.trim()) {
        sec.trim().split('\n').filter(l => l.trim()).forEach(line => {
          children.push(new Paragraph({ spacing: { after: 80 }, children: parseNarrativeRuns(line.trim()) }))
        })
      }
    })
  }
  children.push(new Paragraph({}))

  if (!fullMonths) {
    children.push(wPara('所选日期非整月范围，已隐藏月度/季度对比表（环比/同比无可比性）。', { color: '8a6d3b' }))
    children.push(new Paragraph({}))
  }

  // 月度汇总表（仅整月）
  if (fullMonths) {
    children.push(wHeading(`月度工单量汇总（共 ${totalTickets} 条）`))
    const monRows = months.map(m => [m, monthlyTotals[m] || 0, monthlyMoM[m] || '—', monthlyYoY[m] || 'N/A'])
    const monTotal = months.reduce((s, m) => s + (monthlyTotals[m] || 0), 0)
    monRows.push(['合计', monTotal, '', ''])
    children.push(wTable(['月份', '工单数', '月环比', '同比'], monRows, { totalLastRow: true }))
    children.push(new Paragraph({}))
  }

  // 季度汇总（仅整月）
  if (fullMonths && quarterlyTotals && Object.keys(quarterlyTotals).length) {
    children.push(wHeading('季度汇总'))
    const qRows = Object.keys(quarterlyTotals).map(q => [q, quarterlyTotals[q], quarterlyMoM[q] || '—'])
    Object.keys(quarterlyMoM).filter(k => k.includes('同比')).forEach(k => qRows.push([k, '', quarterlyMoM[k]]))
    children.push(wTable(['季度', '工单数', '季环比/同比'], qRows))
    children.push(new Paragraph({}))
  }

  // 主类别分布
  if (categoryBreakdown?.length) {
    if (fullMonths) {
      children.push(wHeading('主类别月度分布'))
      const catHeaders = ['主类别', ...months.map(m => m.slice(5)), '合计', '占比']
      const catRows = categoryBreakdown.map(c => [c.category, ...months.map(m => (c.monthly || {})[m] || 0), c.total, c.pct])
      children.push(wTable(catHeaders, catRows))
      children.push(new Paragraph({}))

      if (months.length > 1) {
        children.push(wHeading('各类别月环比变化'))
        const pairs = []
        for (let i = 1; i < months.length; i++) pairs.push([months[i - 1], months[i]])
        const momHeaders = ['主类别', ...pairs.map(([a, b]) => `${a.slice(5)}→${b.slice(5)}`)]
        const momRows = categoryBreakdown.map(c => [c.category, ...pairs.map(([, b]) => (c.momTrend || {})[b] || '—')])
        children.push(wTable(momHeaders, momRows))
        children.push(new Paragraph({}))
      }
    } else {
      children.push(wHeading('主类别合计与占比'))
      const catRows = categoryBreakdown.map(c => [c.category, c.total, c.pct])
      children.push(wTable(['主类别', '合计', '占比'], catRows))
      children.push(new Paragraph({}))
    }
  }

  // 周度分布
  if (weeks?.length > 0) {
    children.push(wHeading(`主类别周度分布（近 ${weeks.length} 周）`))
    const lastWeek = weeks[weeks.length - 1]
    const prevWeek = weeks[weeks.length - 2]
    const wowCol = prevWeek && lastWeek ? `${weekLabel(prevWeek)}→${weekLabel(lastWeek)}` : null
    const wkHeaders = ['主类别', ...weeks.map(weekLabel), '合计', ...(wowCol ? [wowCol] : [])]
    const wkRows = (categoryWeeklyBreakdown || []).map(c => [
      c.category, ...weeks.map(w => (c.weekly || {})[w] || 0), c.total,
      ...(wowCol ? [(c.wowTrend || {})[lastWeek] || '—'] : []),
    ])
    wkRows.push(['合计', ...weeks.map(w => weeklyTotals[w] || 0),
      weeks.reduce((s, w) => s + (weeklyTotals[w] || 0), 0),
      ...(wowCol ? [weeklyWoW[lastWeek] || '—'] : []),
    ])
    children.push(wTable(wkHeaders, wkRows, { totalLastRow: true }))
  }

  return new Document({
    sections: [{
      properties: { page: { margin: { top: 720, bottom: 720, left: 900, right: 900 } } },
      children,
    }],
  })
}
