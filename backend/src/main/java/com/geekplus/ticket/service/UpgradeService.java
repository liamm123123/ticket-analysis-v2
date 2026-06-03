package com.geekplus.ticket.service;

import com.geekplus.ticket.repository.MySQLRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class UpgradeService {

    private final MySQLRepository mysqlRepo;

    // ── 风险等级 ──────────────────────────────────────────────────────────────

    enum RiskLevel { LOW, MEDIUM, HIGH }

    /** 从 tag 字符串中提取版本号：找到第一个数字往后截取 */
    private String extractVersion(String tag) {
        if (tag == null) return null;
        for (int i = 0; i < tag.length(); i++) {
            if (Character.isDigit(tag.charAt(i))) return tag.substring(i);
        }
        return null;
    }

    /** 版本号是否是纯数字+点的格式（无字母后缀） */
    private boolean isCleanVersion(String ver) {
        return ver != null && ver.matches("^\\d+(\\.\\d+)*$");
    }

    /** 解析干净版本号为 int 数组 */
    private int[] parseVersionParts(String ver) {
        String[] parts = ver.split("\\.");
        int[] nums = new int[parts.length];
        for (int i = 0; i < parts.length; i++) nums[i] = Integer.parseInt(parts[i]);
        return nums;
    }

    /**
     * 计算单个组件的风险等级。
     * 返回 null 表示这是特殊情况（需放入 specialCases）。
     */
    private RiskLevel calcComponentRisk(String currTag, String targTag) {
        String currVer = extractVersion(currTag);
        String targVer = extractVersion(targTag);
        if (currVer == null || targVer == null) return null;

        // target 版本号含字母后缀 → 中风险
        if (!isCleanVersion(targVer)) return RiskLevel.MEDIUM;

        // current 无法解析 → 特殊
        if (!isCleanVersion(currVer)) return null;

        int[] curr = parseVersionParts(currVer);
        int[] targ = parseVersionParts(targVer);

        // 位数不同 → 特殊
        if (curr.length != targ.length) return null;

        // 找最左侧变动位
        int firstChanged = -1;
        for (int i = 0; i < curr.length; i++) {
            if (curr[i] != targ[i]) { firstChanged = i; break; }
        }
        if (firstChanged == -1) return null; // 没变化，跳过

        // 前两位变 → 高风险
        if (firstChanged <= 1) return RiskLevel.HIGH;

        // 判断是否只有最后一位变动
        boolean onlyLastChanged = true;
        for (int i = firstChanged; i < curr.length - 1; i++) {
            if (curr[i] != targ[i]) { onlyLastChanged = false; break; }
        }
        if (onlyLastChanged && firstChanged == curr.length - 1) {
            if (Math.abs(targ[targ.length - 1] - curr[curr.length - 1]) < 20)
                return RiskLevel.LOW;
        }

        return RiskLevel.MEDIUM;
    }

    /** 解析 tag_list 字符串为 Map<组件名, tag字符串> */
    private Map<String, String> parseTagList(String tagList) {
        Map<String, String> result = new LinkedHashMap<>();
        if (tagList == null || tagList.isBlank()) return result;
        for (String line : tagList.split("\n")) {
            line = line.trim();
            int colon = line.indexOf(':');
            if (colon <= 0) continue;
            result.put(line.substring(0, colon).trim(), line.substring(colon + 1).trim());
        }
        return result;
    }

    /**
     * 计算一条 application 行的风险，并收集特殊情况。
     * 特殊情况每个 app 最多一条，展示完整 tag_list 对比，不再拆分为逐组件行。
     */
    private Map<String, Object> calcAppRisk(String appCode,
                                             String currTagList, String targTagList) {
        Map<String, String> currMap = parseTagList(currTagList);
        Map<String, String> targMap = parseTagList(targTagList);

        boolean currBlank = currTagList == null || currTagList.isBlank();
        boolean targBlank = targTagList == null || targTagList.isBlank();

        String currDisplay = currBlank ? "—" : currTagList.replaceAll("\\r?\\n", "\n").strip();
        String targDisplay = targBlank ? "—" : targTagList.replaceAll("\\r?\\n", "\n").strip();

        // 都为空：无版本信息，跳过
        if (currMap.isEmpty() && targMap.isEmpty()) {
            return Map.of("risk", RiskLevel.MEDIUM, "specials", List.of());
        }

        // 有内容但解析为空（缺少 "组件名:tag" 格式）→ 单条特殊记录
        if (!currBlank && currMap.isEmpty()) {
            return Map.of("risk", RiskLevel.MEDIUM, "specials",
                    List.of(buildSpecial(appCode, currDisplay, targDisplay, "当前版本tag格式缺少组件名，无法比对")));
        }
        if (!targBlank && targMap.isEmpty()) {
            return Map.of("risk", RiskLevel.MEDIUM, "specials",
                    List.of(buildSpecial(appCode, currDisplay, targDisplay, "目标版本tag格式缺少组件名，无法比对")));
        }

        // 逐组件计算风险，收集异常原因
        RiskLevel maxRisk = null;
        List<String> issues = new ArrayList<>();

        // 只评估目标升级范围内的组件；currMap 多余的组件本次不升级，跳过
        for (String comp : targMap.keySet()) {
            String currTag = currMap.get(comp);
            String targTag = targMap.get(comp);

            if (currTag == null) { issues.add(comp + "（新增）"); continue; }
            // targTag 不会为 null（遍历 targMap 键集）

            RiskLevel risk = calcComponentRisk(currTag, targTag);
            if (risk == null) {
                String currVer = extractVersion(currTag);
                String targVer = extractVersion(targTag);
                String why;
                if (currVer == null || targVer == null) {
                    why = "版本号无法解析";
                } else if (!isCleanVersion(currVer)) {
                    why = "当前版本含非数字字符";
                } else {
                    int[] c = parseVersionParts(currVer);
                    int[] tv = isCleanVersion(targVer) ? parseVersionParts(targVer) : null;
                    why = (tv != null && c.length != tv.length)
                            ? "版本位数不一致"
                            : "格式异常";
                }
                issues.add(comp + "（" + why + "）");
            } else {
                if (maxRisk == null || risk.ordinal() > maxRisk.ordinal()) maxRisk = risk;
            }
        }

        if (maxRisk == null) maxRisk = RiskLevel.MEDIUM;

        if (!issues.isEmpty()) {
            return Map.of("risk", maxRisk, "specials",
                    List.of(buildSpecial(appCode, currDisplay, targDisplay, String.join("、", issues))));
        }
        return Map.of("risk", maxRisk, "specials", List.of());
    }

    private Map<String, Object> buildSpecial(String appCode,
                                              String currTagList, String targTagList, String reason) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("appCode", appCode);
        m.put("currentTag", currTagList);
        m.put("targetTag", targTagList);
        m.put("reason", reason);
        return m;
    }

    /** SA 项目风险加一级，最高封顶 HIGH */
    private RiskLevel bumpForSa(RiskLevel risk) {
        if (risk == RiskLevel.LOW) return RiskLevel.MEDIUM;
        return RiskLevel.HIGH;
    }

    // ── 主入口 ────────────────────────────────────────────────────────────────

    public Map<String, Object> buildDashboard(int year) {
        List<Map<String, Object>> tickets = mysqlRepo.fetchUpgradeTickets(year);
        List<Map<String, Object>> apps    = mysqlRepo.fetchUpgradeApplications(year);
        List<Map<String, Object>> acts    = mysqlRepo.fetchRecentUpgradeActivity();

        // 按 ticket id 分组 apps
        Map<Object, List<Map<String, Object>>> appsByTicket = apps.stream()
                .collect(Collectors.groupingBy(a -> a.get("sys_upgrade_ticket_id")));

        // ── 构建 upgradeList 和 specialCases ──
        List<Map<String, Object>> upgradeList = new ArrayList<>();
        List<Map<String, Object>> specialCases = new ArrayList<>();
        List<Map<String, Object>> packPrepareCases = new ArrayList<>();

        for (Map<String, Object> t : tickets) {
            Object ticketId = t.get("id");
            String no = str(t, "no");
            String projectName = str(t, "project_name");
            boolean isSa = "SA".equals(str(t, "customer_classification"));
            String stage = str(t, "stage");

            List<Map<String, Object>> ticketApps = appsByTicket.getOrDefault(ticketId, List.of());

            RiskLevel ticketRisk = null;
            List<Map<String, Object>> appSummary = new ArrayList<>();

            for (Map<String, Object> app : ticketApps) {
                String appCode = str(app, "current_app_code");
                String currTags = str(app, "current_tag_list");
                String targTags = str(app, "target_tag_list");
                boolean currBlank = currTags == null || currTags.isBlank();
                boolean targBlank = targTags == null || targTags.isBlank();

                // PackPrepare 阶段 + 有当前tag但无目标tag → 正常现象，单独归类，不参与风险计算
                if (!currBlank && targBlank && "PackPrepare".equals(stage)) {
                    Map<String, Object> ppCase = new LinkedHashMap<>();
                    ppCase.put("id", ticketId);
                    ppCase.put("no", no);
                    ppCase.put("projectName", projectName);
                    ppCase.put("scheduleDate", str(t, "schedule_date"));
                    ppCase.put("appCode", appCode);
                    ppCase.put("currentTag", currTags.replaceAll("\\r?\\n", "\n").strip());
                    packPrepareCases.add(ppCase);

                    Map<String, Object> appInfo = new LinkedHashMap<>();
                    appInfo.put("appCode", appCode);
                    appInfo.put("currentVersion", str(app, "current_version_code"));
                    appInfo.put("targetVersion", str(app, "target_version_code"));
                    appSummary.add(appInfo);
                    continue;
                }

                Map<String, Object> result = calcAppRisk(appCode, currTags, targTags);

                RiskLevel appRisk = (RiskLevel) result.get("risk");
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> appSpecials = (List<Map<String, Object>>) result.get("specials");

                // 特殊情况附上工单号和项目名
                for (Map<String, Object> sp : appSpecials) {
                    Map<String, Object> spFull = new LinkedHashMap<>(sp);
                    spFull.put("id", ticketId);
                    spFull.put("no", no);
                    spFull.put("projectName", projectName);
                    spFull.put("scheduleDate", str(t, "schedule_date"));
                    specialCases.add(spFull);
                }

                if (ticketRisk == null || appRisk.ordinal() > ticketRisk.ordinal())
                    ticketRisk = appRisk;

                Map<String, Object> appInfo = new LinkedHashMap<>();
                appInfo.put("appCode", appCode);
                appInfo.put("currentVersion", str(app, "current_version_code"));
                appInfo.put("targetVersion", str(app, "target_version_code"));
                appSummary.add(appInfo);
            }

            if (ticketRisk == null) ticketRisk = RiskLevel.MEDIUM;
            if (isSa) ticketRisk = bumpForSa(ticketRisk);

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", ticketId);
            item.put("no", no);
            item.put("title", str(t, "title"));
            item.put("stage", str(t, "stage"));
            item.put("projectCode", str(t, "project_code"));
            item.put("projectName", projectName);
            item.put("region", str(t, "region"));
            item.put("productLine", str(t, "product_line"));
            item.put("isSa", isSa);
            item.put("scheduleDate", str(t, "schedule_date"));
            item.put("scheduleMonth", str(t, "schedule_month"));
            item.put("closedAt", str(t, "closed_at"));
            item.put("deployResult", str(t, "site_prod_deploy_result"));
            item.put("businessResult", str(t, "site_prod_business_result"));
            item.put("cancelRemark", str(t, "cancel_remark"));
            item.put("apps", appSummary);
            item.put("risk", ticketRisk.name());
            upgradeList.add(item);
        }

        // ── 概览指标 ──
        String thisMonth = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyy-MM"));
        Map<String, Object> overview = buildOverview(upgradeList, thisMonth);

        // ── 月度趋势 ──
        List<Map<String, Object>> trend = buildMonthlyTrend(upgradeList);

        // ── 近14天日历 ──
        List<Map<String, Object>> calendar = buildCalendar(upgradeList);

        // ── 活动 feed ──
        List<Map<String, Object>> feed = buildActivityFeed(acts);

        // ── 各软件成功率 ──
        List<Map<String, Object>> appSuccessRate = buildAppSuccessRate(upgradeList);

        Map<String, Object> dashboard = new LinkedHashMap<>();
        dashboard.put("overview", overview);
        dashboard.put("monthlyTrend", trend);
        dashboard.put("calendar", calendar);
        dashboard.put("activityFeed", feed);
        dashboard.put("appSuccessRate", appSuccessRate);
        dashboard.put("upgradeList", upgradeList);
        dashboard.put("specialCases", specialCases);
        dashboard.put("packPrepareCases", packPrepareCases);
        return dashboard;
    }

    // ── 辅助构建方法 ──────────────────────────────────────────────────────────

    private Map<String, Object> buildOverview(List<Map<String, Object>> list, String thisMonth) {
        long total = list.size();
        long completed  = list.stream().filter(t -> "Completed".equals(t.get("stage"))).count();
        long cancelled  = list.stream().filter(t -> "Cancel".equals(t.get("stage"))).count();
        long inProgress = total - completed - cancelled;

        long successCount = list.stream()
                .filter(t -> "Completed".equals(t.get("stage"))
                          && "SUCCESS".equals(t.get("deployResult"))
                          && "SUCCESS".equals(t.get("businessResult")))
                .count();
        double successRate = completed > 0 ? successCount * 100.0 / completed : 0;

        // 本月
        long mTotal = list.stream().filter(t -> thisMonth.equals(t.get("scheduleMonth"))).count();
        long mCompleted  = list.stream().filter(t -> thisMonth.equals(t.get("scheduleMonth"))
                && "Completed".equals(t.get("stage"))).count();
        long mCancelled  = list.stream().filter(t -> thisMonth.equals(t.get("scheduleMonth"))
                && "Cancel".equals(t.get("stage"))).count();
        long mInProgress = mTotal - mCompleted - mCancelled;

        // 大区分布（非取消）
        Map<String, Long> byRegion = list.stream()
                .filter(t -> !"Cancel".equals(t.get("stage")))
                .collect(Collectors.groupingBy(
                        t -> t.get("region") != null ? str(t, "region") : "未知",
                        Collectors.counting()));

        // 风险分布
        Map<String, Long> byRisk = list.stream()
                .filter(t -> !"Cancel".equals(t.get("stage")))
                .collect(Collectors.groupingBy(t -> str(t, "risk"), Collectors.counting()));

        Map<String, Object> ov = new LinkedHashMap<>();
        ov.put("total", total);
        ov.put("completed", completed);
        ov.put("inProgress", inProgress);
        ov.put("cancelled", cancelled);
        ov.put("successRate", Math.round(successRate * 10) / 10.0);
        ov.put("monthTotal", mTotal);
        ov.put("monthCompleted", mCompleted);
        ov.put("monthInProgress", mInProgress);
        ov.put("monthCancelled", mCancelled);
        ov.put("byRegion", byRegion);
        ov.put("byRisk", byRisk);
        return ov;
    }

    private List<Map<String, Object>> buildMonthlyTrend(List<Map<String, Object>> list) {
        Map<String, long[]> byMonth = new TreeMap<>();
        for (Map<String, Object> t : list) {
            String mon = str(t, "scheduleMonth");
            if (mon == null || mon.isBlank()) continue;
            byMonth.computeIfAbsent(mon, k -> new long[3]);
            String stage = str(t, "stage");
            if ("Completed".equals(stage))   byMonth.get(mon)[0]++;
            else if ("Cancel".equals(stage)) byMonth.get(mon)[1]++;
            else                             byMonth.get(mon)[2]++;
        }
        List<Map<String, Object>> trend = new ArrayList<>();
        byMonth.forEach((mon, counts) -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("month", mon);
            row.put("completed", counts[0]);
            row.put("cancelled", counts[1]);
            row.put("inProgress", counts[2]);
            trend.add(row);
        });
        return trend;
    }

    private List<Map<String, Object>> buildCalendar(List<Map<String, Object>> list) {
        LocalDate today = LocalDate.now();
        LocalDate firstDay = today.withDayOfMonth(1);
        int daysInMonth = today.lengthOfMonth();
        String firstStr = firstDay.toString();
        String lastStr  = today.withDayOfMonth(daysInMonth).toString();

        Map<String, List<Map<String, Object>>> byDate = new TreeMap<>();
        for (Map<String, Object> t : list) {
            if ("Cancel".equals(t.get("stage"))) continue;
            String closedAt = str(t, "closedAt");
            boolean isCompleted = "Completed".equals(t.get("stage"));
            // 已完成工单用实际完成日期，其他用排期日期
            String d = (isCompleted && !closedAt.isBlank())
                    ? closedAt.substring(0, 10)
                    : str(t, "scheduleDate");
            if (d == null || d.isBlank() || d.compareTo(firstStr) < 0 || d.compareTo(lastStr) > 0) continue;
            byDate.computeIfAbsent(d, k -> new ArrayList<>()).add(t);
        }

        List<Map<String, Object>> calendar = new ArrayList<>();
        for (int i = 0; i < daysInMonth; i++) {
            LocalDate date = firstDay.plusDays(i);
            String dateStr = date.toString();
            List<Map<String, Object>> dayTickets = byDate.getOrDefault(dateStr, List.of());
            List<Map<String, Object>> items = dayTickets.stream().map(t -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", t.get("id"));
                m.put("no", t.get("no"));
                m.put("title", t.get("title"));
                m.put("projectName", t.get("projectName"));
                m.put("stage", t.get("stage"));
                m.put("risk", t.get("risk"));
                m.put("isSa", t.get("isSa"));
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> apps = (List<Map<String, Object>>) t.get("apps");
                m.put("apps", apps.stream().map(a -> a.get("appCode")).collect(Collectors.toList()));
                return m;
            }).collect(Collectors.toList());

            Map<String, Object> day = new LinkedHashMap<>();
            day.put("date", dateStr);
            day.put("tickets", items);
            calendar.add(day);
        }
        return calendar;
    }

    private List<Map<String, Object>> buildActivityFeed(List<Map<String, Object>> acts) {
        Map<String, String> actionLabel = Map.of(
                "submit", "提交推进",
                "update", "更新信息"
        );
        Map<String, String> stageLabel = Map.of(
                "Draft", "草稿",
                "PackPrepare", "打包准备",
                "CompanySimu", "公司仿真",
                "CompanySimuTest", "公司仿真测试",
                "SiteSimu", "现场仿真",
                "SiteProd", "现场生产部署",
                "Completed", "已完成"
        );
        return acts.stream().map(a -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("ticketId", a.get("sys_upgrade_ticket_id"));
            m.put("no", a.get("no"));
            m.put("title", a.get("title"));
            m.put("projectName", a.get("project_name"));
            m.put("stage", stageLabel.getOrDefault(str(a, "stage"), str(a, "stage")));
            m.put("action", actionLabel.getOrDefault(str(a, "action"), str(a, "action")));
            m.put("actionDateStr", a.get("action_date_str"));
            m.put("actionTs", a.get("action_date"));
            return m;
        }).collect(Collectors.toList());
    }

    private List<Map<String, Object>> buildAppSuccessRate(List<Map<String, Object>> list) {
        // 统计各软件：完成数 and 成功数
        Map<String, long[]> stat = new LinkedHashMap<>(); // [completed, success]
        for (Map<String, Object> t : list) {
            if (!"Completed".equals(t.get("stage"))) continue;
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> apps = (List<Map<String, Object>>) t.get("apps");
            boolean success = "SUCCESS".equals(t.get("deployResult"))
                    && "SUCCESS".equals(t.get("businessResult"));
            for (Map<String, Object> app : apps) {
                String code = (String) app.get("appCode");
                stat.computeIfAbsent(code, k -> new long[2]);
                stat.get(code)[0]++;
                if (success) stat.get(code)[1]++;
            }
        }
        return stat.entrySet().stream()
                .filter(e -> e.getValue()[0] >= 3) // 至少3次才有统计意义
                .sorted((a, b) -> Long.compare(b.getValue()[0], a.getValue()[0]))
                .limit(8)
                .map(e -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("appCode", e.getKey());
                    m.put("completed", e.getValue()[0]);
                    m.put("success", e.getValue()[1]);
                    long pct = e.getValue()[0] > 0 ? e.getValue()[1] * 100 / e.getValue()[0] : 0;
                    m.put("successRate", pct);
                    return m;
                }).collect(Collectors.toList());
    }

    private String str(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v == null ? "" : v.toString();
    }
}
