import { useState, useEffect, useRef } from 'react'
import { startTestAnalysis, getTestStatus, getTestResults, cancelTestAnalysis,
         getSavedTestResults, getSavedTestReport, generateTestReport } from '../api'
import { StatCard, ProgressBar } from '../components/Common'
import { ticketUrl } from '../utils/colors'

export default function TestClassify() {
  const [phase, setPhase] = useState('idle') // idle | running | done
  const [progress, setProgress] = useState({ status: 'idle', current: 0, total: 0, message: '' })
  const [results, setResults] = useState(null)
  const [savedRunAt, setSavedRunAt] = useState(null)
  const [deltaOpen, setDeltaOpen] = useState({ terms: false, scenarios: false, sysrel: false, corrections: false })
  const [report, setReport] = useState(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState('')
  const pollRef = useRef(null)

  // 页面加载时尝试恢复持久化结果和报告
  useEffect(() => {
    getSavedTestResults().then(data => {
      if (data) {
        setResults(data)
        setPhase('done')
        setSavedRunAt(data.runAt || null)
      }
    }).catch(() => {})
    getSavedTestReport().then(data => {
      if (data) setReport(data)
    }).catch(() => {})
    return () => clearInterval(pollRef.current)
  }, [])

  // 轮询进度
  const startPolling = () => {
    if (pollRef.current) return
    pollRef.current = setInterval(async () => {
      try {
        const s = await getTestStatus()
        setProgress(s)
        if (s.status === 'done') {
          clearInterval(pollRef.current); pollRef.current = null
          setPhase('done')
          const r = await getTestResults()
          setResults(r)
        } else if (s.status === 'error' || s.status === 'cancelled') {
          clearInterval(pollRef.current); pollRef.current = null
          setPhase('idle')
        }
      } catch { clearInterval(pollRef.current); pollRef.current = null; setPhase('idle') }
    }, 2000)
  }

  const handleStart = async () => {
    try {
      await startTestAnalysis()
      setPhase('running')
      setResults(null)
      setSavedRunAt(null)
      setProgress({ status: 'running', current: 0, total: 0, message: '启动中...' })
      startPolling()
    } catch (e) {
      if (e.response?.status === 409) {
        setPhase('running')
        startPolling()
      }
    }
  }

  const handleCancel = async () => {
    await cancelTestAnalysis().catch(() => {})
    clearInterval(pollRef.current); pollRef.current = null
    setPhase('idle')
    setProgress({ status: 'idle', current: 0, total: 0, message: '' })
  }

  // ── 统计 ──────────────────────────────────────────────────────────────
  const stats = results ? (() => {
    const list = results.results || []
    const total = list.length
    const success = list.filter(r => r.main_category && r.main_category !== '解析失败' && r.main_category !== '未返回').length
    const needsReview = list.filter(r => r.needs_review).length

    // 影响系统分布（一条工单可算多个系统）
    const sysCount = {}
    for (const r of list) {
      const systems = Array.isArray(r.affected_systems) ? r.affected_systems : []
      for (const s of systems) {
        if (s) sysCount[s] = (sysCount[s] || 0) + 1
      }
    }
    const systemDist = Object.entries(sysCount)
      .sort((a, b) => b[1] - a[1])
      .map(([sys, cnt]) => ({ sys, cnt, pct: total > 0 ? (cnt / total * 100).toFixed(1) : '0' }))

    return { total, success, needsReview, systemDist }
  })() : null

  // ── 对比表格行 ────────────────────────────────────────────────────────
  const tableRows = results ? (results.results || []) : []

  const promptDelta = results?.promptDelta || {}

  return (
    <>
    <style>{`
      @media print {
        body * { visibility: hidden !important; }
        #test-report-section, #test-report-section * { visibility: visible !important; }
        #test-report-section { position: absolute; left: 0; top: 0; width: 100%; padding: 24px; box-sizing: border-box; }
        .report-print-hide { display: none !important; }
        .table-wrapper { max-height: none !important; overflow: visible !important; }
      }
    `}</style>
    <div style={{ padding: '0 4px' }}>
      {/* ── Idle / Running 控制区 ── */}
      <div className="section" style={{ marginBottom: 16 }}>
        <h3 className="section-title" style={{ marginBottom: 8 }}>Skill v2 语义分类测试</h3>
        <p style={{ color: '#666', fontSize: 13, marginBottom: 12 }}>
          对 <strong>合肥联合利华一期F2C-四向车（X系列，2026年2-3月）</strong>的工单进行 Skill v2 纯语义分类，
          使用 <strong>claude-sonnet-4-6</strong> 作为分类引擎，完成后可导出统计描述报告。
        </p>

        {phase === 'idle' && (
          <button className="btn-primary" onClick={handleStart}>开始测试分析</button>
        )}
        {phase === 'running' && (
          <div>
            <ProgressBar
              current={progress.current}
              total={progress.total || 1}
              message={progress.message}
              status={progress.status}
            />
            <button className="btn-outline btn-sm" style={{ marginTop: 8 }} onClick={handleCancel}>取消</button>
          </div>
        )}
        {phase === 'done' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn-outline btn-sm" onClick={() => {
              setPhase('idle'); setResults(null); setSavedRunAt(null); setReport(null); setReportError('')
            }}>
              重新测试
            </button>
            <button
              className="btn-primary btn-sm"
              disabled={reportLoading}
              onClick={async () => {
                setReportLoading(true); setReportError(''); setReport(null)
                try {
                  const r = await generateTestReport()
                  setReport(r)
                  setTimeout(() => document.getElementById('test-report-section')?.scrollIntoView({ behavior: 'smooth' }), 100)
                } catch (e) {
                  setReportError(e.response?.data?.error || e.message)
                } finally { setReportLoading(false) }
              }}
            >
              {reportLoading ? 'LLM 分析中…' : '生成统计报告'}
            </button>
            {reportError && <span style={{ fontSize: 12, color: '#ef553b' }}>{reportError}</span>}
            {savedRunAt && (
              <span style={{ fontSize: 12, color: '#999' }}>上次分析：{savedRunAt}</span>
            )}
          </div>
        )}
      </div>

      {/* ── 结果区 ── */}
      {phase === 'done' && results && (
        <>
          {/* 汇总统计 */}
          <div className="metric-grid" style={{ marginBottom: 16 }}>
            <StatCard label="总工单数" value={stats.total} color="#00ADEF" />
            <StatCard label="分类成功" value={stats.success} color="#00CC96" />
            <StatCard label="需人工审核" value={stats.needsReview} color="#EF553B" />
          </div>

          {/* 对比表格 */}
          <div className="section" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 10 }}>
              <h3 className="section-title" style={{ margin: 0 }}>分类对比</h3>
              <span style={{ fontSize: 12, color: '#999', marginLeft: 'auto' }}>
                共 {tableRows.length} 条
              </span>
            </div>
            <div className="table-wrapper" style={{ maxHeight: 500, overflowY: 'auto' }}>
              <table className="data-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>工单号</th>
                    <th style={{ width: 110 }}>原分类主类</th>
                    <th style={{ width: 110 }}>原分类子类</th>
                    <th style={{ width: 110 }}>AI主类</th>
                    <th style={{ width: 110 }}>AI子类</th>
                    <th style={{ width: 70 }}>工单完整性</th>
                    <th style={{ width: 80 }}>分类准确度</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((r, i) => {
                    return (
                      <tr key={r.ticket_no || i}>
                        <td style={{ fontFamily: 'monospace', fontSize: 11 }}>
                          {r.ticketId
                            ? <a href={ticketUrl(r.ticketId)} target="_blank" rel="noreferrer">{r.ticket_no}</a>
                            : r.ticket_no}
                        </td>
                        <td>{r.existingMain || '-'}</td>
                        <td style={{ color: '#888' }}>{r.existingSub || '-'}</td>
                        <td style={{ fontWeight: 500 }}>{r.main_category || '-'}</td>
                        <td style={{ color: '#888' }}>{r.sub_category || '-'}</td>
                        <td><CompletenessBadge score={r.completeness_score} /></td>
                        <td><AccuracyBadge score={r.accuracy_score} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 影响系统分布 */}
          {stats.systemDist?.length > 0 && (
            <div className="section" style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
                <h3 className="section-title" style={{ margin: 0 }}>影响系统分布</h3>
                <span style={{ fontSize: 11, color: '#aaa' }}>同一工单可涉及多个系统，合计可能超过总工单数</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {stats.systemDist.map(({ sys, cnt, pct }) => (
                  <div key={sys} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                    <span style={{ width: 64, fontWeight: 500, textAlign: 'right', color: '#333', flexShrink: 0 }}>{sys}</span>
                    <div style={{ flex: 1, background: '#eee', borderRadius: 3, height: 8, overflow: 'hidden' }}>
                      <div style={{
                        width: `${Math.min(pct, 100)}%`, height: '100%',
                        background: '#00ADEF', borderRadius: 3, transition: 'width 0.3s'
                      }} />
                    </div>
                    <span style={{ width: 28, color: '#555', textAlign: 'right', flexShrink: 0 }}>{cnt}</span>
                    <span style={{ width: 42, color: '#aaa', flexShrink: 0 }}>{pct}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PROMPT_DELTA */}
          <div className="section" style={{ marginBottom: 16 }}>
            <h3 className="section-title" style={{ marginBottom: 10 }}>PROMPT_DELTA（新知识发现）</h3>
            <DeltaSection
              title={`新口语术语映射（${(promptDelta.new_term_mappings || []).length} 条）`}
              open={deltaOpen.terms}
              onToggle={() => setDeltaOpen(s => ({ ...s, terms: !s.terms }))}
              items={promptDelta.new_term_mappings || []}
              renderItem={item => (
                <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                  <strong>{item.colloquial}</strong> → {item.standard}
                  {item.source_ticket && <span style={{ color: '#999', marginLeft: 6 }}>来源：{item.source_ticket}</span>}
                </div>
              )}
            />
            <DeltaSection
              title={`新场景（${(promptDelta.new_scenarios || []).length} 条）`}
              open={deltaOpen.scenarios}
              onToggle={() => setDeltaOpen(s => ({ ...s, scenarios: !s.scenarios }))}
              items={promptDelta.new_scenarios || []}
              renderItem={item => (
                <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                  <strong>[{item.product_line}] {item.scenario}</strong>：{item.description}
                  {item.source_ticket && <span style={{ color: '#999', marginLeft: 6 }}>来源：{item.source_ticket}</span>}
                </div>
              )}
            />
            <DeltaSection
              title={`新系统关系（${(promptDelta.new_system_relations || []).length} 条）`}
              open={deltaOpen.sysrel}
              onToggle={() => setDeltaOpen(s => ({ ...s, sysrel: !s.sysrel }))}
              items={promptDelta.new_system_relations || []}
              renderItem={item => (
                <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                  <strong>{item.system}</strong>：{item.relation}
                  {item.source_ticket && <span style={{ color: '#999', marginLeft: 6 }}>来源：{item.source_ticket}</span>}
                </div>
              )}
            />
            <DeltaSection
              title={`分类修正建议（${(promptDelta.classification_corrections || []).length} 条）`}
              open={deltaOpen.corrections}
              onToggle={() => setDeltaOpen(s => ({ ...s, corrections: !s.corrections }))}
              items={promptDelta.classification_corrections || []}
              renderItem={item => (
                <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                  <strong>{item.pattern}</strong> → {item.suggested_rule}
                  <span style={{ color: '#888', marginLeft: 6 }}>（{item.reason}）</span>
                </div>
              )}
            />

          </div>

          {/* 解析错误（调试用） */}
          {results.parseErrors?.length > 0 && (
            <details className="section" style={{ marginBottom: 16 }}>
              <summary style={{ cursor: 'pointer', fontSize: 13, color: '#EF553B' }}>
                解析错误（{results.parseErrors.length} 个批次，点击展开调试信息）
              </summary>
              <pre style={{ fontSize: 11, marginTop: 8, whiteSpace: 'pre-wrap', color: '#555' }}>
                {results.parseErrors.join('\n\n---\n\n')}
              </pre>
            </details>
          )}

          {/* ── 统计报告 ── */}
          {report && (
            <div id="test-report-section" className="section" style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{report.projectName}</h3>
                <span style={{ fontSize: 12, color: '#666' }}>{(report.months || []).join(' ~ ')}</span>
                <span style={{ fontSize: 11, color: '#aaa' }}>生成于 {report.generatedAt}</span>
                <div className="report-print-hide" style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  <button className="btn-outline btn-sm" onClick={() => exportReportMd(report)}>导出 MD</button>
                  <button className="btn-outline btn-sm" onClick={() => window.print()}>打印 PDF</button>
                </div>
              </div>
              {report.narrative && (
                <div style={{ marginBottom: 16 }}>
                  <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: '#333', borderBottom: '1px solid #f0f0f0', paddingBottom: 4 }}>执行摘要</h4>
                  <ReportNarrative text={report.narrative} />
                </div>
              )}
              <div style={{ marginBottom: 16 }}>
                <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: '#333', borderBottom: '1px solid #f0f0f0', paddingBottom: 4 }}>
                  主类别分布（共 {report.totalTickets} 条）
                </h4>
                <ReportCategoryTableWithMoM
                  months={report.months}
                  categories={report.categoryBreakdown}
                  monthlyTotals={report.monthlyTotals}
                  monthlyMoM={report.monthlyMoM}
                />
              </div>
              {report.categoryWeeklyBreakdown?.length > 0 && (
                <div>
                  <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: '#333', borderBottom: '1px solid #f0f0f0', paddingBottom: 4 }}>主类别周维度分布</h4>
                  <ReportCategoryWeeklyWithWoW
                    weeks={report.weeks}
                    categories={report.categoryWeeklyBreakdown}
                    weeklyTotals={report.weeklyTotals}
                    weeklyWoW={report.weeklyWoW}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
    </>
  )
}

// ── 辅助组件 ──────────────────────────────────────────────────────────────

function CompletenessBadge({ score }) {
  if (score == null) return <span style={{ color: '#ccc' }}>-</span>
  const color = score >= 4 ? '#00b87a' : score >= 3 ? '#f5a623' : '#ef553b'
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <span style={{
        display: 'inline-block', width: 42, height: 5, borderRadius: 3,
        background: '#eee', verticalAlign: 'middle', overflow: 'hidden',
      }}>
        <span style={{ display: 'block', width: `${score / 5 * 100}%`, height: '100%', background: color, borderRadius: 3 }} />
      </span>
      <span style={{ fontSize: 11, color, fontWeight: 600, minWidth: 20 }}>{score}</span>
    </span>
  )
}

function AccuracyBadge({ score }) {
  if (score == null) return <span style={{ color: '#ccc' }}>-</span>
  const pct = Math.round(score * 100)
  const color = score >= 0.8 ? '#00b87a' : score >= 0.55 ? '#f5a623' : '#ef553b'
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <span style={{
        display: 'inline-block', width: 42, height: 5, borderRadius: 3,
        background: '#eee', verticalAlign: 'middle', overflow: 'hidden',
      }}>
        <span style={{ display: 'block', width: `${pct}%`, height: '100%', background: color, borderRadius: 3 }} />
      </span>
      <span style={{ fontSize: 11, color, fontWeight: 600, minWidth: 30 }}>{pct}%</span>
    </span>
  )
}

function DeltaSection({ title, open, onToggle, items, renderItem }) {
  return (
    <div style={{ borderBottom: '1px solid #f0f0f0', paddingBottom: 8, marginBottom: 8 }}>
      <div
        onClick={onToggle}
        style={{ cursor: 'pointer', fontSize: 13, fontWeight: 500, padding: '6px 0', display: 'flex', alignItems: 'center', gap: 6 }}
      >
        <span style={{ fontSize: 11, color: '#aaa' }}>{open ? '▼' : '▶'}</span>
        {title}
      </div>
      {open && (
        items.length === 0
          ? <div style={{ color: '#aaa', fontSize: 12, paddingLeft: 16 }}>无新发现</div>
          : <div style={{ paddingLeft: 16 }}>
              {items.map((item, i) => (
                <div key={i} style={{ padding: '4px 0', borderBottom: '1px dashed #f0f0f0' }}>
                  {renderItem(item)}
                </div>
              ))}
            </div>
      )}
    </div>
  )
}

// ── 报告辅助组件 ──────────────────────────────────────────────────────────

function ReportNarrative({ text }) {
  if (!text) return null
  const sections = text.split(/(?=【)/)
  return (
    <div>
      {sections.map((sec, i) => {
        const m = sec.match(/^【(.+?)】(.*)$/s)
        if (m) return (
          <div key={i} style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#333', marginBottom: 3 }}>{m[1]}</div>
            <div style={{ fontSize: 13, lineHeight: 1.8, color: '#444', whiteSpace: 'pre-wrap' }}>{m[2].trim()}</div>
          </div>
        )
        return <div key={i} style={{ fontSize: 13, lineHeight: 1.8, color: '#444', whiteSpace: 'pre-wrap' }}>{sec.trim()}</div>
      })}
    </div>
  )
}

function GrowthCell({ value }) {
  if (!value || value === '—') return <td style={{ color: '#ccc', textAlign: 'center' }}>—</td>
  if (value === 'N/A') return <td style={{ color: '#aaa', textAlign: 'right' }}>N/A</td>
  const up = value.startsWith('▲')
  return <td style={{ color: up ? '#ef553b' : '#00b87a', textAlign: 'right' }}>{value}</td>
}

function ReportMonthlyTable({ months = [], totals = {}, moM = {} }) {
  const total = months.reduce((s, m) => s + (totals[m] || 0), 0)
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto' }}>
      <table className="data-table" style={{ fontSize: 12 }}>
        <thead>
          <tr>
            <th>月份</th><th>工单数</th><th>月环比</th>
          </tr>
        </thead>
        <tbody>
          {months.map(m => (
            <tr key={m}>
              <td>{m}</td>
              <td>{totals[m] || 0}</td>
              <GrowthCell value={moM[m] || '—'} />
            </tr>
          ))}
          <tr style={{ fontWeight: 600, background: '#f7f7f7' }}>
            <td>合计</td><td>{total}</td><td></td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function ReportCategoryTableWithMoM({ months = [], categories = [], monthlyTotals = {}, monthlyMoM = {} }) {
  if (!categories.length) return <div style={{ color: '#aaa', fontSize: 13 }}>无分类数据</div>
  const pairs = []
  for (let i = 1; i < months.length; i++) pairs.push([months[i - 1], months[i]])
  const grandTotal = months.reduce((s, m) => s + (monthlyTotals[m] || 0), 0)
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto', maxHeight: 420 }}>
      <table className="data-table" style={{ fontSize: 12 }}>
        <thead>
          <tr>
            <th>主类别</th>
            {months.map(m => <th key={m}>{m.slice(5)}</th>)}
            <th>合计</th><th>占比</th>
            {pairs.map(([a, b]) => <th key={b} style={{ whiteSpace: 'nowrap' }}>{a.slice(5)}→{b.slice(5)}</th>)}
          </tr>
        </thead>
        <tbody>
          {categories.map(c => (
            <tr key={c.category}>
              <td>{c.category}</td>
              {months.map(m => <td key={m}>{(c.monthly || {})[m] || 0}</td>)}
              <td style={{ fontWeight: 600 }}>{c.total}</td>
              <td style={{ color: '#888' }}>{c.pct}</td>
              {pairs.map(([, b]) => <GrowthCell key={b} value={(c.momTrend || {})[b] || '—'} />)}
            </tr>
          ))}
          <tr style={{ fontWeight: 600, background: '#f5f5f5', borderTop: '2px solid #e0e0e0' }}>
            <td>合计</td>
            {months.map(m => <td key={m}>{monthlyTotals[m] || 0}</td>)}
            <td>{grandTotal}</td>
            <td style={{ color: '#888' }}>100%</td>
            {pairs.map(([, b]) => <GrowthCell key={b} value={monthlyMoM[b] || '—'} />)}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// w = "YYYY-MM-DD"（自然周周一），返回 "MM/DD~MM/DD"
function weekLabel(w) {
  try {
    const d = new Date(w + 'T00:00:00')
    const sun = new Date(d)
    sun.setDate(d.getDate() + 6)
    const fmt = dt => `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')}`
    return `${fmt(d)}~${fmt(sun)}`
  } catch { return w }
}

function ReportWeeklyTable({ weeks = [], totals = {}, woW = {} }) {
  const total = weeks.reduce((s, w) => s + (totals[w] || 0), 0)
  const lastWeek = weeks[weeks.length - 1]
  const prevWeek = weeks[weeks.length - 2]
  const wowHeader = prevWeek && lastWeek ? `${weekLabel(prevWeek)}→${weekLabel(lastWeek)}` : null
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto' }}>
      <table className="data-table" style={{ fontSize: 12 }}>
        <thead>
          <tr>
            <th>周次</th><th>工单数</th>
            {wowHeader && <th style={{ whiteSpace: 'nowrap' }}>{wowHeader}</th>}
          </tr>
        </thead>
        <tbody>
          {weeks.map(w => (
            <tr key={w}>
              <td style={{ whiteSpace: 'nowrap' }}>{weekLabel(w)}</td>
              <td>{totals[w] || 0}</td>
              {wowHeader && (
                w === lastWeek
                  ? <GrowthCell value={woW[w] || '—'} />
                  : <td style={{ color: '#ccc', textAlign: 'center' }}>—</td>
              )}
            </tr>
          ))}
          <tr style={{ fontWeight: 600, background: '#f7f7f7' }}>
            <td>合计</td><td>{total}</td>
            {wowHeader && <td></td>}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function ReportCategoryWeeklyWithWoW({ weeks = [], categories = [], weeklyTotals = {}, weeklyWoW = {} }) {
  if (!categories.length) return <div style={{ color: '#aaa', fontSize: 13 }}>无数据</div>
  const lastWeek = weeks[weeks.length - 1]
  const prevWeek = weeks[weeks.length - 2]
  const wowHeader = prevWeek && lastWeek ? `${weekLabel(prevWeek)}→${weekLabel(lastWeek)}` : null
  const grandTotal = weeks.reduce((s, w) => s + (weeklyTotals[w] || 0), 0)
  return (
    <div className="table-wrapper" style={{ overflowX: 'auto', maxHeight: 420 }}>
      <table className="data-table" style={{ fontSize: 12 }}>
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

function exportReportMd(report) {
  const { projectName, months = [], totalTickets, monthlyTotals = {}, monthlyMoM = {},
          categoryBreakdown = [], weeks = [], weeklyTotals = {}, weeklyWoW = {},
          categoryWeeklyBreakdown = [], narrative, generatedAt } = report
  const lines = []
  lines.push(`# 工单统计报告：${projectName}`)
  lines.push(``)
  lines.push(`**时间范围**：${months.join(' ~ ')}　**生成时间**：${generatedAt}`)
  lines.push(``)
  lines.push(`## 执行摘要`)
  lines.push(``)
  lines.push(narrative || '暂无')
  lines.push(``)
  if (categoryBreakdown.length) {
    const pairs = []
    for (let i = 1; i < months.length; i++) pairs.push([months[i - 1], months[i]])
    const grandTotal = months.reduce((s, m) => s + (monthlyTotals[m] || 0), 0)
    lines.push(`## 主类别分布（共 ${totalTickets} 条）`)
    lines.push(``)
    const header = ['主类别', ...months.map(m => m.slice(5)), '合计', '占比',
                    ...pairs.map(([a, b]) => `${a.slice(5)}→${b.slice(5)}`)]
    lines.push(`| ${header.join(' | ')} |`)
    lines.push(`| ${header.map(() => '---').join(' | ')} |`)
    categoryBreakdown.forEach(c => {
      const row = [
        c.category,
        ...months.map(m => (c.monthly || {})[m] || 0),
        c.total, c.pct,
        ...pairs.map(([, b]) => (c.momTrend || {})[b] || '—')
      ]
      lines.push(`| ${row.join(' | ')} |`)
    })
    // 合计行
    const totRow = ['**合计**', ...months.map(m => `**${monthlyTotals[m] || 0}**`),
                    `**${grandTotal}**`, '**100%**',
                    ...pairs.map(([, b]) => monthlyMoM[b] || '—')]
    lines.push(`| ${totRow.join(' | ')} |`)
    lines.push(``)
  }
  if (weeks.length > 0 && categoryWeeklyBreakdown.length) {
    const lastWeek = weeks[weeks.length - 1]
    const prevWeek = weeks[weeks.length - 2]
    const wowHeader = prevWeek && lastWeek ? `${weekLabel(prevWeek)}→${weekLabel(lastWeek)}` : null
    const wtot = weeks.reduce((s, w) => s + (weeklyTotals[w] || 0), 0)
    lines.push(`## 主类别周维度分布`)
    lines.push(``)
    const header = ['主类别', ...weeks.map(w => weekLabel(w)), '合计',
                    ...(wowHeader ? [wowHeader] : [])]
    lines.push(`| ${header.join(' | ')} |`)
    lines.push(`| ${header.map(() => '---').join(' | ')} |`)
    categoryWeeklyBreakdown.forEach(c => {
      const row = [
        c.category,
        ...weeks.map(w => (c.weekly || {})[w] || 0),
        c.total,
        ...(wowHeader && lastWeek ? [(c.wowTrend || {})[lastWeek] || '—'] : [])
      ]
      lines.push(`| ${row.join(' | ')} |`)
    })
    // 合计行
    const totRow = ['**合计**', ...weeks.map(w => `**${weeklyTotals[w] || 0}**`),
                    `**${wtot}**`,
                    ...(wowHeader && lastWeek ? [weeklyWoW[lastWeek] || '—'] : [])]
    lines.push(`| ${totRow.join(' | ')} |`)
    lines.push(``)
  }
  const md = lines.join('\n')
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `报告_${projectName}_${months.join('_')}.md`
  a.click()
  URL.revokeObjectURL(url)
}
