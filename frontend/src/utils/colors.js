// 主类别固定颜色映射
export const COLOR_MAP = {
  // ── v1 类别 ──────────────────────────────────────────
  '效率问题':           '#636EFA',
  '调度问题':           '#EF553B',
  '工作站卡住':         '#00CC96',
  '业务系统任务问题':   '#AB63FA',
  '订单状态问题':       '#FFA15A',
  '库存问题':           '#19D3F3',
  '接口问题':           '#FF6692',
  '数据查询/导出问题':  '#B6E880',
  'IOP问题':            '#FF97FF',
  '工作站/机器人物理故障': '#FECB52',
  'AI无法分类':         '#999999',
  '未分类':             '#CCCCCC',
  'NEW':                '#999999',
  // ── v2 类别 ──────────────────────────────────────────
  '服务请求':           '#636EFA',
  '工作站卡住问题':     '#00CC96',
  '效率类':             '#FECB52',
  '容器异常':           '#EF553B',
  '配置问题':           '#B6E880',
  '基础架构问题':       '#1F77B4',
  '设备故障类':         '#D62728',
  '非系统/硬件相关':    '#8C564B',
  'RMS调度类':          '#17BECF',
  '需求类':             '#E377C2',
}

// 未命中 COLOR_MAP 时从此调色板按名称哈希取色，保证颜色鲜明且稳定
const FALLBACK_PALETTE = [
  '#4C78A8', '#F58518', '#E45756', '#72B7B2', '#54A24B',
  '#EECA3B', '#B279A2', '#FF9DA6', '#9D755D', '#BAB0AC',
  '#79706E', '#D67195', '#5BA3CF', '#A2C8EC', '#FFBF79',
  '#86BCB6', '#B279A2', '#439894', '#F2CF5B', '#E45756',
]

function hashPick(str) {
  let h = 5381
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0
  return FALLBACK_PALETTE[Math.abs(h) % FALLBACK_PALETTE.length]
}

export function getColor(main) {
  return COLOR_MAP[main] || hashPick(main || '')
}

// 按规则顺序排列主类别
export const MAIN_ORDER = [
  '效率问题', '调度问题', '工作站卡住', '业务系统任务问题',
  '订单状态问题', '库存问题', '接口问题', '数据查询/导出问题',
  'IOP问题', '工作站/机器人物理故障', 'AI无法分类', '未分类', 'NEW',
]

const UNCLASSIFIED_MAIN_ORDER_KEY = 'AI无法分类'

export const REGION_ORDER = ['CN', 'AP', 'EU', 'US']

export const PRODUCT_LINE_ORDER = ['P', 'R', 'O', 'X', 'M', 'S']

function compareByConfiguredOrder(a, b, order) {
  const av = (a || '').trim()
  const bv = (b || '').trim()
  const ai = order.indexOf(av.toUpperCase())
  const bi = order.indexOf(bv.toUpperCase())

  if (ai === -1 && bi === -1) return av.localeCompare(bv)
  if (ai === -1) return 1
  if (bi === -1) return -1
  return ai - bi
}

export function sortMains(mains) {
  return sortMainsByOrder(mains, MAIN_ORDER)
}

function normalizeMainForOrder(main) {
  if (!main || main === 'NEW' || main === '未分类' || main === 'AI无法分类') {
    return UNCLASSIFIED_MAIN_ORDER_KEY
  }
  return main
}

function buildMainOrder(order = MAIN_ORDER) {
  const sourceOrder = Array.isArray(order) && order.length > 0 ? order : MAIN_ORDER
  const normalized = [...new Set(sourceOrder.map(normalizeMainForOrder).filter(Boolean))]
    .filter(main => main !== UNCLASSIFIED_MAIN_ORDER_KEY)
  normalized.push(UNCLASSIFIED_MAIN_ORDER_KEY)
  return normalized
}

export function sortMainsByOrder(mains, order = MAIN_ORDER) {
  const effectiveOrder = buildMainOrder(order)

  return [...mains].sort((a, b) => {
    const ai = effectiveOrder.indexOf(normalizeMainForOrder(a))
    const bi = effectiveOrder.indexOf(normalizeMainForOrder(b))
    if (ai === -1 && bi === -1) return a.localeCompare(b)
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })
}

export function sortRegions(regions) {
  return [...regions].sort((a, b) => compareByConfiguredOrder(a, b, REGION_ORDER))
}

export function sortProductLines(productLines) {
  return [...productLines].sort((a, b) => compareByConfiguredOrder(a, b, PRODUCT_LINE_ORDER))
}

export function sortDisplayValues(values, type) {
  if (type === 'region') return sortRegions(values)
  if (type === 'productLine' || type === 'pl') return sortProductLines(values)
  return [...values].sort((a, b) => (a || '').localeCompare(b || ''))
}

export function isUnclassified(main) {
  return !main || main === 'NEW' || main === '未分类' || main === 'AI无法分类'
}

export function mainLabel(main) {
  return main === 'NEW' ? 'AI无法分类' : (main || '未分类')
}

export function ticketUrl(ticketId) {
  return `https://portal.geekplus.com/static/rsmp/#/ticket/ticketDetail/${ticketId}`
}

// 获取当前月份 YYYY-MM
export function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
