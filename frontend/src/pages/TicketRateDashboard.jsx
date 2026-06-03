import { useState, useEffect, useMemo } from 'react'
import { getTicketRateDashboard } from '../api'
import { AutoSizePlot } from '../components/Charts'

// ─── Design Tokens ──────────────────────────────────────────────────────────
const T = {
  blue1: '#0969DA', blue5: '#EFFAFF',
  text1: '#020617', text2: '#59636E', text3: '#7F8994', text4: '#A8B1B8',
  line3: '#E1E6EB', line4: '#EFF2F5',
  fill3: '#F0F6FC', fill4: '#F7F8FA',
  success1: '#00B44B', error1: '#F24141', warning1: '#FF7F08',
  shadow1: '0px 2px 6px rgba(0,0,0,0.08)',
}

// ─── Chart Color Palette §9.9.1 ─────────────────────────────────────────────
const CHART = ['#6590F2', '#2FC25B', '#EEBE45', '#E26262', '#8D73C5', '#F2A15D']
const REGION_COLOR  = { CN: '#6590F2', AP: '#2FC25B', EU: '#EEBE45', US: '#E26262' }
const PRODUCT_COLOR = { P: '#6590F2', R: '#2FC25B', O: '#EEBE45', X: '#E26262', S: '#8D73C5', M: '#F2A15D' }
const PRODUCT_LABEL = { P: 'P', R: 'RS', O: 'O', X: 'X', S: 'S', M: 'M' }
const REGIONS       = ['CN', 'AP', 'EU', 'US']
const PRODUCTS      = ['P', 'R', 'O', 'X', 'S', 'M']
const TYPE_TABS     = [
  { key: 'all', label: '所有项目' },
  { key: 'sa',  label: 'SA 项目'  },
  { key: 'nsa', label: '非 SA 项目' },
]

// ─── Formatters ─────────────────────────────────────────────────────────────
const fmtRate    = v => (v == null ? '—' : Number(v).toFixed(2))
const fmtNum     = v => (v == null ? '—' : Number(v).toLocaleString())
const monthLabel = m => m ? m.slice(0, 7) : ''

// ─── KPI Card Icon SVGs §4.2.4 ──────────────────────────────────────────────
function IconGrid({ color }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke={color}
      strokeWidth="1.67" strokeLinecap="butt" strokeLinejoin="round">
      <rect x="1.5" y="1.5" width="7.5" height="7.5" rx="0.5"/>
      <rect x="11" y="1.5" width="7.5" height="7.5" rx="0.5"/>
      <rect x="1.5" y="11" width="7.5" height="7.5" rx="0.5"/>
      <rect x="11" y="11" width="7.5" height="7.5" rx="0.5"/>
    </svg>
  )
}

function IconDoc({ color }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke={color}
      strokeWidth="1.67" strokeLinecap="butt" strokeLinejoin="round">
      <path d="M4.5 1.5h8l4.5 4.5V18.5H4.5V1.5z"/>
      <polyline points="12.5,1.5 12.5,6 17,6"/>
      <line x1="7" y1="10" x2="13" y2="10"/>
      <line x1="7" y1="13.5" x2="11" y2="13.5"/>
    </svg>
  )
}

function IconTrend({ color }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke={color}
      strokeWidth="1.67" strokeLinecap="butt" strokeLinejoin="round">
      <polyline points="1.5,15 5.5,9.5 9,12 14,6.5 18.5,8.5"/>
      <line x1="1.5" y1="18.5" x2="18.5" y2="18.5"/>
    </svg>
  )
}

function IconAlert({ color }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke={color}
      strokeWidth="1.67" strokeLinecap="butt" strokeLinejoin="round">
      <polygon points="10,2 1.5,17.5 18.5,17.5"/>
      <line x1="10" y1="8" x2="10" y2="12.5"/>
      <circle cx="10" cy="14.5" r="0.75" fill={color} stroke="none"/>
    </svg>
  )
}

// ─── KPI Card §4.7.5 ────────────────────────────────────────────────────────
function KpiCard({ label, value, unit, sub, iconColor, iconBg, Icon }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 6, border: `1px solid ${T.line3}`,
      boxShadow: T.shadow1, padding: 20,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 14, color: T.text2, lineHeight: '22px' }}>{label}</span>
        <div style={{
          width: 40, height: 40, padding: 10, background: iconBg,
          borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <Icon color={iconColor} />
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginBottom: 4 }}>
        <span style={{ fontSize: 22, fontWeight: 600, color: T.text1, lineHeight: '26px' }}>{value}</span>
        {unit && <span style={{ fontSize: 14, color: T.text2, lineHeight: '22px' }}>{unit}</span>}
      </div>
      {sub && <div style={{ fontSize: 12, color: T.text3, lineHeight: '18px' }}>{sub}</div>}
    </div>
  )
}

// ─── Section Label ───────────────────────────────────────────────────────────
function SectionLabel({ label }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 12, fontWeight: 500, color: T.text3, whiteSpace: 'nowrap', letterSpacing: '0.04em' }}>{label}</span>
      <div style={{ flex: 1, height: 1, background: T.line3 }} />
    </div>
  )
}

// ─── Chart Card §4.7.3 ──────────────────────────────────────────────────────
function ChartCard({ title, children }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 6, border: `1px solid ${T.line3}`,
      boxShadow: T.shadow1, overflow: 'hidden',
    }}>
      {title && (
        <div style={{
          height: 48, display: 'flex', alignItems: 'center',
          padding: '0 20px', borderBottom: `1px solid ${T.line3}`,
        }}>
          <span style={{ fontSize: 14, fontWeight: 500, color: T.text1, lineHeight: '22px' }}>{title}</span>
        </div>
      )}
      <div style={{ padding: '0 20px 20px' }}>{children}</div>
    </div>
  )
}

// ─── AutoPlot wrapper ────────────────────────────────────────────────────────
function AutoPlot({ data, layout, config }) {
  return (
    <AutoSizePlot
      data={data}
      layout={{ autosize: true, plot_bgcolor: 'white', paper_bgcolor: 'white', ...layout }}
      config={{ displayModeBar: false, ...config }}
    />
  )
}

// ─── Rate cell color §9.6 ───────────────────────────────────────────────────
function getRateColor(val) {
  const v = Number(val)
  if (v === 0) return T.text4
  if (v > 2)   return T.error1
  if (v > 1)   return T.warning1
  return T.success1
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function TicketRateDashboard() {
  const [rows, setRows]       = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)
  const [activeType, setActiveType] = useState('all')

  useEffect(() => {
    setLoading(true)
    setError(null)
    getTicketRateDashboard(13, activeType)
      .then(data => { setRows(data.rows || []); setLoading(false) })
      .catch(e  => { setError(e.message || '加载失败'); setLoading(false) })
  }, [activeType])

  const latestRow = useMemo(() => {
    const withData = rows.filter(r => Number(r.total_tickets) > 0)
    return withData.length ? withData[withData.length - 1] : rows[rows.length - 1]
  }, [rows])

  const latestYear = latestRow?.month?.slice(0, 4) ?? ''
  const yearRows = useMemo(() => rows.filter(r => r.month?.startsWith(latestYear)), [rows, latestYear])
  const months   = useMemo(() => yearRows.map(r => monthLabel(r.month)), [yearRows])

  const totalTickets = useMemo(
    () => rows.filter(r => r.month?.startsWith(latestYear)).reduce((s, r) => s + Number(r.total_tickets || 0), 0),
    [rows, latestYear]
  )

  const commonAxis = useMemo(() => ({
    xaxis: { showgrid: false, tickfont: { size: 11, color: T.text3 } },
    yaxis: { gridcolor: T.line4, rangemode: 'tozero', tickfont: { size: 11, color: T.text3 } },
    hovermode: 'x unified',
    legend: { orientation: 'h', y: -0.3, x: 0.5, xanchor: 'center', font: { size: 12, color: T.text2 } },
    margin: { t: 16, b: 64, l: 50, r: 20 },
  }), [])

  const rateTrendData = useMemo(() => [
    {
      type: 'scatter', mode: 'lines+markers', name: '整体工单率',
      x: months, y: yearRows.map(r => +Number(r.ticket_rate).toFixed(2)),
      line: { color: CHART[0], width: 2 }, marker: { size: 5, color: CHART[0] },
      hovertemplate: '整体：%{y}<extra></extra>',
    },
    {
      type: 'scatter', mode: 'lines+markers', name: '故障单率',
      x: months, y: yearRows.map(r => +Number(r.fault_rate).toFixed(2)),
      line: { color: CHART[3], width: 2 }, marker: { size: 5, color: CHART[3] },
      hovertemplate: '故障：%{y}<extra></extra>',
    },
    {
      type: 'scatter', mode: 'lines+markers', name: '服务请求率',
      x: months, y: yearRows.map(r => +Number(r.req_rate).toFixed(2)),
      line: { color: CHART[1], width: 2 }, marker: { size: 5, color: CHART[1] },
      hovertemplate: '请求：%{y}<extra></extra>',
    },
  ], [months, yearRows])

  const productRateBar = useMemo(() => {
    if (!latestRow) return []
    const labels = PRODUCTS.map(p => PRODUCT_LABEL[p])
    const vals   = PRODUCTS.map(p => +Number(latestRow[`${p.toLowerCase()}_ticket_rate`]).toFixed(2))
    return [{
      type: 'bar', x: labels, y: vals,
      marker: { color: PRODUCTS.map(p => PRODUCT_COLOR[p]) },
      text: vals.map(v => String(v)), textposition: 'outside',
      textfont: { size: 11, color: T.text2 },
      hovertemplate: '%{x}：%{y}<extra></extra>',
    }]
  }, [latestRow])

  const productPieData = useMemo(() => {
    if (!latestRow) return []
    const labels = PRODUCTS.map(p => PRODUCT_LABEL[p])
    const vals   = PRODUCTS.map(p => Number(latestRow[`${p.toLowerCase()}_projects`] || 0))
    return [{
      type: 'pie', labels, values: vals,
      marker: { colors: PRODUCTS.map(p => PRODUCT_COLOR[p]), line: { color: '#fff', width: 2 } },
      hole: 0.45, textinfo: 'percent', textposition: 'inside',
      textfont: { size: 11 },
      hovertemplate: '%{label}：%{value} 个项目 (%{percent})<extra></extra>',
    }]
  }, [latestRow])

  const regionRateBar = useMemo(() => {
    if (!latestRow) return []
    const vals = REGIONS.map(r => +Number(latestRow[`${r.toLowerCase()}_ticket_rate`]).toFixed(2))
    return [{
      type: 'bar', x: REGIONS, y: vals,
      marker: { color: REGIONS.map(r => REGION_COLOR[r]) },
      text: vals.map(v => String(v)), textposition: 'outside',
      textfont: { size: 11, color: T.text2 },
      hovertemplate: '%{x}：%{y}<extra></extra>',
    }]
  }, [latestRow])

  const regionTrendData = useMemo(() => REGIONS.map(r => ({
    type: 'scatter', mode: 'lines+markers', name: r,
    x: months, y: yearRows.map(row => +Number(row[`${r.toLowerCase()}_ticket_rate`]).toFixed(2)),
    line: { color: REGION_COLOR[r], width: 2 }, marker: { size: 5, color: REGION_COLOR[r] },
    hovertemplate: `${r}：%{y}<extra></extra>`,
  })), [months, yearRows])

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 360, gap: 12 }}>
        <style>{`
          @keyframes trd-spin { to { transform: rotate(360deg) } }
          .trd-spinner { width: 24px; height: 24px; border: 2.5px solid #EFF2F5; border-top-color: #0969DA; border-radius: 50%; animation: trd-spin 0.8s linear infinite; }
        `}</style>
        <div className="trd-spinner" />
        <span style={{ fontSize: 14, color: T.text3 }}>加载中…</span>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 360, gap: 16 }}>
        <svg width="96" height="96" viewBox="0 0 96 96" fill="none" stroke="#D5D9DE" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <rect x="8" y="8" width="80" height="80" rx="3"/>
          <rect x="20" y="26" width="56" height="14" rx="2"/>
          <rect x="20" y="48" width="56" height="10" rx="2"/>
          <circle cx="76" cy="33" r="4" fill="#D5D9DE" stroke="none"/>
          <rect x="20" y="66" width="34" height="8" rx="2"/>
        </svg>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 500, color: T.text1, lineHeight: '24px' }}>数据加载失败</span>
          <span style={{ fontSize: 14, color: T.text2, lineHeight: '22px' }}>{error}</span>
        </div>
        <button
          onClick={() => window.location.reload()}
          style={{ padding: '5px 12px', background: T.blue1, borderRadius: 6, color: '#fff', fontSize: 14, border: 'none', cursor: 'pointer' }}
        >重新加载</button>
      </div>
    )
  }

  return (
    <>
      <style>{`
        .trd-tr:hover td { background: #F0F6FC; }
      `}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {/* Sub Tabs §4.5.3 */}
        <div style={{ borderBottom: `1px solid ${T.line3}`, display: 'flex' }}>
          {TYPE_TABS.map(tab => (
            <button key={tab.key} onClick={() => setActiveType(tab.key)} style={{
              padding: '0 0 9px', marginRight: 32, border: 'none', cursor: 'pointer',
              background: 'none', fontSize: 14, lineHeight: '22px',
              fontWeight: activeType === tab.key ? 500 : 400,
              color: activeType === tab.key ? T.blue1 : T.text3,
              borderBottom: activeType === tab.key ? `2px solid ${T.blue1}` : '2px solid transparent',
              marginBottom: -1, transition: 'color 0.15s',
            }}>{tab.label}</button>
          ))}
        </div>

        {/* KPI Cards §4.7.5 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 16 }}>
          <KpiCard
            label="当前服务项目数"
            value={fmtNum(latestRow?.service_project_num)}
            unit="个"
            sub={`${latestYear} 年截至 ${monthLabel(latestRow?.month)} 月`}
            iconColor="#0969DA" iconBg="#EFFAFF" Icon={IconGrid}
          />
          <KpiCard
            label={`${latestYear} 年累计工单数`}
            value={fmtNum(totalTickets)}
            unit="条"
            sub={`截至 ${monthLabel(latestRow?.month)} 月`}
            iconColor="#00B44B" iconBg="#E8FFEC" Icon={IconDoc}
          />
          <KpiCard
            label="本月整体工单率"
            value={fmtRate(latestRow?.ticket_rate)}
            sub={`${monthLabel(latestRow?.month)} · 工单数 ${fmtNum(latestRow?.total_tickets)}`}
            iconColor="#FF7F08" iconBg="#FFF5E5" Icon={IconTrend}
          />
          <KpiCard
            label="本月系统故障单率"
            value={fmtRate(latestRow?.fault_rate)}
            sub={`故障 ${fmtNum(latestRow?.fault_tickets)} · 请求 ${fmtNum(latestRow?.req_tickets)}`}
            iconColor="#F24141" iconBg="#FFEEEB" Icon={IconAlert}
          />
        </div>

        {/* Monthly Trend */}
        <ChartCard title={`月度工单率趋势（${latestYear} 年）`}>
          <AutoPlot
            data={rateTrendData}
            layout={{
              height: 300,
              ...commonAxis,
              xaxis: { ...commonAxis.xaxis, type: 'category', categoryorder: 'array', categoryarray: months },
            }}
          />
        </ChartCard>

        {/* Product Line */}
        <SectionLabel label="产品线分析" />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <ChartCard title={`产品线工单率（${monthLabel(latestRow?.month)} 月）`}>
            <AutoPlot
              data={productRateBar}
              layout={{
                height: 280,
                margin: { t: 16, b: 24, l: 50, r: 20 },
                xaxis: { showgrid: false, tickfont: { size: 12, color: T.text3 } },
                yaxis: { gridcolor: T.line4, rangemode: 'tozero', tickfont: { size: 11, color: T.text3 } },
                showlegend: false,
              }}
            />
          </ChartCard>
          <ChartCard title={`产品线服务项目数（截至 ${monthLabel(latestRow?.month)} 月）`}>
            <AutoPlot
              data={productPieData}
              layout={{
                height: 280,
                margin: { t: 16, b: 16, l: 16, r: 140 },
                showlegend: true,
                legend: { orientation: 'v', x: 1.02, y: 0.5, xanchor: 'left', yanchor: 'middle', font: { size: 12, color: T.text2 } },
              }}
            />
          </ChartCard>
        </div>

        {/* Region */}
        <SectionLabel label="大区分析" />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <ChartCard title={`大区工单率（${monthLabel(latestRow?.month)} 月）`}>
            <AutoPlot
              data={regionRateBar}
              layout={{
                height: 280,
                margin: { t: 16, b: 40, l: 50, r: 20 },
                xaxis: { showgrid: false, tickfont: { size: 12, color: T.text3 } },
                yaxis: { gridcolor: T.line4, rangemode: 'tozero', tickfont: { size: 11, color: T.text3 } },
                showlegend: false,
              }}
            />
          </ChartCard>
          <ChartCard title="大区工单率月度趋势">
            <AutoPlot
              data={regionTrendData}
              layout={{
                height: 280,
                ...commonAxis,
                xaxis: { ...commonAxis.xaxis, type: 'category', categoryorder: 'array', categoryarray: months },
              }}
            />
          </ChartCard>
        </div>

        {/* Detail Table §4.4.1 */}
        <SectionLabel label="月度明细" />
        <div style={{ background: '#fff', borderRadius: 6, border: `1px solid ${T.line3}`, boxShadow: T.shadow1, overflow: 'hidden' }}>
          <div style={{ height: 48, display: 'flex', alignItems: 'center', padding: '0 20px', borderBottom: `1px solid ${T.line3}` }}>
            <span style={{ fontSize: 14, fontWeight: 500, color: T.text1 }}>月度明细数据</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: T.fill4 }}>
                  {['月份', '服务项目数', 'P', 'RS', 'O', 'X', 'S', 'M',
                    '新增交接', '退仓', '暂停支持',
                    '工单数', '故障单', '服务请求',
                    '工单率', '故障单率', '服务请求率'].map(h => (
                    <th key={h} style={thS}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...yearRows].reverse().map(r => (
                  <tr key={r.month} className="trd-tr">
                    <td style={tdS}>{monthLabel(r.month)}</td>
                    <td style={{ ...tdS, fontWeight: 600, color: T.text1 }}>{fmtNum(r.service_project_num)}</td>
                    {PRODUCTS.map(p => (
                      <td key={p} style={{ ...tdS, color: Number(r[`${p.toLowerCase()}_projects`]) > 0 ? PRODUCT_COLOR[p] : T.text4 }}>
                        {fmtNum(r[`${p.toLowerCase()}_projects`])}
                      </td>
                    ))}
                    <td style={{ ...tdS, color: Number(r.handover_project_num) > 0 ? T.success1 : T.text4 }}>{fmtNum(r.handover_project_num)}</td>
                    <td style={{ ...tdS, color: Number(r.withdraw_project_num) > 0 ? T.error1 : T.text4 }}>{fmtNum(r.withdraw_project_num)}</td>
                    <td style={{ ...tdS, color: Number(r.suspend_suport_project_num) > 0 ? T.warning1 : T.text4 }}>{fmtNum(r.suspend_suport_project_num)}</td>
                    <td style={tdS}>{fmtNum(r.total_tickets)}</td>
                    <td style={tdS}>{fmtNum(r.fault_tickets)}</td>
                    <td style={tdS}>{fmtNum(r.req_tickets)}</td>
                    <td style={{ ...tdS, fontWeight: 600, color: getRateColor(r.ticket_rate) }}>{fmtRate(r.ticket_rate)}</td>
                    <td style={{ ...tdS, fontWeight: 600, color: getRateColor(r.fault_rate) }}>{fmtRate(r.fault_rate)}</td>
                    <td style={{ ...tdS, fontWeight: 600, color: getRateColor(r.req_rate) }}>{fmtRate(r.req_rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </>
  )
}

const thS = {
  padding: '10px 12px', textAlign: 'center', fontWeight: 500,
  color: '#020617', fontSize: 13, whiteSpace: 'nowrap',
  borderBottom: '1px solid #E1E6EB',
}
const tdS = {
  padding: '10px 12px', textAlign: 'center',
  borderBottom: '1px solid #EFF2F5', color: '#59636E',
}
