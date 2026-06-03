package com.geekplus.ticket.service;

import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class ReportService {

    private final SQLiteRepository sqliteRepo;
    private final ClassificationEngine engine;

    private static final DateTimeFormatter MON_FMT = DateTimeFormatter.ofPattern("yyyy-MM");

    // ── Public API ────────────────────────────────────────────────────────

    /**
     * 主入口：计算统计数据并调 LLM 生成叙述性分析，返回完整报告 Map。
     */
    public Map<String, Object> buildReport(String projectKeyword, String startMon, String endMon, String type) throws Exception {
        return buildReport(projectKeyword, startMon, endMon, type, null, null);
    }

    public Map<String, Object> buildReport(String projectKeyword, String startMon, String endMon, String type,
                                           String startDate, String endDate) throws Exception {
        // 1. 生成查询月份列表（区间内所有月 + 去年同期月用于同比）
        List<String> months = expandMonths(startMon, endMon);
        List<String> yoyMonths = months.stream()
            .map(m -> shiftYear(m, -1))
            .collect(Collectors.toList());

        // 判定是否为整月范围：未传日期 → 必为整月；传了日期 → 必须 startDate=1号 且 endDate=该月最后一天
        boolean isFullMonths = isFullMonthRange(startDate, endDate);

        // 2. 拉取数据：主区间按具体日期过滤（若有），YoY 仅在整月模式下才拉取
        List<Map<String, String>> tickets;
        if (startDate != null && endDate != null) {
            List<Map<String, String>> primary = sqliteRepo.getTicketsForReport(
                projectKeyword, null, startDate, endDate, type);
            // 仅整月范围下才查 YoY 数据，partial 范围下 YoY 没有可比性，跳过节省查询
            List<Map<String, String>> yoy = (isFullMonths && !yoyMonths.isEmpty())
                ? sqliteRepo.getTicketsForReport(projectKeyword, yoyMonths, null, null, type)
                : Collections.emptyList();
            tickets = new ArrayList<>(primary);
            tickets.addAll(yoy);
            log.info("Report query (date-range): project='{}', type='{}', {}->{}, fullMonths={}, primary={}, yoy={}",
                projectKeyword, type, startDate, endDate, isFullMonths, primary.size(), yoy.size());
        } else {
            Set<String> allQueryMonths = new LinkedHashSet<>(months);
            allQueryMonths.addAll(yoyMonths);
            tickets = sqliteRepo.getTicketsForReport(projectKeyword, new ArrayList<>(allQueryMonths), null, null, type);
            log.info("Report query (month): project='{}', type='{}', months={}, rows={}", projectKeyword, type, allQueryMonths, tickets.size());
        }

        // 3. 计算统计（partial 范围下，月度/季度/MoM/YoY 字段会被清空）
        Map<String, Object> stats = computeStats(tickets, months, yoyMonths, isFullMonths);

        // 4. 生成叙述
        String projectName = (String) stats.get("projectName");
        String rangeStart = startDate != null ? startDate : startMon;
        String rangeEnd   = endDate   != null ? endDate   : endMon;
        String narrative = generateNarrative(projectName != null ? projectName : projectKeyword,
            rangeStart, rangeEnd, stats, isFullMonths);
        stats.put("narrative", narrative);
        stats.put("isFullMonths", isFullMonths);
        // Use ISO-8601 UTC so frontend can format in local timezone
        stats.put("generatedAt", java.time.Instant.now().toString());
        // Expose precise date range when available
        if (startDate != null) stats.put("startDate", startDate);
        if (endDate != null)   stats.put("endDate", endDate);

        return stats;
    }

    /** 判断给定起止日期是否对齐到整月边界（startDate=1号 且 endDate=该月最后一天） */
    private static boolean isFullMonthRange(String startDate, String endDate) {
        if (startDate == null || endDate == null) return true; // 月份模式
        try {
            LocalDate s = LocalDate.parse(startDate);
            LocalDate e = LocalDate.parse(endDate);
            return s.getDayOfMonth() == 1
                && e.getDayOfMonth() == e.lengthOfMonth();
        } catch (Exception ex) {
            return false;
        }
    }

    // ── Stats Computation ─────────────────────────────────────────────────

    @SuppressWarnings("unchecked")
    private Map<String, Object> computeStats(
            List<Map<String, String>> allTickets,
            List<String> months,
            List<String> yoyMonths,
            boolean isFullMonths) {

        Set<String> monthSet = new LinkedHashSet<>(months);

        // 按月分桶（只取区间内月份的工单）
        Map<String, List<Map<String, String>>> byMon = allTickets.stream()
            .filter(t -> monthSet.contains(t.get("mon")))
            .collect(Collectors.groupingBy(t -> t.getOrDefault("mon", "")));

        // 去年同期桶
        Set<String> yoySet = new HashSet<>(yoyMonths);
        Map<String, List<Map<String, String>>> byMonYoy = allTickets.stream()
            .filter(t -> yoySet.contains(t.get("mon")))
            .collect(Collectors.groupingBy(t -> t.getOrDefault("mon", "")));

        // 推断项目名（取出现最多的）
        String projectName = allTickets.stream()
            .filter(t -> monthSet.contains(t.get("mon")))
            .collect(Collectors.groupingBy(t -> t.getOrDefault("project_name", ""), Collectors.counting()))
            .entrySet().stream()
            .max(Map.Entry.comparingByValue())
            .map(Map.Entry::getKey)
            .orElse("");

        int total = months.stream().mapToInt(m -> byMon.getOrDefault(m, List.of()).size()).sum();

        // Count success and needs-review in the date range
        long totalSuccess = allTickets.stream()
            .filter(t -> monthSet.contains(t.get("mon")))
            .filter(t -> "llm_v2".equals(t.get("method")) || "llm".equals(t.get("method")) || "keyword".equals(t.get("method")))
            .count();
        long totalNeedsReview = allTickets.stream()
            .filter(t -> monthSet.contains(t.get("mon")))
            .filter(t -> "低".equals(t.get("confidence")))
            .count();

        // 月度总量
        Map<String, Integer> monthlyTotals = new LinkedHashMap<>();
        for (String m : months) monthlyTotals.put(m, byMon.getOrDefault(m, List.of()).size());

        // 月环比
        Map<String, String> monthlyMoM = new LinkedHashMap<>();
        for (int i = 1; i < months.size(); i++) {
            int prev = monthlyTotals.getOrDefault(months.get(i - 1), 0);
            int cur  = monthlyTotals.getOrDefault(months.get(i), 0);
            monthlyMoM.put(months.get(i), formatGrowth(prev, cur));
        }

        // 同比（YoY）
        Map<String, String> monthlyYoY = new LinkedHashMap<>();
        for (int i = 0; i < months.size(); i++) {
            String yoyMon = yoyMonths.get(i);
            int prev = byMonYoy.getOrDefault(yoyMon, List.of()).size();
            int cur  = monthlyTotals.getOrDefault(months.get(i), 0);
            monthlyYoY.put(months.get(i), prev == 0 ? "N/A" : formatGrowth(prev, cur));
        }

        // 季度汇总
        Map<String, Integer> quarterlyTotals = new LinkedHashMap<>();
        for (String m : months) {
            String q = toQuarter(m);
            quarterlyTotals.merge(q, monthlyTotals.getOrDefault(m, 0), Integer::sum);
        }
        Map<String, String> quarterlyMoM = new LinkedHashMap<>();
        List<String> quarters = new ArrayList<>(quarterlyTotals.keySet());
        for (int i = 1; i < quarters.size(); i++) {
            int prev = quarterlyTotals.getOrDefault(quarters.get(i - 1), 0);
            int cur  = quarterlyTotals.getOrDefault(quarters.get(i), 0);
            quarterlyMoM.put(quarters.get(i), formatGrowth(prev, cur));
        }
        // 第一个季度与去年同季对比
        if (!quarters.isEmpty()) {
            String firstQ = quarters.get(0);
            int curQ = quarterlyTotals.getOrDefault(firstQ, 0);
            // 去年同季月份
            String[] parts = firstQ.split("-Q");
            int qNum = Integer.parseInt(parts[1]);
            int year = Integer.parseInt(parts[0]);
            List<String> prevYearQMons = yoyMonths.stream()
                .filter(m -> toQuarter(m).equals((year - 1) + "-Q" + qNum))
                .collect(Collectors.toList());
            int prevQ = prevYearQMons.stream()
                .mapToInt(m -> byMonYoy.getOrDefault(m, List.of()).size()).sum();
            quarterlyMoM.put(firstQ + "(同比)", prevQ == 0 ? "N/A" : formatGrowth(prevQ, curQ));
        }

        // 分类明细（按 main，去掉空/null）
        Map<String, Map<String, Long>> catByMon = new LinkedHashMap<>();
        for (String m : months) {
            Map<String, Long> cnt = byMon.getOrDefault(m, List.of()).stream()
                .filter(t -> t.get("main") != null && !t.get("main").isBlank())
                .collect(Collectors.groupingBy(t -> t.get("main"), Collectors.counting()));
            catByMon.put(m, cnt);
        }
        // 汇总所有出现过的分类
        Set<String> allCats = catByMon.values().stream()
            .flatMap(m -> m.keySet().stream())
            .collect(Collectors.toCollection(LinkedHashSet::new));

        List<Map<String, Object>> categoryBreakdown = new ArrayList<>();
        for (String cat : allCats) {
            long catTotal = 0;
            Map<String, Integer> monthly = new LinkedHashMap<>();
            for (String m : months) {
                int cnt = catByMon.get(m).getOrDefault(cat, 0L).intValue();
                monthly.put(m, cnt);
                catTotal += cnt;
            }
            Map<String, String> momTrend = new LinkedHashMap<>();
            for (int i = 1; i < months.size(); i++) {
                int prev = monthly.getOrDefault(months.get(i - 1), 0);
                int cur  = monthly.getOrDefault(months.get(i), 0);
                momTrend.put(months.get(i), formatGrowth(prev, cur));
            }
            // YoY for category
            Map<String, String> yoyTrend = new LinkedHashMap<>();
            for (int i = 0; i < months.size(); i++) {
                String yoyMon = yoyMonths.get(i);
                long prevCnt = byMonYoy.getOrDefault(yoyMon, List.of()).stream()
                    .filter(t -> cat.equals(t.get("main"))).count();
                int curCnt = monthly.getOrDefault(months.get(i), 0);
                yoyTrend.put(months.get(i), prevCnt == 0 ? "N/A" : formatGrowth((int) prevCnt, curCnt));
            }
            double pct = total == 0 ? 0 : (double) catTotal / total * 100;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("category", cat);
            item.put("monthly", monthly);
            item.put("total", catTotal);
            item.put("pct", String.format("%.1f%%", pct));
            item.put("momTrend", momTrend);
            item.put("yoyTrend", yoyTrend);
            categoryBreakdown.add(item);
        }
        // 按 total 降序
        categoryBreakdown.sort((a, b) -> Long.compare((Long) b.get("total"), (Long) a.get("total")));

        // ── 周维度统计 ────────────────────────────────────────────────
        Map<String, Integer> weeklyTotalsRaw = new LinkedHashMap<>();
        Map<String, Map<String, Integer>> catWeeklyRaw = new LinkedHashMap<>();
        for (Map<String, String> t : allTickets) {
            if (!monthSet.contains(t.get("mon"))) continue;
            String date = t.getOrDefault("created_date", "");
            String week = dateToWeek(date);
            if (week == null) continue;
            String cat = t.getOrDefault("main", "");
            if (cat.isBlank()) cat = "（未分类）";
            weeklyTotalsRaw.merge(week, 1, Integer::sum);
            catWeeklyRaw.computeIfAbsent(cat, k -> new LinkedHashMap<>()).merge(week, 1, Integer::sum);
        }
        List<String> sortedWeeks = new ArrayList<>(weeklyTotalsRaw.keySet());
        Collections.sort(sortedWeeks);
        LocalDate today = LocalDate.now();
        List<String> completeWeeks = sortedWeeks.stream().filter(weekKey -> {
            try {
                LocalDate monday = LocalDate.parse(weekKey);
                LocalDate sunday = monday.plusDays(6);
                return today.isAfter(sunday);
            } catch (Exception e) { return false; }
        }).collect(java.util.stream.Collectors.toList());
        // Show at most 4 recent complete weeks (matching TestService)
        List<String> weeks = completeWeeks.size() > 4
            ? new ArrayList<>(completeWeeks.subList(completeWeeks.size() - 4, completeWeeks.size()))
            : completeWeeks;
        Map<String, Integer> weeklyTotals = new LinkedHashMap<>();
        for (String w : weeks) weeklyTotals.put(w, weeklyTotalsRaw.getOrDefault(w, 0));
        Map<String, String> weeklyWoW = new LinkedHashMap<>();
        for (int i = 1; i < weeks.size(); i++) {
            int prev = weeklyTotals.get(weeks.get(i - 1));
            int cur  = weeklyTotals.get(weeks.get(i));
            weeklyWoW.put(weeks.get(i), formatGrowth(prev, cur));
        }
        List<Map<String, Object>> categoryWeeklyBreakdown = new ArrayList<>();
        catWeeklyRaw.entrySet().stream()
            .filter(e -> weeks.stream().anyMatch(w -> e.getValue().getOrDefault(w, 0) > 0))
            .sorted((a, b) -> {
                int sa = weeks.stream().mapToInt(w -> a.getValue().getOrDefault(w, 0)).sum();
                int sb = weeks.stream().mapToInt(w -> b.getValue().getOrDefault(w, 0)).sum();
                return Integer.compare(sb, sa);
            })
            .limit(10)
            .forEach(e -> {
                String cat = e.getKey();
                Map<String, Integer> weekly = new LinkedHashMap<>();
                for (String w : weeks) weekly.put(w, e.getValue().getOrDefault(w, 0));
                int wTotal = weekly.values().stream().mapToInt(Integer::intValue).sum();
                Map<String, String> wowTrend = new LinkedHashMap<>();
                for (int i = 1; i < weeks.size(); i++) {
                    int prev = weekly.get(weeks.get(i - 1));
                    int cur  = weekly.get(weeks.get(i));
                    wowTrend.put(weeks.get(i), formatGrowth(prev, cur));
                }
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("category", cat);
                item.put("weekly", weekly);
                item.put("total", wTotal);
                item.put("wowTrend", wowTrend);
                categoryWeeklyBreakdown.add(item);
            });

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("projectName", projectName);
        result.put("startMon", months.isEmpty() ? "" : months.get(0));
        result.put("endMon", months.isEmpty() ? "" : months.get(months.size() - 1));
        result.put("months", months);
        result.put("totalTickets", total);
        // partial 范围下，月度/季度/MoM/YoY 不做对比展示，仅保留类别合计与占比
        if (isFullMonths) {
            result.put("monthlyTotals", monthlyTotals);
            result.put("monthlyMoM", monthlyMoM);
            result.put("monthlyYoY", monthlyYoY);
            result.put("quarterlyTotals", quarterlyTotals);
            result.put("quarterlyMoM", quarterlyMoM);
            result.put("categoryBreakdown", categoryBreakdown);
        } else {
            // 类别表只保留 category/total/pct，去掉月度列与环比/同比
            List<Map<String, Object>> simplifiedCats = new ArrayList<>();
            for (Map<String, Object> c : categoryBreakdown) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("category", c.get("category"));
                item.put("total", c.get("total"));
                item.put("pct", c.get("pct"));
                simplifiedCats.add(item);
            }
            result.put("monthlyTotals", new LinkedHashMap<>());
            result.put("monthlyMoM", new LinkedHashMap<>());
            result.put("monthlyYoY", new LinkedHashMap<>());
            result.put("quarterlyTotals", new LinkedHashMap<>());
            result.put("quarterlyMoM", new LinkedHashMap<>());
            result.put("categoryBreakdown", simplifiedCats);
        }
        result.put("totalSuccess", (int) totalSuccess);
        result.put("totalNeedsReview", (int) totalNeedsReview);
        result.put("weeks", weeks);
        result.put("weeklyTotals", weeklyTotals);
        result.put("weeklyWoW", weeklyWoW);
        result.put("categoryWeeklyBreakdown", categoryWeeklyBreakdown);

        List<Map<String, String>> needsReviewTickets = allTickets.stream()
            .filter(t -> monthSet.contains(t.get("mon")))
            .filter(t -> "低".equals(t.get("confidence")))
            .collect(java.util.stream.Collectors.toList());
        result.put("needsReviewTickets", needsReviewTickets);

        return result;
    }

    // ── LLM Narrative ─────────────────────────────────────────────────────

    @SuppressWarnings("unchecked")
    private String generateNarrative(String projectName, String startMon, String endMon,
                                      Map<String, Object> stats, boolean isFullMonths) throws Exception {
        List<String> months = (List<String>) stats.get("months");
        int total = (int) stats.get("totalTickets");
        Map<String, Integer> monthlyTotals = (Map<String, Integer>) stats.get("monthlyTotals");
        Map<String, String> monthlyMoM = (Map<String, String>) stats.get("monthlyMoM");
        List<Map<String, Object>> cats = (List<Map<String, Object>>) stats.get("categoryBreakdown");
        List<String> weeks = (List<String>) stats.get("weeks");
        Map<String, Integer> weeklyTotals = (Map<String, Integer>) stats.get("weeklyTotals");
        Map<String, String> weeklyWoW = (Map<String, String>) stats.get("weeklyWoW");

        StringBuilder sb = new StringBuilder();
        sb.append("项目：").append(projectName).append("\n");
        sb.append("分析时间范围：").append(startMon).append(" ~ ").append(endMon);
        if (!isFullMonths) sb.append("（注意：所选范围非整月，未提供月度环比/同比数据）");
        sb.append("\n");
        sb.append("时间区间内工单总量：").append(total).append(" 条\n\n");

        if (isFullMonths && monthlyTotals != null && !monthlyTotals.isEmpty()) {
            sb.append("月度工单量及环比：\n");
            for (String m : months) {
                int cnt = monthlyTotals.getOrDefault(m, 0);
                String mom = monthlyMoM.getOrDefault(m, "—");
                sb.append("  ").append(m).append("：").append(cnt).append(" 条，月环比 ").append(mom).append("\n");
            }
            sb.append("\n");
        }

        // 周维度（最近 4 周）始终提供，partial 模式下让 LLM 仍可做趋势判断
        if (weeks != null && !weeks.isEmpty()) {
            sb.append("最近 ").append(weeks.size()).append(" 周工单量与周环比：\n");
            for (String w : weeks) {
                int cnt = weeklyTotals == null ? 0 : weeklyTotals.getOrDefault(w, 0);
                String wow = weeklyWoW == null ? "—" : weeklyWoW.getOrDefault(w, "—");
                sb.append("  ").append(w).append("：").append(cnt).append(" 条，周环比 ").append(wow).append("\n");
            }
            sb.append("\n");
        }

        sb.append("Top 5 主类别");
        sb.append(isFullMonths ? "（含月度明细）" : "（合计与占比）");
        sb.append("：\n");
        int limit = Math.min(5, cats.size());
        for (int i = 0; i < limit; i++) {
            Map<String, Object> c = cats.get(i);
            sb.append("  ").append(i + 1).append(". ").append(c.get("category"))
              .append("：合计 ").append(c.get("total")).append(" 条（占比 ").append(c.get("pct")).append("）\n");
            if (isFullMonths) {
                Map<String, Integer> monthly = (Map<String, Integer>) c.get("monthly");
                Map<String, String> mom = (Map<String, String>) c.get("momTrend");
                if (monthly != null) {
                    for (String m : months) {
                        sb.append("     ").append(m).append("：").append(monthly.getOrDefault(m, 0)).append(" 条");
                        String t = mom == null ? null : mom.get(m);
                        if (t != null) sb.append("（月环比 ").append(t).append("）");
                        sb.append("\n");
                    }
                }
            }
        }

        String system;
        if (isFullMonths) {
            system = """
                你是仓储自动化系统数据分析专家。
                根据提供的工单统计数据，用简洁专业的中文生成项目分析报告。
                要有具体数字支撑，避免空洞泛言。
                请输出以下四段，每段用【标题】开头，段间空一行：
                【执行摘要】整体工单量情况、主要发现（2-3句）
                【重点问题分析】最突出的2-3个问题类别，用具体数字说明为何突出
                【趋势洞察】明显上升或下降的类别，以及是否有规律性（季节性/项目阶段等）
                【改善建议】针对高频问题的1-2条具体可操作建议
                """;
        } else {
            system = """
                你是仓储自动化系统数据分析专家。
                根据提供的工单统计数据，用简洁专业的中文生成项目分析报告。
                注意：本次时间范围非整月，未提供月度环比/同比数据，请勿编造任何月度环比、月度同比、季度同比的具体百分比；趋势分析仅可基于"最近 N 周工单量与周环比"。
                要有具体数字支撑，避免空洞泛言。
                请输出以下四段，每段用【标题】开头，段间空一行：
                【执行摘要】整体工单量情况、主要发现（2-3句）
                【重点问题分析】最突出的2-3个问题类别，用具体数字说明为何突出
                【趋势洞察】基于最近几周的周环比说明走势（如周数据不足，可写"周数据不足，无法判断短期趋势"）
                【改善建议】针对高频问题的1-2条具体可操作建议
                """;
        }

        return engine.chatCompletion(system, sb.toString(), 2000);
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    /** 生成 startMon ~ endMon 之间所有月份（含两端），格式 yyyy-MM */
    public static List<String> expandMonths(String startMon, String endMon) {
        List<String> list = new ArrayList<>();
        YearMonth s = YearMonth.parse(startMon, MON_FMT);
        YearMonth e = YearMonth.parse(endMon, MON_FMT);
        while (!s.isAfter(e)) {
            list.add(s.format(MON_FMT));
            s = s.plusMonths(1);
        }
        return list;
    }

    /** 将月份字符串向前/后移动 N 年 */
    private static String shiftYear(String mon, int years) {
        YearMonth ym = YearMonth.parse(mon, MON_FMT);
        return ym.plusYears(years).format(MON_FMT);
    }

    /** 将月份转为自然季度字符串，如 "2026-01" → "2026-Q1" */
    public static String toQuarter(String mon) {
        YearMonth ym = YearMonth.parse(mon, MON_FMT);
        int q = (ym.getMonthValue() - 1) / 3 + 1;
        return ym.getYear() + "-Q" + q;
    }

    /** 格式化增长率：前期为0时返回 "N/A"，否则返回带 ▲/▼ 的百分比字符串 */
    private static String formatGrowth(int prev, int cur) {
        if (prev == 0) return cur == 0 ? "0.0%" : "N/A";
        double pct = (double) (cur - prev) / prev * 100;
        String sign = pct >= 0 ? "▲+" : "▼";
        return sign + String.format("%.1f%%", pct);
    }

    /** 将日期字符串转为所在周的周一日期字符串（ISO yyyy-MM-dd），用于周维度聚合 */
    private static String dateToWeek(String date) {
        if (date == null || date.length() < 10) return null;
        try {
            LocalDate d = LocalDate.parse(date.substring(0, 10));
            LocalDate monday = d.with(DayOfWeek.MONDAY);
            return monday.toString();
        } catch (Exception e) {
            return null;
        }
    }
}
