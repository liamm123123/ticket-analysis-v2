import { useState, useRef, useEffect } from 'react'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function getDays(year, month) {
  const firstDay = new Date(year, month, 1).getDay()
  const total = new Date(year, month + 1, 0).getDate()
  const days = Array(firstDay).fill(null)
  for (let d = 1; d <= total; d++)
    days.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  while (days.length % 7 !== 0) days.push(null)
  return days
}

function CalMonth({ year, month, start, end, today, hoverDate, onDay, onHover,
  showPrevFast, showPrev, showNext, showNextFast, onPrevFast, onPrev, onNext, onNextFast }) {
  const days = getDays(year, month)

  const getState = (d) => {
    if (!d) return {}
    const lo = start && end ? (start <= end ? start : end) : start
    const hi = start && end ? (start <= end ? end : start) : start
    const hEnd = start && !end && hoverDate
      ? (hoverDate >= start ? hoverDate : null)
      : null
    const hStart = start && !end && hoverDate
      ? (hoverDate < start ? hoverDate : null)
      : null

    const effLo = hStart || lo
    const effHi = hEnd || hi

    return {
      isStart: d === effLo,
      isEnd: d === effHi,
      inRange: effLo && effHi && d > effLo && d < effHi,
      isToday: d === today,
      sameDay: effLo && effHi && effLo === effHi,
    }
  }

  return (
    <div className="drp-cal">
      <div className="drp-cal-hd">
        <button className={`drp-nav ${showPrevFast ? '' : 'drp-nav-hidden'}`} onClick={onPrevFast}>«</button>
        <button className={`drp-nav ${showPrev ? '' : 'drp-nav-hidden'}`} onClick={onPrev}>‹</button>
        <span className="drp-cal-title">{year} 年 {month + 1} 月</span>
        <button className={`drp-nav ${showNext ? '' : 'drp-nav-hidden'}`} onClick={onNext}>›</button>
        <button className={`drp-nav ${showNextFast ? '' : 'drp-nav-hidden'}`} onClick={onNextFast}>»</button>
      </div>
      <div className="drp-grid">
        {WEEKDAYS.map(w => <div key={w} className="drp-wday">{w}</div>)}
        {days.map((d, i) => {
          const { isStart, isEnd, inRange, isToday, sameDay } = getState(d)
          return (
            <div key={i} className={`drp-cell${!d ? ' drp-empty' : ''}`}
              onClick={() => d && onDay(d)}
              onMouseEnter={() => d && onHover(d)}
              onMouseLeave={() => onHover(null)}>
              {d && (
                <>
                  <div className={`drp-stripe ${inRange ? 'in' : ''} ${isStart && !sameDay ? 'st' : ''} ${isEnd && !sameDay ? 'en' : ''}`} />
                  <span className={`drp-num ${isStart || isEnd ? 'sel' : ''} ${isToday && !(isStart || isEnd) ? 'tdy' : ''}`}>
                    {parseInt(d.split('-')[2])}
                  </span>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function DateRangePicker({ start, end, onChange }) {
  const [open, setOpen] = useState(false)
  const [pendingStart, setPendingStart] = useState(null)
  const [hoverDate, setHoverDate] = useState(null)
  const today = todayStr()
  const now = new Date()
  const [ly, setLy] = useState(now.getFullYear())
  const [lm, setLm] = useState(now.getMonth())
  const ref = useRef(null)

  const ry = lm === 11 ? ly + 1 : ly
  const rm = lm === 11 ? 0 : lm + 1

  useEffect(() => {
    const h = e => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false)
        setPendingStart(null)
      }
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const nav = (delta) => {
    let m = lm + delta, y = ly
    if (m < 0) { m += 12; y-- }
    if (m > 11) { m -= 12; y++ }
    setLm(m); setLy(y)
  }

  const handleDay = (d) => {
    if (!pendingStart) {
      setPendingStart(d)
      onChange(d, '')
    } else {
      const s = d < pendingStart ? d : pendingStart
      const e = d < pendingStart ? pendingStart : d
      onChange(s, e)
      setPendingStart(null)
      setOpen(false)
    }
  }

  const handleClear = (ev) => {
    ev.stopPropagation()
    onChange('', '')
    setPendingStart(null)
    setOpen(false)
  }

  const eStart = pendingStart || start
  const eEnd = pendingStart ? null : end

  const fmt = d => d || '创建时间'
  const hasVal = start || end

  return (
    <div className="drp-wrap" ref={ref}>
      <div className={`drp-trigger ${open ? 'open' : ''} ${hasVal ? 'has-val' : ''}`}
        onClick={() => setOpen(o => !o)}>
        <svg className="drp-icon" viewBox="0 0 16 16" fill="none">
          <rect x="1" y="2" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M1 6h14" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M5 1v2M11 1v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
        </svg>
        <span className={start ? 'drp-date' : 'drp-ph'}>{fmt(start)}</span>
        <span className="drp-dash">—</span>
        <span className={end ? 'drp-date' : 'drp-ph'}>{fmt(end)}</span>
        {hasVal && <span className="drp-x" onClick={handleClear}>×</span>}
      </div>
      {open && (
        <div className="drp-popup">
          <div className="drp-cals">
            <CalMonth year={ly} month={lm}
              start={eStart} end={eEnd} today={today} hoverDate={hoverDate}
              onDay={handleDay} onHover={setHoverDate}
              showPrevFast showPrev onPrevFast={() => nav(-12)} onPrev={() => nav(-1)} />
            <div className="drp-divider" />
            <CalMonth year={ry} month={rm}
              start={eStart} end={eEnd} today={today} hoverDate={hoverDate}
              onDay={handleDay} onHover={setHoverDate}
              showNext showNextFast onNext={() => nav(1)} onNextFast={() => nav(12)} />
          </div>
        </div>
      )}
    </div>
  )
}

const MONTH_NAMES = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月']

function toMon(year, idx) {
  return `${year}-${String(idx + 1).padStart(2, '0')}`
}

export function MonthRangePicker({ startMon, endMon, onChange }) {
  const [open, setOpen] = useState(false)
  const [pendingStart, setPendingStart] = useState(null)
  const [hoverMon, setHoverMon] = useState(null)
  const now = new Date()
  const [year, setYear] = useState(startMon ? parseInt(startMon) : now.getFullYear())
  const ref = useRef(null)

  useEffect(() => {
    const h = e => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false)
        setPendingStart(null)
      }
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const eStart = pendingStart || startMon
  const eEnd = pendingStart ? null : endMon

  const getEffEnd = (m) => {
    if (eStart && !eEnd && hoverMon) return hoverMon >= eStart ? hoverMon : null
    return eEnd
  }

  const getState = (m) => {
    const effEnd = getEffEnd(m)
    return {
      isStart: m === eStart,
      isEnd: m === (effEnd || eEnd),
      inRange: eStart && (effEnd || eEnd) && m > eStart && m < (effEnd || eEnd),
    }
  }

  const handleMon = (m) => {
    if (!pendingStart) {
      setPendingStart(m)
      onChange(m, '')
    } else {
      const s = m < pendingStart ? m : pendingStart
      const e = m < pendingStart ? pendingStart : m
      onChange(s, e)
      setPendingStart(null)
      setOpen(false)
    }
  }

  const handleClear = (ev) => {
    ev.stopPropagation()
    onChange('', '')
    setPendingStart(null)
    setOpen(false)
  }

  const fmt = (m) => m ? `${m.slice(0, 4)}年${parseInt(m.slice(5))}月` : null
  const hasVal = startMon || endMon

  return (
    <div className="drp-wrap" ref={ref}>
      <div
        className={`drp-trigger mrp-trigger ${open ? 'open' : ''} ${hasVal ? 'has-val' : ''}`}
        onClick={() => setOpen(o => !o)}
      >
        <svg className="drp-icon" viewBox="0 0 16 16" fill="none">
          <rect x="1" y="2" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M1 6h14" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M5 1v2M11 1v2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
        </svg>
        <span className={startMon ? 'drp-date' : 'drp-ph'}>{fmt(startMon) || '开始月份'}</span>
        <span className="drp-dash">—</span>
        <span className={endMon ? 'drp-date' : 'drp-ph'}>{fmt(endMon) || '结束月份'}</span>
        {hasVal && <span className="drp-x" onClick={handleClear}>×</span>}
      </div>
      {open && (
        <div className="drp-popup mrp-popup">
          <div className="mrp-year-nav">
            <button className="drp-nav" onClick={() => setYear(y => y - 1)}>«</button>
            <span className="drp-cal-title">{year} 年</span>
            <button className="drp-nav" onClick={() => setYear(y => y + 1)}>»</button>
          </div>
          <div className="mrp-grid">
            {MONTH_NAMES.map((name, idx) => {
              const m = toMon(year, idx)
              const { isStart, isEnd, inRange } = getState(m)
              const sel = isStart || isEnd
              return (
                <div
                  key={m}
                  className={`mrp-cell ${sel ? 'sel' : ''} ${inRange ? 'in-range' : ''}`}
                  onClick={() => handleMon(m)}
                  onMouseEnter={() => pendingStart && setHoverMon(m)}
                  onMouseLeave={() => pendingStart && setHoverMon(null)}
                >
                  {name}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
