# 工单分析报告 Public API

## 接口信息

| | |
|---|---|
| 地址 | `POST http://172.16.2.148/ticket-analysis/api/public/report` |
| 鉴权 | Header: `X-API-Key: geek-report-2026` |
| 超时 | 建议设置 **60 秒以上**（接口会实时调用 AI 生成报告） |

---

## 请求

**Headers**
```
Content-Type: application/json
X-API-Key: geek-report-2026
```

**Body（JSON）**

| 字段 | 必填 | 说明 |
|------|------|------|
| `project` | 是 | 项目名，支持模糊匹配（如 `联合利华` 可匹配 `*合肥联合利华一期F2C-四向车`） |
| `startMon` | 是 | 开始月份，格式 `YYYY-MM` |
| `endMon` | 是 | 结束月份，格式 `YYYY-MM` |
| `type` | 否 | `sa`（SA工单）/ `nsa`（非SA工单）/ `all`（全部，默认） |

---

## 示例

```bash
curl -X POST http://172.16.2.148/ticket-analysis/api/public/report \
  -H "Content-Type: application/json" \
  -H "X-API-Key: geek-report-2026" \
  -d '{
    "project": "合肥联合利华",
    "startMon": "2026-01",
    "endMon": "2026-04"
  }'
```

---

## 返回（JSON）

| 字段 | 类型 | 说明 |
|------|------|------|
| `projectName` | string | 匹配到的项目名 |
| `startMon` | string | 查询开始月 |
| `endMon` | string | 查询结束月 |
| `totalTickets` | int | 工单总数 |
| `classifiedTickets` | int | 分类成功数 |
| `monthlyTrend` | array | 按月工单量，元素含 `mon`、`count` |
| `mainCategoryDist` | array | 主分类分布，元素含 `category`、`count`、`percent` |
| `subCategoryDist` | array | 子分类分布，元素含 `main`、`sub`、`count`、`percent` |
| `narrative` | string | AI 生成的文字分析报告（Markdown 格式） |
| `generatedAt` | string | 报告生成时间，格式 `yyyy-MM-dd HH:mm` |

---

## 错误码

| HTTP 状态码 | 说明 |
|------------|------|
| 401 | API Key 缺失或错误 |
| 400 | 缺少必填参数，或 `startMon` 晚于 `endMon` |
| 500 | 服务内部错误（含错误描述） |
