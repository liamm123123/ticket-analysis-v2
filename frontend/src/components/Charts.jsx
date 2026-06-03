import { useEffect, useMemo, useState, useRef } from 'react'
import createPlotlyComponent from 'react-plotly.js/factory'
import Plotly from 'plotly.js-dist-min'
import { getColor, sortDisplayValues, sortMainsByOrder } from '../utils/colors'

function mainLabel(main) {
  return main === 'NEW' ? 'AI无法分类' : (main || '未分类')
}

const Plot = createPlotlyComponent(Plotly)

// Wraps Plot with a ResizeObserver so charts resize correctly when their
// container transitions from display:none to display:block (tab switching).
// useResizeHandler only fires on window resize and misses this case.
export function AutoSizePlot({ onInitialized: userOnInit, onUpdate: userOnUpdate, style, ...props }) {
  const wrapRef = useRef(null)
  const gdRef = useRef(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (gdRef.current) Plotly.Plots.resize(gdRef.current)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={wrapRef} style={{ width: '100%', minWidth: 0, overflow: 'hidden', ...style }}>
      <Plot
        {...props}
        style={{ width: '100%' }}
        useResizeHandler
        onInitialized={(fig, gd) => {
          gdRef.current = gd
          // Chart may have initialized while container was hidden or mid-layout.
          // Double-RAF ensures browser has painted the final container size before resize.
          requestAnimationFrame(() => requestAnimationFrame(() => Plotly.Plots.resize(gd)))
          userOnInit?.(fig, gd)
        }}
        onUpdate={(fig, gd) => { gdRef.current = gd; userOnUpdate?.(fig, gd) }}
      />
    </div>
  )
}

export function TrendChart({ monthlyTrend, title = '各类别月度分布', mainOrder }) {
  const [hidden, setHidden] = useState(new Set())
  const containerRef = useRef(null)
  const uid = useRef(`tc-${Math.random().toString(36).slice(2, 8)}`)
  const [graphDiv, setGraphDiv] = useState(null)
  const [tooltipData, setTooltipData] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })

  const { months, allMains, traces, monTotals } = useMemo(() => {
    if (!monthlyTrend?.length) return { months: [], allMains: [], traces: [], monTotals: {} }
    const months = [...new Set(monthlyTrend.map(d => d.mon))].sort()
    const sorted = sortMainsByOrder([...new Set(monthlyTrend.map(d => d.main))], mainOrder)
    const isAi = m => m === 'AI无法分类' || m === 'NEW' || m === '未分类'
    const allMains = [...sorted.filter(m => !isAi(m)), ...sorted.filter(isAi)]
    const traceOrder = [...sorted.filter(isAi), ...sorted.filter(m => !isAi(m)).reverse()]
    const monTotals = {}
    months.forEach(m => {
      monTotals[m] = monthlyTrend.filter(d => d.mon === m).reduce((s, d) => s + d.count, 0)
    })
    const traces = traceOrder.filter(m => !hidden.has(m)).map(main => {
      const byMon = {}
      monthlyTrend.filter(d => d.main === main).forEach(d => { byMon[d.mon] = d.count })
      return {
        type: 'bar',
        name: main,
        x: months,
        y: months.map(m => byMon[m] || 0),
        marker: { color: getColor(main) },
        hovertemplate: '<extra></extra>',
      }
    })
    return { months, allMains, traces, monTotals }
  }, [monthlyTrend, hidden, mainOrder])

  useEffect(() => {
    if (!graphDiv) return
    const handleHover = (eventData) => {
      const points = eventData?.points
      if (!points?.length) return
      const mon = points[0]?.x
      if (!mon) return
      const nativeEvent = eventData?.event
      if (containerRef.current && nativeEvent?.clientX != null) {
        const rect = containerRef.current.getBoundingClientRect()
        const tx = nativeEvent.clientX - rect.left + 16
        const ty = nativeEvent.clientY - rect.top - 10
        setTooltipPos({
          x: Math.min(Math.max(10, tx), rect.width - 250),
          y: Math.min(Math.max(10, ty), rect.height - 60),
        })
      }
      const total = monTotals[mon] || 0
      const items = (monthlyTrend || [])
        .filter(d => d.mon === mon && d.count > 0)
        .sort((a, b) => b.count - a.count)
        .map(d => ({ name: d.main, count: d.count, pct: ((d.count / (total || 1)) * 100).toFixed(1), hidden: hidden.has(d.main) }))
      setTooltipData({ mon, total, items })
    }
    const handleUnhover = () => setTooltipData(null)
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, monthlyTrend, hidden, monTotals])

  if (!allMains.length) return <div className="empty-chart">暂无数据</div>

  const toggle = (m) => setHidden(prev => {
    const next = new Set(prev)
    next.has(m) ? next.delete(m) : next.add(m)
    return next
  })

  return (
    <div ref={containerRef} id={uid.current} style={{ position: 'relative' }}
      onMouseMove={e => {
        if (!tooltipData || !containerRef.current) return
        const rect = containerRef.current.getBoundingClientRect()
        const tx = e.clientX - rect.left + 16
        const ty = e.clientY - rect.top - 10
        setTooltipPos({
          x: Math.min(Math.max(10, tx), rect.width - 250),
          y: Math.min(Math.max(10, ty), rect.height - 60),
        })
      }}
    >
      <style>{`#${uid.current} .hoverlayer { visibility: hidden !important; }`}</style>
      <AutoSizePlot
        data={traces}
        layout={{
          autosize: true,
          title: { text: title, font: { size: 15 } },
          barmode: 'stack',
          height: 360,
          margin: { t: 50, b: 20, l: 60, r: 20 },
          xaxis: { type: 'category', categoryorder: 'array', categoryarray: months, showgrid: false, tickfont: { size: 12 } },
          yaxis: { gridcolor: '#f0f0f0', rangemode: 'tozero' },
          plot_bgcolor: 'white',
          paper_bgcolor: 'white',
          showlegend: false,
          hovermode: 'x unified',
        }}
        config={{ displayModeBar: false }}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
      />
      <div className="trend-legend">
        {allMains.map(m => (
          <span key={m}
            className={`trend-tag${hidden.has(m) ? ' dim' : ''}`}
            style={{ '--c': getColor(m) }}
            onClick={() => toggle(m)}>
            <i style={{ background: hidden.has(m) ? '#ccc' : getColor(m) }} />
            {mainLabel(m)}
          </span>
        ))}
      </div>
      {tooltipData && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', zIndex: 100, minWidth: 230, fontSize: 12,
        }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, paddingBottom: 5, borderBottom: '1px solid #eee' }}>
            {tooltipData.mon}&nbsp;&nbsp;合计：{tooltipData.total} 条
          </div>
          {tooltipData.items.map(item => (
            <div key={item.name} style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: '20px', opacity: item.hidden ? 0.35 : 1 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: getColor(item.name), flexShrink: 0 }} />
              <span>{mainLabel(item.name)}：{item.count} 条 · {item.pct}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function MonthlyLineChart({ data, groupField, title }) {
  const { traces, months } = useMemo(() => {
    if (!data?.length) return { traces: [], months: [] }
    const months = [...new Set(data.map(d => d.mon))].sort()
    const groups = sortDisplayValues([...new Set(data.map(d => d[groupField]))], groupField)
    const palette = ['#00ADEF','#00CC96','#AB63FA','#FFA15A','#EF553B','#19D3F3','#FF6692','#FECB52','#B6E880','#FF97FF']
    const traces = groups.map((g, i) => {
      const byMon = {}
      data.filter(d => d[groupField] === g).forEach(d => { byMon[d.mon] = d.count })
      return {
        type: 'scatter',
        mode: 'lines+markers',
        name: g,
        x: months,
        y: months.map(m => byMon[m] || 0),
        line: { color: palette[i % palette.length], width: 2 },
        marker: { color: palette[i % palette.length], size: 6 },
        hovertemplate: `${g}：%{y} 条<extra></extra>`,
      }
    })
    return { traces, months }
  }, [data, groupField])

  if (!traces.length) return <div className="empty-chart">暂无数据</div>

  return (
    <AutoSizePlot
      data={traces}
      layout={{
        autosize: true,
        title: { text: title, font: { size: 15 } },
        height: 320,
        margin: { t: 50, b: 80, l: 50, r: 20 },
        legend: { orientation: 'h', y: -0.3, x: 0.5, xanchor: 'center' },
        xaxis: { type: 'category', categoryorder: 'array', categoryarray: months, showgrid: false },
        yaxis: { gridcolor: '#f0f0f0', rangemode: 'tozero' },
        plot_bgcolor: 'white',
        paper_bgcolor: 'white',
        hovermode: 'x unified',
      }}
      config={{ displayModeBar: false }}
    />
  )
}

export function PieChart({ mainDistribution, onSliceClick, mainOrder }) {
  const containerRef = useRef(null)
  const [graphDiv, setGraphDiv] = useState(null)
  const [hoveredSlice, setHoveredSlice] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
  const hoveredSliceRef = useRef(null)

  const { labels, values, colors } = useMemo(() => {
    if (!mainDistribution) return { labels: [], values: [], colors: [] }
    const entries = sortMainsByOrder(Object.keys(mainDistribution), mainOrder)
      .map(key => [key, mainDistribution[key]])
    return {
      labels: entries.map(e => e[0]),
      values: entries.map(e => e[1]),
      colors: entries.map(e => getColor(e[0])),
    }
  }, [mainDistribution, mainOrder])

  const totalValue = useMemo(
    () => values.reduce((sum, value) => sum + Number(value || 0), 0),
    [values]
  )

  if (!labels.length) return <div className="empty-chart">暂无数据</div>

  const handleClick = (data) => {
    const label = data?.points?.[0]?.label
    if (!label) return
    if (onSliceClick) { onSliceClick(label); return }
    const el = document.getElementById(`section-${encodeURIComponent(label)}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const updateTooltipPosition = (clientX, clientY) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const tooltipWidth = 200
    const tooltipHeight = 60
    const gap = 16
    const maxX = Math.max(gap, rect.width - tooltipWidth - gap)
    const maxY = Math.max(gap, rect.height - tooltipHeight - gap)
    setTooltipPos({
      x: Math.min(Math.max(clientX - rect.left + gap, gap), maxX),
      y: Math.min(Math.max(clientY - rect.top + gap, gap), maxY),
    })
  }

  // window-level mousemove so tooltip follows cursor smoothly inside Plotly's SVG
  useEffect(() => {
    const onMove = (e) => {
      if (hoveredSliceRef.current) updateTooltipPosition(e.clientX, e.clientY)
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  useEffect(() => {
    if (!graphDiv) return

    const handlePlotlyHover = (eventData) => {
      const point = eventData?.points?.[0]
      const idx = point?.pointNumber ?? point?.pointIndex
      if (idx == null) return

      const slice = {
        label: point.label,
        value: point.value,
        percent: totalValue > 0 ? Number(point.value || 0) / totalValue : 0,
        color: colors[idx] || getColor(point.label),
      }
      hoveredSliceRef.current = slice
      setHoveredSlice(slice)

      const nativeEvent = eventData?.event
      if (nativeEvent?.clientX != null && nativeEvent?.clientY != null) {
        updateTooltipPosition(nativeEvent.clientX, nativeEvent.clientY)
      }
    }

    const handlePlotlyUnhover = () => {
      hoveredSliceRef.current = null
      setHoveredSlice(null)
    }

    graphDiv.on?.('plotly_hover', handlePlotlyHover)
    graphDiv.on?.('plotly_unhover', handlePlotlyUnhover)

    return () => {
      graphDiv.removeListener?.('plotly_hover', handlePlotlyHover)
      graphDiv.removeListener?.('plotly_unhover', handlePlotlyUnhover)
    }
  }, [graphDiv, labels, colors, totalValue])

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative' }}
    >
      <AutoSizePlot
        data={[{
          type: 'pie',
          hole: 0.45,
          labels,
          values,
          marker: { colors, line: { color: '#fff', width: 2 } },
          textinfo: 'percent',
          texttemplate: '%{percent:.1%}',
          insidetextorientation: 'radial',
          textfont: { size: 11, color: '#fff' },
          hoverinfo: 'none',
        }]}
        layout={{
          autosize: true,
          height: 320,
          margin: { t: 10, b: 10, l: 10, r: 10 },
          showlegend: false,
          paper_bgcolor: 'white',
        }}
        onClick={handleClick}
        onInitialized={(_, gd) => setGraphDiv(gd)}
        onUpdate={(_, gd) => setGraphDiv(gd)}
        config={{ displayModeBar: false }}
      />
      {hoveredSlice && (
        <div style={{
          position: 'absolute',
          left: tooltipPos.x,
          top: tooltipPos.y,
          pointerEvents: 'none',
          background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0',
          borderRadius: 4,
          borderTop: `3px solid ${hoveredSlice.color}`,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px',
          minWidth: 180,
          zIndex: 100,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: hoveredSlice.color, flexShrink: 0 }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: '#1a1a1a' }}>{mainLabel(hoveredSlice.label)}</span>
          </div>
          <div style={{ fontSize: 12, color: '#555', paddingLeft: 17 }}>
            {hoveredSlice.value} 条 &nbsp;·&nbsp; {(hoveredSlice.percent * 100).toFixed(1)}%
          </div>
        </div>
      )}
    </div>
  )
}

// ── StackedIssueBarChart ──────────────────────────────────────────────────
// Y轴 = 主类别，每行堆叠显示各子类别，颜色深浅区分同主类下的子类

function blendWithWhite(hex, t) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgb(${Math.round(r + (255-r)*t)},${Math.round(g + (255-g)*t)},${Math.round(b + (255-b)*t)})`
}

export function StackedIssueBarChart({ data, title, onBarClick }) {
  const { traces, yCategories, numMains } = useMemo(() => {
    if (!data?.length) return { traces: [], yCategories: [], numMains: 0 }

    // Group: main → { sub → count }
    const byMain = {}
    data.forEach(d => {
      if (!byMain[d.main]) byMain[d.main] = {}
      byMain[d.main][d.sub] = (byMain[d.main][d.sub] || 0) + d.count
    })

    // Sort mains by total count desc
    const mainKeys = Object.keys(byMain).sort((a, b) => {
      const ta = Object.values(byMain[a]).reduce((s, v) => s + v, 0)
      const tb = Object.values(byMain[b]).reduce((s, v) => s + v, 0)
      return tb - ta
    })

    const yLabels = mainKeys.map(m => mainLabel(m))
    // Plotly Y轴从下往上，reverse后最大值显示在顶部
    const yCategories = [...yLabels].reverse()

    const mainTotals = {}
    mainKeys.forEach(m => {
      mainTotals[m] = Object.values(byMain[m]).reduce((s, v) => s + v, 0)
    })

    const traces = []
    mainKeys.forEach(main => {
      const mainColor = getColor(main)
      const subEntries = Object.entries(byMain[main]).sort((a, b) => b[1] - a[1])
      const mainTotal = mainTotals[main]

      subEntries.forEach(([sub, count], subIdx) => {
        // 同主类下子类由深到浅，最多淡化50%
        const t = subEntries.length <= 1 ? 0 : (subIdx / (subEntries.length - 1)) * 0.62
        const color = blendWithWhite(mainColor, t)
        const pct = (count / mainTotal * 100).toFixed(1)

        // 每条trace覆盖所有主类的y轴位置，仅本主类位置有值
        const xVals = mainKeys.map(m => m === main ? count : 0)
        const cdVals = mainKeys.map(m => m === main ? [sub, main] : null)
        const htVals = mainKeys.map(m =>
          m === main
            ? `${sub}：${count} 条 · ${pct}%<extra></extra>`
            : `<extra></extra>`
        )

        traces.push({
          type: 'bar',
          name: sub,
          x: xVals,
          y: yLabels,
          orientation: 'h',
          marker: { color, line: { color: '#fff', width: 1.5 } },
          customdata: cdVals,
          hovertemplate: htVals,
        })
      })
    })

    return { traces, yCategories, numMains: mainKeys.length }
  }, [data])

  if (!traces.length) return <div className="empty-chart">暂无数据</div>

  const handleClick = onBarClick ? (event) => {
    const pt = event?.points?.[0]
    if (!pt) return
    const cd = pt.customdata
    if (!cd) return
    onBarClick({ main: cd[1], sub: cd[0] })
  } : undefined

  return (
    <AutoSizePlot
      style={{ cursor: onBarClick ? 'pointer' : 'default' }}
      data={traces}
      layout={{
        autosize: true,
        title: title ? { text: title, font: { size: 14 } } : undefined,
        barmode: 'stack',
        height: Math.max(200, numMains * 54 + (title ? 80 : 60)),
        margin: { t: title ? 40 : 20, b: 40, l: 130, r: 20 },
        showlegend: false,
        hovermode: 'closest',
        xaxis: { showgrid: true, gridcolor: '#f0f0f0', rangemode: 'tozero' },
        yaxis: {
          type: 'category',
          categoryorder: 'array',
          categoryarray: yCategories,
          showgrid: false,
          automargin: true,
        },
        plot_bgcolor: 'white',
        paper_bgcolor: 'white',
        bargap: 0.35,
        hoverlabel: { bgcolor: '#fff', bordercolor: '#dde', font: { color: '#333' } },
      }}
      config={{ displayModeBar: false }}
      onClick={handleClick}
    />
  )
}

export function BarChart({ data, xField, yField = 'count', colorField, color, title, horizontal = false, labelField, mainOrder, onBarClick }) {
  const containerRef = useRef(null)
  const uid = useRef(`bc-${Math.random().toString(36).slice(2, 8)}`)
  const [graphDiv, setGraphDiv] = useState(null)
  const [tooltipData, setTooltipData] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })

  const isCustomTooltip = !!(colorField && !horizontal)

  const { traces, categories, catTotals } = useMemo(() => {
    if (!data?.length) return { traces: [], categories: [], catTotals: {} }
    if (colorField) {
      const categories = sortDisplayValues([...new Set(data.map(d => d[xField]))], xField)
      const sorted = sortMainsByOrder([...new Set(data.map(d => d[colorField]))], mainOrder)
      const isAi = m => m === 'AI无法分类' || m === 'NEW' || m === '未分类'
      const groups = [...sorted.filter(isAi), ...sorted.filter(m => !isAi(m)).reverse()]
      const catTotals = {}
      categories.forEach(cat => {
        catTotals[cat] = data.filter(d => d[xField] === cat).reduce((sum, d) => sum + d[yField], 0)
      })
      const traces = groups.map(g => {
        const yVals = horizontal
          ? data.filter(d => d[colorField] === g).map(d => d[yField])
          : categories.map(cat => {
              const found = data.find(d => d[xField] === cat && d[colorField] === g)
              return found ? found[yField] : 0
            })
        const xVals = horizontal
          ? data.filter(d => d[colorField] === g).map(d => d[xField])
          : categories
        const customdata = horizontal
          ? data.filter(d => d[colorField] === g).map(d => {
              const total = catTotals[d[xField]] || 1
              return (d[yField] / total * 100).toFixed(1)
            })
          : categories.map((cat, i) => {
              const total = catTotals[cat] || 1
              return (yVals[i] / total * 100).toFixed(1)
            })
        return {
          type: 'bar',
          name: mainLabel(g),
          x: horizontal ? yVals : xVals,
          y: horizontal ? xVals : yVals,
          orientation: horizontal ? 'h' : 'v',
          marker: { color: getColor(g) },
          customdata,
          hovertemplate: isCustomTooltip
            ? '<extra></extra>'
            : `${mainLabel(g)}：%{${horizontal ? 'x' : 'y'}} 条 · %{customdata}%<extra></extra>`,
        }
      })
      return { traces, categories, catTotals }
    }
    // single-series: support fixed color prop, add hover with pct
    const vals = data.map(d => d[yField])
    const total = vals.reduce((s, v) => s + v, 0) || 1
    const customdata = labelField
      ? data.map((d, i) => [mainLabel(d[labelField]), (vals[i] / total * 100).toFixed(1)])
      : vals.map(v => (v / total * 100).toFixed(1))
    const hoverH = labelField
      ? `%{customdata[0]} › %{y}：%{x} 条<extra></extra>`
      : `%{y}：%{x} 条<extra></extra>`
    const hoverV = labelField
      ? `%{customdata[0]} › %{x}：%{y} 条<extra></extra>`
      : `%{x}：%{y} 条<extra></extra>`
    return {
      traces: [{
        type: 'bar',
        x: horizontal ? vals : data.map(d => d[xField]),
        y: horizontal ? data.map(d => d[xField]) : vals,
        orientation: horizontal ? 'h' : 'v',
        marker: { color: color || data.map(d => getColor(d[xField])) },
        customdata,
        hovertemplate: horizontal ? hoverH : hoverV,
      }],
      categories: data.map(d => d[xField]),
      catTotals: {},
    }
  }, [data, xField, yField, colorField, color, horizontal, labelField, mainOrder, isCustomTooltip])

  useEffect(() => {
    if (!graphDiv || !isCustomTooltip) return
    const handleHover = (eventData) => {
      const points = eventData?.points
      if (!points?.length) return
      const cat = points[0]?.x
      if (!cat) return
      const nativeEvent = eventData?.event
      if (containerRef.current && nativeEvent?.clientX != null) {
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, nativeEvent.clientX - rect.left + 16), rect.width - 250),
          y: Math.min(Math.max(10, nativeEvent.clientY - rect.top - 10), rect.height - 60),
        })
      }
      const total = catTotals[cat] || 0
      const items = data
        .filter(d => d[xField] === cat && d[yField] > 0)
        .sort((a, b) => b[yField] - a[yField])
        .map(d => ({ name: mainLabel(d[colorField]), rawName: d[colorField], count: d[yField], pct: ((d[yField] / (total || 1)) * 100).toFixed(1) }))
      setTooltipData({ cat, total, items })
    }
    const handleUnhover = () => setTooltipData(null)
    graphDiv.on?.('plotly_hover', handleHover)
    graphDiv.on?.('plotly_unhover', handleUnhover)
    return () => {
      graphDiv.removeListener?.('plotly_hover', handleHover)
      graphDiv.removeListener?.('plotly_unhover', handleUnhover)
    }
  }, [graphDiv, data, xField, yField, colorField, catTotals, isCustomTooltip])

  if (!traces.length) return <div className="empty-chart">暂无数据</div>

  const handleBarClick = onBarClick ? (event) => {
    const pt = event?.points?.[0]
    if (!pt) return
    const category = horizontal ? pt.y : pt.x
    onBarClick(category)
  } : undefined

  const maxVal = Math.max(...data.map(d => d[yField] || 0), 1)
  const dtick = maxVal <= 10 ? 1 : maxVal <= 50 ? 5 : maxVal <= 200 ? 20 : 50

  const maxLabelLen = horizontal
    ? Math.max(...data.map(d => (d[xField] || '').length), 10)
    : 10
  const leftMargin = horizontal ? Math.min(Math.max(maxLabelLen * 7, 120), 280) : 60

  const plotEl = (
    <AutoSizePlot
      style={{ cursor: onBarClick ? 'pointer' : 'default' }}
      data={traces}
      layout={{
        autosize: true,
        title: title ? { text: title, font: { size: 14 } } : undefined,
        barmode: colorField ? 'stack' : 'group',
        height: horizontal ? Math.max(300, data.length * 28 + 80) : 340,
        margin: { t: title ? 40 : 20, b: horizontal ? 80 : 20, l: leftMargin, r: 20 },
        showlegend: false,
        hovermode: colorField && !horizontal ? 'x unified' : 'closest',
        xaxis: {
          showgrid: !horizontal,
          dtick: horizontal ? dtick : undefined,
          tick0: 0,
          type: horizontal ? undefined : 'category',
          categoryorder: colorField && !horizontal ? 'array' : undefined,
          categoryarray: colorField && !horizontal ? categories : undefined,
        },
        yaxis: { showgrid: horizontal, gridcolor: '#f0f0f0' },
        plot_bgcolor: 'white',
        paper_bgcolor: 'white',
        bargap: 0.3,
        hoverlabel: { bgcolor: '#fff', bordercolor: '#dde', font: { color: '#333' } },
      }}
      config={{ displayModeBar: false }}
      onClick={handleBarClick}
      onInitialized={isCustomTooltip ? ((_, gd) => setGraphDiv(gd)) : undefined}
      onUpdate={isCustomTooltip ? ((_, gd) => setGraphDiv(gd)) : undefined}
    />
  )

  if (!isCustomTooltip) return plotEl

  return (
    <div ref={containerRef} id={uid.current} style={{ position: 'relative' }}
      onMouseMove={e => {
        if (!tooltipData || !containerRef.current) return
        const rect = containerRef.current.getBoundingClientRect()
        setTooltipPos({
          x: Math.min(Math.max(10, e.clientX - rect.left + 16), rect.width - 250),
          y: Math.min(Math.max(10, e.clientY - rect.top - 10), rect.height - 60),
        })
      }}
    >
      <style>{`#${uid.current} .hoverlayer { visibility: hidden !important; }`}</style>
      {plotEl}
      {tooltipData && (
        <div style={{
          position: 'absolute', left: tooltipPos.x, top: tooltipPos.y,
          pointerEvents: 'none', background: 'rgba(255,255,255,0.97)',
          border: '1px solid #d0d0d0', borderRadius: 4,
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          padding: '8px 12px', zIndex: 100, minWidth: 230, fontSize: 12,
        }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, paddingBottom: 5, borderBottom: '1px solid #eee' }}>
            {tooltipData.cat}&nbsp;&nbsp;合计：{tooltipData.total} 条
          </div>
          {tooltipData.items.map(item => (
            <div key={item.rawName} style={{ display: 'flex', alignItems: 'center', gap: 6, lineHeight: '20px' }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: getColor(item.rawName), flexShrink: 0 }} />
              <span>{item.name}：{item.count} 条 · {item.pct}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
