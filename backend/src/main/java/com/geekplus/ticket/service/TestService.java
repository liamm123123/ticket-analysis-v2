package com.geekplus.ticket.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.model.TicketClassification;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class TestService {

    private static final String TASK_ID = "test";
    private static final int BATCH_SIZE = 50;
    private static final int CONCURRENCY = 5;  // 并发 worker 数

    // 测试目标筛选条件
    private static final String TARGET_PROJECT_KEYWORD = "合肥联合利华一期F2C-四向车";
    private static final List<String> TARGET_MONTHS = List.of("2026-02", "2026-03");
    private static final String TARGET_PRODUCT_LINE = "X";

    private final SQLiteRepository sqliteRepo;
    private final ClassificationEngine engine;
    private final ObjectMapper mapper = new ObjectMapper();

    // ── Progress & State ─────────────────────────────────────────────────

    public record TestProgress(String status, int current, int total, String message) {
        public static final TestProgress IDLE = new TestProgress("idle", 0, 0, "");
    }

    private volatile TestProgress progress = TestProgress.IDLE;
    private volatile boolean running = false;
    private volatile AtomicBoolean cancelFlag = new AtomicBoolean(false);

    // results: { results: [...], promptDelta: {...}, parseErrors: [...] }
    private volatile Map<String, Object> resultStore = null;

    public TestProgress getProgress() { return progress; }
    public boolean isRunning() { return running; }
    public Map<String, Object> getResults() { return resultStore; }

    public void cancel() {
        cancelFlag.set(true);
    }

    // ── Saved Results ─────────────────────────────────────────────────────

    public Map<String, Object> getSavedResults() {
        String projectKey = TARGET_PROJECT_KEYWORD + "_" + String.join("~", TARGET_MONTHS) + "_" + TARGET_PRODUCT_LINE;
        return sqliteRepo.getLatestTestResult(projectKey).map(row -> {
            try {
                Map<String, Object> store = new LinkedHashMap<>();
                store.put("results", mapper.readValue(row.get("results_json"),
                    new TypeReference<List<Map<String, Object>>>() {}));
                store.put("promptDelta", mapper.readValue(row.get("skill_delta_json"),
                    new TypeReference<Map<String, Object>>() {}));
                store.put("parseErrors", mapper.readValue(row.get("parse_errors_json"),
                    new TypeReference<List<String>>() {}));
                store.put("runAt", row.get("run_at"));
                return store;
            } catch (Exception e) {
                log.warn("Failed to deserialize saved results: {}", e.getMessage());
                return (Map<String, Object>) null;
            }
        }).orElse(null);
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> getSavedReport() {
        String projectKey = TARGET_PROJECT_KEYWORD + "_" + String.join("~", TARGET_MONTHS) + "_" + TARGET_PRODUCT_LINE;
        return sqliteRepo.getLatestTestReport(projectKey).map(json -> {
            try {
                return (Map<String, Object>) mapper.readValue(json, new TypeReference<Map<String, Object>>() {});
            } catch (Exception e) {
                log.warn("Failed to deserialize saved report: {}", e.getMessage());
                return (Map<String, Object>) null;
            }
        }).orElse(null);
    }

    // ── Report Generation ─────────────────────────────────────────────────

    /**
     * 基于已保存的测试分类结果，生成统计描述报告（含 LLM 叙述）。
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> generateTestReport() throws Exception {
        Map<String, Object> saved = getSavedResults();
        if (saved == null) {
            Map<String, Object> current = resultStore;
            if (current == null) throw new IllegalStateException("暂无测试结果，请先运行测试分析");
            saved = current;
        }
        List<Map<String, Object>> results = (List<Map<String, Object>>) saved.get("results");
        if (results == null || results.isEmpty()) throw new IllegalStateException("结果为空");

        // ── 1. 统计 ──────────────────────────────────────────────────────
        List<String> months = TARGET_MONTHS;

        // 月度总量
        Map<String, Integer> monthlyTotals = new LinkedHashMap<>();
        for (String m : months) monthlyTotals.put(m, 0);
        // 分类 × 月度
        Map<String, Map<String, Integer>> catMonthly = new LinkedHashMap<>();

        for (Map<String, Object> r : results) {
            String mon = String.valueOf(r.getOrDefault("mon", ""));
            String cat = String.valueOf(r.getOrDefault("main_category", ""));
            if (cat.isBlank() || cat.equals("解析失败") || cat.equals("未返回")) cat = "（未分类）";
            if (months.contains(mon)) {
                monthlyTotals.merge(mon, 1, Integer::sum);
            }
            catMonthly.computeIfAbsent(cat, k -> new LinkedHashMap<>()).merge(mon, 1, Integer::sum);
        }

        int totalTickets = results.size();

        // 月环比
        Map<String, String> monthlyMoM = new LinkedHashMap<>();
        for (int i = 1; i < months.size(); i++) {
            int prev = monthlyTotals.getOrDefault(months.get(i - 1), 0);
            int cur  = monthlyTotals.getOrDefault(months.get(i), 0);
            monthlyMoM.put(months.get(i), formatGrowth(prev, cur));
        }

        // 分类明细（按总量降序）
        List<Map<String, Object>> categoryBreakdown = new ArrayList<>();
        catMonthly.entrySet().stream()
            .sorted((a, b) -> {
                int sa = a.getValue().values().stream().mapToInt(Integer::intValue).sum();
                int sb = b.getValue().values().stream().mapToInt(Integer::intValue).sum();
                return Integer.compare(sb, sa);
            })
            .forEach(e -> {
                String cat = e.getKey();
                Map<String, Integer> monthly = e.getValue();
                int total = monthly.values().stream().mapToInt(Integer::intValue).sum();
                String pct = totalTickets > 0 ? String.format("%.1f%%", 100.0 * total / totalTickets) : "0%";
                Map<String, String> momTrend = new LinkedHashMap<>();
                for (int i = 1; i < months.size(); i++) {
                    int prev = monthly.getOrDefault(months.get(i - 1), 0);
                    int cur  = monthly.getOrDefault(months.get(i), 0);
                    momTrend.put(months.get(i), formatGrowth(prev, cur));
                }
                // 补全月份为 0
                for (String m : months) monthly.putIfAbsent(m, 0);
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("category", cat);
                item.put("monthly", monthly);
                item.put("total", total);
                item.put("pct", pct);
                item.put("momTrend", momTrend);
                categoryBreakdown.add(item);
            });

        // ── 2. 周维度统计 ────────────────────────────────────────────────
        Map<String, Integer> weeklyTotalsRaw = new LinkedHashMap<>();
        Map<String, Map<String, Integer>> catWeeklyRaw = new LinkedHashMap<>();

        for (Map<String, Object> r : results) {
            String date = String.valueOf(r.getOrDefault("createdDate", ""));
            String week = dateToWeek(date);
            if (week == null) continue;
            String cat = String.valueOf(r.getOrDefault("main_category", ""));
            if (cat.isBlank() || cat.equals("解析失败") || cat.equals("未返回")) cat = "（未分类）";
            weeklyTotalsRaw.merge(week, 1, Integer::sum);
            catWeeklyRaw.computeIfAbsent(cat, k -> new LinkedHashMap<>()).merge(week, 1, Integer::sum);
        }

        List<String> sortedWeeks = new ArrayList<>(weeklyTotalsRaw.keySet());
        Collections.sort(sortedWeeks);

        // 过滤：只保留整周（该周周日已过），再取最近 4 周
        LocalDate today = LocalDate.now();
        List<String> completeWeeks = sortedWeeks.stream().filter(weekKey -> {
            try {
                LocalDate monday = LocalDate.parse(weekKey);
                LocalDate sunday = monday.plusDays(6);
                return today.isAfter(sunday); // 整周：周日已过
            } catch (Exception e) {
                return false;
            }
        }).collect(Collectors.toList());
        // 只保留最近 4 周，用新变量保证 lambda 可引用
        List<String> filteredWeeks = completeWeeks.size() > 4
            ? new ArrayList<>(completeWeeks.subList(completeWeeks.size() - 4, completeWeeks.size()))
            : completeWeeks;
        final List<String> weeks4 = filteredWeeks;

        Map<String, Integer> weeklyTotals = new LinkedHashMap<>();
        for (String w : weeks4) weeklyTotals.put(w, weeklyTotalsRaw.getOrDefault(w, 0));

        // 周环比（所有相邻周对都计算，前端只展示最后一对）
        Map<String, String> weeklyWoW = new LinkedHashMap<>();
        for (int i = 1; i < weeks4.size(); i++) {
            int prev = weeklyTotals.get(weeks4.get(i - 1));
            int cur  = weeklyTotals.get(weeks4.get(i));
            weeklyWoW.put(weeks4.get(i), formatGrowth(prev, cur));
        }

        // 各分类周维度明细（Top 8）
        List<Map<String, Object>> categoryWeeklyBreakdown = new ArrayList<>();
        catWeeklyRaw.entrySet().stream()
            .sorted((a, b) -> {
                int sa = a.getValue().values().stream().mapToInt(Integer::intValue).sum();
                int sb = b.getValue().values().stream().mapToInt(Integer::intValue).sum();
                return Integer.compare(sb, sa);
            })
            .forEach(e -> {
                Map<String, Integer> weekly = new LinkedHashMap<>();
                for (String w : weeks4) weekly.put(w, e.getValue().getOrDefault(w, 0));
                int total2 = weekly.values().stream().mapToInt(Integer::intValue).sum();
                Map<String, String> wowTrend = new LinkedHashMap<>();
                for (int i = 1; i < weeks4.size(); i++) {
                    int prev = weekly.get(weeks4.get(i - 1));
                    int cur  = weekly.get(weeks4.get(i));
                    wowTrend.put(weeks4.get(i), formatGrowth(prev, cur));
                }
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("category", e.getKey());
                item.put("weekly", weekly);
                item.put("total", total2);
                item.put("wowTrend", wowTrend);
                categoryWeeklyBreakdown.add(item);
            });

        // ── 3. LLM 叙述 ──────────────────────────────────────────────────
        String narrative = generateReportNarrative(monthlyTotals, monthlyMoM, categoryBreakdown,
                totalTickets, weeklyTotals, weeklyWoW);

        // ── 4. 组装结果 ──────────────────────────────────────────────────
        String now = java.time.LocalDateTime.now()
            .format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));

        Map<String, Object> report = new LinkedHashMap<>();
        report.put("projectName", TARGET_PROJECT_KEYWORD);
        report.put("months", months);
        report.put("totalTickets", totalTickets);
        report.put("monthlyTotals", monthlyTotals);
        report.put("monthlyMoM", monthlyMoM);
        report.put("categoryBreakdown", categoryBreakdown);
        report.put("weeks", weeks4);
        report.put("weeklyTotals", weeklyTotals);
        report.put("weeklyWoW", weeklyWoW);
        report.put("categoryWeeklyBreakdown", categoryWeeklyBreakdown);
        report.put("narrative", narrative);
        report.put("generatedAt", now);

        // 持久化报告
        try {
            String projectKey = TARGET_PROJECT_KEYWORD + "_" + String.join("~", TARGET_MONTHS) + "_" + TARGET_PRODUCT_LINE;
            sqliteRepo.saveTestReport(projectKey, mapper.writeValueAsString(report));
        } catch (Exception e) {
            log.warn("Failed to persist test report: {}", e.getMessage());
        }

        return report;
    }

    private String generateReportNarrative(
            Map<String, Integer> monthlyTotals,
            Map<String, String> monthlyMoM,
            List<Map<String, Object>> categoryBreakdown,
            int totalTickets,
            Map<String, Integer> weeklyTotals,
            Map<String, String> weeklyWoW) throws Exception {

        StringBuilder sb = new StringBuilder();
        sb.append("项目：").append(TARGET_PROJECT_KEYWORD).append("\n");
        sb.append("时间范围：").append(String.join(" ~ ", TARGET_MONTHS)).append("\n");
        sb.append("总工单数：").append(totalTickets).append("\n\n");
        sb.append("月度总量：\n");
        for (var e : monthlyTotals.entrySet()) {
            String mom = monthlyMoM.getOrDefault(e.getKey(), "—");
            sb.append("  ").append(e.getKey()).append(": ").append(e.getValue())
              .append("  月环比: ").append(mom).append("\n");
        }
        if (!weeklyTotals.isEmpty()) {
            sb.append("\n周维度总量：\n");
            for (var e : weeklyTotals.entrySet()) {
                String wow = weeklyWoW.getOrDefault(e.getKey(), "—");
                sb.append("  ").append(e.getKey()).append(": ").append(e.getValue())
                  .append("  周环比: ").append(wow).append("\n");
            }
        }
        sb.append("\nTop分类明细：\n");
        int top = Math.min(8, categoryBreakdown.size());
        for (int i = 0; i < top; i++) {
            @SuppressWarnings("unchecked")
            Map<String, Object> c = categoryBreakdown.get(i);
            @SuppressWarnings("unchecked")
            Map<String, Integer> monthly = (Map<String, Integer>) c.get("monthly");
            @SuppressWarnings("unchecked")
            Map<String, String> momTrend = (Map<String, String>) c.get("momTrend");
            sb.append("  ").append(c.get("category")).append(": 共").append(c.get("total")).append("条, ").append(c.get("pct")).append(" | ");
            for (String m : TARGET_MONTHS) {
                sb.append(m).append(":").append(monthly.getOrDefault(m, 0)).append(" ");
            }
            momTrend.values().forEach(v -> sb.append("环比").append(v).append(" "));
            sb.append("\n");
        }

        String system = "你是仓储自动化系统数据分析专家，根据工单统计数据用简洁专业的中文生成分析报告，" +
                        "要有数字支撑，避免空洞泛言。报告分四段，每段以【标题】开头，标题依次为：" +
                        "执行摘要、主要问题分析、趋势洞察（含月度和周度波动分析）、改善建议。";
        String user  = "请根据以下工单统计数据生成分析报告：\n\n" + sb;

        return engine.chatCompletion(system, user, 2500);
    }

    private static String dateToWeek(String date) {
        if (date == null || date.length() < 10) return null;
        try {
            LocalDate d = LocalDate.parse(date.substring(0, 10));
            // 找该日期所在自然周的周一（ISO：周一为起始）
            LocalDate monday = d.with(DayOfWeek.MONDAY);
            return monday.toString(); // YYYY-MM-DD
        } catch (Exception e) {
            return null;
        }
    }

    private static String formatGrowth(int prev, int cur) {
        if (prev == 0) return cur == 0 ? "—" : "N/A";
        double pct = 100.0 * (cur - prev) / prev;
        return (pct >= 0 ? "▲+" : "▼") + String.format("%.1f%%", Math.abs(pct));
    }

    // ── Trigger ───────────────────────────────────────────────────────────

    /**
     * 启动后台分析线程。已在跑时返回 false。
     */
    public boolean triggerTest() {
        if (running) return false;
        cancelFlag = new AtomicBoolean(false);
        running = true;
        resultStore = null;
        progress = new TestProgress("running", 0, 0, "初始化...");

        new Thread(() -> {
            try {
                runTest(p -> progress = p);
            } catch (Exception e) {
                log.error("Test analysis failed: {}", e.getMessage(), e);
                progress = new TestProgress("error", 0, 0, "错误：" + e.getMessage());
            } finally {
                running = false;
            }
        }, "test-analysis-thread").start();

        return true;
    }

    // ── Core Logic ────────────────────────────────────────────────────────

    private void runTest(Consumer<TestProgress> cb) {
        // 1. 按条件筛选工单
        String monthsDesc = String.join("、", TARGET_MONTHS);
        cb.accept(new TestProgress("running", 0, 0,
            "筛选工单：" + TARGET_PROJECT_KEYWORD + " · " + monthsDesc + " · " + TARGET_PRODUCT_LINE + " 系列..."));
        List<TicketClassification> sampled = sqliteRepo.getTicketsByProjectMonthsProductLine(
            TARGET_PROJECT_KEYWORD, TARGET_MONTHS, TARGET_PRODUCT_LINE);
        int total = sampled.size();
        if (total == 0) {
            cb.accept(new TestProgress("error", 0, 0,
                "未找到符合条件的工单：项目含「" + TARGET_PROJECT_KEYWORD + "」· " + monthsDesc + " · " + TARGET_PRODUCT_LINE + " 系列"));
            return;
        }

        int totalBatches = (int) Math.ceil((double) total / BATCH_SIZE);
        List<Map<String, Object>> allResults = new ArrayList<>();
        List<Map<String, Object>> allTermMappings = new ArrayList<>();
        List<Map<String, Object>> allScenarios = new ArrayList<>();
        List<Map<String, Object>> allSystemRelations = new ArrayList<>();
        List<Map<String, Object>> allCorrections = new ArrayList<>();
        List<String> parseErrors = new ArrayList<>();

        // 2. 并发调用 LLM（CONCURRENCY 个 worker 同时跑）
        ExecutorService pool = Executors.newFixedThreadPool(CONCURRENCY);
        AtomicInteger completed = new AtomicInteger(0);

        // 预先构建所有批次的 Map 列表
        List<List<Map<String, Object>>> allBatchMaps = new ArrayList<>();
        for (int i = 0; i < totalBatches; i++) {
            int from = i * BATCH_SIZE;
            int to = Math.min(from + BATCH_SIZE, total);
            List<Map<String, Object>> batchMaps = new ArrayList<>();
            for (TicketClassification tc : sampled.subList(from, to)) {
                Map<String, Object> m = new HashMap<>();
                m.put("no", tc.getNo());
                m.put("title", tc.getTitle() != null ? tc.getTitle() : "");
                m.put("caseAnalysis", tc.getCaseAnalysis() != null ? tc.getCaseAnalysis() : "");
                m.put("resolveMethod", tc.getResolveMethod() != null ? tc.getResolveMethod() : "");
                m.put("productLine", tc.getProductLine() != null ? tc.getProductLine() : "");
                m.put("existingMain", tc.getMain() != null ? tc.getMain() : "");
                m.put("existingMethod", tc.getMethod() != null ? tc.getMethod() : "");
                m.put("existingSub", tc.getSub() != null ? tc.getSub() : "");
                m.put("projectName", tc.getProjectName() != null ? tc.getProjectName() : "");
                m.put("ticketId", tc.getTicketId() != null ? tc.getTicketId() : "");
                m.put("mon", tc.getMon() != null ? tc.getMon() : "");
                m.put("createdDate", tc.getCreatedDate() != null ? tc.getCreatedDate() : "");
                batchMaps.add(m);
            }
            allBatchMaps.add(batchMaps);
        }

        // 提交所有批次任务
        record BatchResult(List<Map<String, Object>> results, List<Map<String, Object>> termMappings,
                           List<Map<String, Object>> scenarios, List<Map<String, Object>> systemRelations,
                           List<Map<String, Object>> corrections, List<String> errors) {}

        List<Future<BatchResult>> futures = new ArrayList<>();
        for (int batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
            final int idx = batchIdx;
            final List<Map<String, Object>> batchMaps = allBatchMaps.get(idx);
            futures.add(pool.submit(() -> {
                List<Map<String, Object>> bResults = new ArrayList<>();
                List<Map<String, Object>> bTerms = new ArrayList<>();
                List<Map<String, Object>> bScenarios = new ArrayList<>();
                List<Map<String, Object>> bRelations = new ArrayList<>();
                List<Map<String, Object>> bCorrections = new ArrayList<>();
                List<String> bErrors = new ArrayList<>();

                if (!cancelFlag.get()) {
                    try {
                        String rawText = engine.llmClassifyV2Batch(batchMaps);
                        parseBatchResponse(rawText, batchMaps, bResults, bTerms, bScenarios, bRelations, bCorrections, bErrors);
                    } catch (Exception e) {
                        log.warn("Batch {} LLM error: {}", idx + 1, e.getMessage());
                        bErrors.add("批次 " + (idx + 1) + " 失败：" + e.getMessage());
                        for (Map<String, Object> t : batchMaps) {
                            Map<String, Object> r = new HashMap<>(t);
                            r.put("ticket_no", t.get("no"));
                            r.put("standardized_desc", "");
                            r.put("main_category", "解析失败");
                            r.put("sub_category", "");
                            r.put("affected_systems", List.of());
                            r.put("product_line", t.get("productLine"));
                            r.put("business_scenario", "");
                            r.put("device_type", null);
                            r.put("priority_suggestion", "");
                            r.put("confidence", "低");
                            r.put("needs_review", true);
                            r.put("review_reason", "LLM 调用失败");
                            r.put("accuracy_score", 0.0);
                            bResults.add(r);
                        }
                    }
                }

                int done = completed.incrementAndGet();
                cb.accept(new TestProgress("running", done, totalBatches,
                    "LLM 分类 " + done + "/" + totalBatches + " 批（共 " + total + " 条）"));
                return new BatchResult(bResults, bTerms, bScenarios, bRelations, bCorrections, bErrors);
            }));
        }

        pool.shutdown();

        // 等待所有任务完成，收集结果
        for (Future<BatchResult> f : futures) {
            try {
                BatchResult br = f.get();
                allResults.addAll(br.results());
                allTermMappings.addAll(br.termMappings());
                allScenarios.addAll(br.scenarios());
                allSystemRelations.addAll(br.systemRelations());
                allCorrections.addAll(br.corrections());
                parseErrors.addAll(br.errors());
            } catch (Exception e) {
                log.error("Future.get() error: {}", e.getMessage());
            }
        }

        if (cancelFlag.get()) {
            cb.accept(new TestProgress("cancelled", totalBatches, totalBatches, "已取消"));
            return;
        }
        Map<String, Object> promptDelta = new LinkedHashMap<>();
        promptDelta.put("new_term_mappings", allTermMappings);
        promptDelta.put("new_scenarios", allScenarios);
        promptDelta.put("new_system_relations", allSystemRelations);
        promptDelta.put("classification_corrections", allCorrections);

        Map<String, Object> store = new LinkedHashMap<>();
        store.put("results", allResults);
        store.put("promptDelta", promptDelta);
        store.put("parseErrors", parseErrors);
        resultStore = store;

        // 持久化结果
        try {
            String projectKey = TARGET_PROJECT_KEYWORD + "_" + String.join("~", TARGET_MONTHS) + "_" + TARGET_PRODUCT_LINE;
            sqliteRepo.saveTestResult(projectKey,
                mapper.writeValueAsString(allResults),
                mapper.writeValueAsString(promptDelta),
                mapper.writeValueAsString(parseErrors));
            log.info("Test results persisted for key: {}", projectKey);
        } catch (Exception e) {
            log.warn("Failed to persist test results: {}", e.getMessage());
        }

        cb.accept(new TestProgress("done", totalBatches, totalBatches,
            "完成！共分析 " + allResults.size() + " 条工单"));
        log.info("Test analysis done: {} results, {} parse errors", allResults.size(), parseErrors.size());
    }

    // ── Parsing ───────────────────────────────────────────────────────────

    private static final Pattern RESULTS_PATTERN =
        Pattern.compile("\\[RESULTS\\]\\s*([\\s\\S]*?)(?=\\[/RESULTS\\]|\\[SKILL_DELTA\\]|\\z)");
    private static final Pattern PROMPT_DELTA_PATTERN =
        Pattern.compile("\\[SKILL_DELTA\\]\\s*([\\s\\S]*?)(?=\\[/SKILL_DELTA\\]|\\z)");

    @SuppressWarnings("unchecked")
    private void parseBatchResponse(
            String rawText,
            List<Map<String, Object>> batchMaps,
            List<Map<String, Object>> allResults,
            List<Map<String, Object>> allTermMappings,
            List<Map<String, Object>> allScenarios,
            List<Map<String, Object>> allSystemRelations,
            List<Map<String, Object>> allCorrections,
            List<String> parseErrors) {

        // 建立工单号 → 现有分类的快速查找
        Map<String, Map<String, Object>> existingByNo = new HashMap<>();
        for (Map<String, Object> t : batchMaps) {
            existingByNo.put(String.valueOf(t.get("no")), t);
        }

        // 解析 [RESULTS]
        Matcher rm = RESULTS_PATTERN.matcher(rawText);
        if (rm.find()) {
            try {
                String resultsJson = repairJson(rm.group(1).strip());
                List<Map<String, Object>> parsed =
                    mapper.readValue(resultsJson,
                        new TypeReference<List<Map<String, Object>>>() {});
                for (Map<String, Object> item : parsed) {
                    String no = String.valueOf(item.getOrDefault("ticket_no", ""));
                    Map<String, Object> orig = existingByNo.get(no);
                    Map<String, Object> r = new LinkedHashMap<>(item);
                    if (orig != null) {
                        r.put("existingMain", orig.get("existingMain"));
                        r.put("existingSub", orig.get("existingSub"));
                        r.put("existingMethod", orig.get("existingMethod"));
                        r.put("projectName", orig.get("projectName"));
                        r.put("ticketId", orig.get("ticketId"));
                        r.put("mon", orig.get("mon"));
                        r.put("createdDate", orig.get("createdDate"));
                        r.put("accuracy_score", computeAccuracyScore(r));
                        existingByNo.remove(no); // 标记已处理
                    }
                    allResults.add(r);
                }
                // 未被 LLM 返回的工单（LLM 漏掉了）
                for (Map<String, Object> leftover : existingByNo.values()) {
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("ticket_no", leftover.get("no"));
                    r.put("standardized_desc", "");
                    r.put("main_category", "未返回");
                    r.put("sub_category", "");
                    r.put("affected_systems", List.of());
                    r.put("product_line", leftover.get("productLine"));
                    r.put("business_scenario", "");
                    r.put("device_type", null);
                    r.put("priority_suggestion", "");
                    r.put("confidence", "低");
                    r.put("needs_review", true);
                    r.put("review_reason", "LLM 未返回该工单结果");
                    r.put("existingMain", leftover.get("existingMain"));
                    r.put("existingSub", leftover.get("existingSub"));
                    r.put("existingMethod", leftover.get("existingMethod"));
                    r.put("projectName", leftover.get("projectName"));
                    r.put("mon", leftover.get("mon"));
                    r.put("createdDate", leftover.get("createdDate"));
                    r.put("accuracy_score", 0.0);
                    allResults.add(r);
                }
            } catch (Exception e) {
                log.warn("RESULTS parse error: {}", e.getMessage());
                parseErrors.add("RESULTS 解析失败：" + e.getMessage() + "\n原文片段：" +
                    rawText.substring(0, Math.min(200, rawText.length())));
            }
        } else {
            parseErrors.add("未找到 [RESULTS] 块，原文：" + rawText.substring(0, Math.min(300, rawText.length())));
        }

        // 解析 [PROMPT_DELTA]
        Matcher sm = PROMPT_DELTA_PATTERN.matcher(rawText);
        if (sm.find()) {
            try {
                Map<String, Object> delta =
                    mapper.readValue(sm.group(1).strip(),
                        new TypeReference<Map<String, Object>>() {});
                appendList(delta, "new_term_mappings", allTermMappings);
                appendList(delta, "new_scenarios", allScenarios);
                appendList(delta, "new_system_relations", allSystemRelations);
                appendList(delta, "classification_corrections", allCorrections);
            } catch (Exception e) {
                log.warn("PROMPT_DELTA parse error: {}", e.getMessage());
            }
        }
    }

    @SuppressWarnings("unchecked")
    private void appendList(Map<String, Object> delta, String key, List<Map<String, Object>> target) {
        Object val = delta.get(key);
        if (val instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> m) {
                    target.add((Map<String, Object>) m);
                }
            }
        }
    }

    /**
     * 基于 LLM 输出的 completeness_score 和 confidence 计算分类置信度评分（0~1）。
     * completeness_score 反映工单信息质量（LLM 语义评估），confidence 反映 LLM 自评把握程度。
     */
    private double computeAccuracyScore(Map<String, Object> result) {
        int cs = 0;
        Object csVal = result.get("completeness_score");
        if (csVal instanceof Number) cs = ((Number) csVal).intValue();

        double base = switch (cs) {
            case 5, 4 -> 0.90;
            case 3    -> 0.75;
            case 2    -> 0.50;
            default   -> 0.30;
        };

        double mult = switch (String.valueOf(result.getOrDefault("confidence", "低"))) {
            case "高" -> 1.00;
            case "中" -> 0.85;
            default   -> 0.65;
        };

        return Math.round(base * mult * 100.0) / 100.0;
    }

    /**
     * 修复 LLM 输出的 JSON：
     * 1. 将 Unicode 弯引号（\u201C / \u201D）替换为转义双引号
     * 2. 用状态机扫描，把字符串值内部未转义的 ASCII 双引号替换为 \"
     *    判断依据：若 " 后（跳过空白）紧跟 : , } ] \n \r 则视为闭合引号，否则视为内部引号
     */
    private String repairJson(String json) {
        // 步骤1：Unicode 弯引号 → \"
        json = json.replace("\u201C", "\\\"").replace("\u201D", "\\\"");

        // 步骤2：修复字符串值内部的裸 ASCII 双引号
        StringBuilder sb = new StringBuilder(json.length());
        boolean inString = false;

        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);

            // 处理已有的转义序列
            if (inString && c == '\\' && i + 1 < json.length()) {
                sb.append(c).append(json.charAt(++i));
                continue;
            }

            if (c == '"') {
                if (!inString) {
                    inString = true;
                    sb.append(c);
                } else {
                    // 向前看：跳过空白后的下一个字符
                    int peek = i + 1;
                    while (peek < json.length() &&
                           (json.charAt(peek) == ' ' || json.charAt(peek) == '\t')) {
                        peek++;
                    }
                    char next = peek < json.length() ? json.charAt(peek) : 0;

                    if (next == ':' || next == ',' || next == '}' || next == ']'
                            || next == '\n' || next == '\r' || next == 0) {
                        // 闭合引号
                        inString = false;
                        sb.append(c);
                    } else {
                        // 内部引号，转义
                        sb.append("\\\"");
                    }
                }
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
