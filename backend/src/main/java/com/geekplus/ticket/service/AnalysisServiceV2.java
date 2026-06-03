package com.geekplus.ticket.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.model.TicketClassification;
import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.util.TextCleaner;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class AnalysisServiceV2 {

    @Value("${llm.batch-size:15}")
    private int batchSize;

    @Value("${llm.concurrency:2}")
    private int concurrency;

    private final MySQLRepository mysqlRepo;
    private final SQLiteRepository sqliteRepo;
    private final ClassificationEngine engine;
    private final ObjectMapper mapper = new ObjectMapper();

    @Value("${analysis.start-date:2026-01-01}")
    private String analysisStartDate;

    // ── Progress ──────────────────────────────────────────────────────────

    public record AnalysisProgress(String status, int current, int total, String message) {
        public static final AnalysisProgress IDLE = new AnalysisProgress("idle", 0, 0, "");
    }

    public record AnalysisResult(int newCount, int reanalyzedCount) {
        public int total() { return newCount + reanalyzedCount; }
    }

    private record BatchResult(
        List<TicketClassification> classifications,
        Map<String, Map<String, List<Map<String, Object>>>> deltaByProject
    ) {}

    private final Map<String, AnalysisProgress> progressMap = new ConcurrentHashMap<>();
    private final Map<String, Boolean> runningMap = new ConcurrentHashMap<>();
    private final Map<String, AtomicBoolean> cancelFlags = new ConcurrentHashMap<>();

    public AnalysisProgress getProgress(String taskId) {
        return progressMap.getOrDefault(taskId, AnalysisProgress.IDLE);
    }

    public boolean isRunning(String taskId) {
        return runningMap.getOrDefault(taskId, false);
    }

    public void cancelAnalysis(String type) {
        AtomicBoolean flag = cancelFlags.get(type);
        if (flag != null) flag.set(true);
    }

    // ── Trigger ───────────────────────────────────────────────────────────

    public String triggerAnalysis(boolean sa, boolean fullReset) {
        String type = sa ? "sa_v2" : "nsa_v2";
        if (runningMap.getOrDefault(type, false)) return type;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runAnalysis(sa, fullReset, cancelFlag, p -> progressMap.put(type, p));
            } catch (Exception e) {
                log.error("V2 analysis failed: {}", e.getMessage(), e);
                progressMap.put(type, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(type, false);
            }
        }, "v2-analysis-" + type).start();

        return type;
    }

    // ── Core ──────────────────────────────────────────────────────────────

    public String triggerRetryFailed(boolean sa) {
        String type = sa ? "sa_v2" : "nsa_v2";
        if (runningMap.getOrDefault(type, false)) return type;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runRetryFailed(sa, cancelFlag, p -> progressMap.put(type, p));
            } catch (Exception e) {
                log.error("V2 retry-failed error: {}", e.getMessage(), e);
                progressMap.put(type, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(type, false);
            }
        }, "v2-retry-" + type).start();

        return type;
    }

    private void runRetryFailed(boolean sa, AtomicBoolean cancelFlag,
                                 Consumer<AnalysisProgress> cb) {
        String type = sa ? "sa_v2" : "nsa_v2";
        List<String> failedNos = sqliteRepo.getFailedTicketNosByType(type);
        if (failedNos.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "没有失败工单需要重试"));
            return;
        }

        cb.accept(new AnalysisProgress("running", 0, failedNos.size(),
            "从 MySQL 拉取 " + failedNos.size() + " 条失败工单..."));

        List<Map<String, Object>> rawTickets = sa
            ? mysqlRepo.fetchSaTicketsByNos(failedNos)
            : mysqlRepo.fetchNonSaTicketsByNos(failedNos);

        if (rawTickets.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "MySQL 中未找到对应工单"));
            return;
        }

        int total = rawTickets.size();
        int totalBatches = (int) Math.ceil((double) total / batchSize);

        List<List<Map<String, Object>>> allBatches = new ArrayList<>();
        for (int i = 0; i < total; i += batchSize) {
            List<Map<String, Object>> batch = new ArrayList<>();
            for (Map<String, Object> row : rawTickets.subList(i, Math.min(i + batchSize, total))) {
                Map<String, Object> m = new HashMap<>();
                m.put("no",            str(row, "NO"));
                m.put("title",         TextCleaner.clean(str(row, "title")));
                m.put("description",   TextCleaner.clean(str(row, "description")));
                m.put("caseAnalysis",  TextCleaner.clean(str(row, "case_analysis")));
                m.put("resolveMethod", TextCleaner.clean(str(row, "resolve_method")));
                m.put("productLine",   str(row, "product_line"));
                m.put("projectName",   str(row, "project_name"));
                m.put("region",        str(row, "region"));
                m.put("mon",           str(row, "mon"));
                m.put("createdDate",   str(row, "created_date"));
                m.put("status",        str(row, "status"));
                m.put("ticketId",      str(row, "ticket_id"));
                m.put("createdBy",     str(row, "created_by"));
                m.put("picName",       str(row, "pic_name"));
                m.put("problemNo",     str(row, "problem_no"));
                batch.add(m);
            }
            allBatches.add(batch);
        }

        ExecutorService pool = Executors.newFixedThreadPool(concurrency);
        AtomicInteger completedBatches = new AtomicInteger(0);
        List<Future<BatchResult>> futures = new ArrayList<>();

        for (List<Map<String, Object>> batch : allBatches) {
            futures.add(pool.submit(() -> {
                List<TicketClassification> clsf = new ArrayList<>();
                Map<String, Map<String, List<Map<String, Object>>>> delta = new HashMap<>();
                if (!cancelFlag.get()) {
                    try {
                        String raw = engine.llmClassifyV2Batch(batch);
                        clsf = parseBatch(raw, batch, sa);
                        delta = parseSkillDeltaByProject(raw, batch);
                    } catch (Exception e) {
                        log.warn("V2 retry batch LLM error: {}", e.getMessage());
                        for (Map<String, Object> m : batch) clsf.add(buildFallback(m, sa));
                    }
                }
                int done = completedBatches.incrementAndGet();
                cb.accept(new AnalysisProgress("running", done, totalBatches,
                    "LLM 分类 " + done + "/" + totalBatches + " 批"));
                return new BatchResult(clsf, delta);
            }));
        }
        pool.shutdown();

        List<TicketClassification> classified = new ArrayList<>();
        Map<String, Map<String, List<Map<String, Object>>>> allDeltaByProject = new HashMap<>();
        for (Future<BatchResult> f : futures) {
            try {
                BatchResult br = f.get();
                classified.addAll(br.classifications());
                br.deltaByProject().forEach((proj, catMap) ->
                    catMap.forEach((cat, items) ->
                        allDeltaByProject.computeIfAbsent(proj, k -> new HashMap<>())
                                         .computeIfAbsent(cat, k -> new ArrayList<>())
                                         .addAll(items)));
            } catch (Exception e) { log.error("V2 retry future error: {}", e.getMessage()); }
        }

        if (cancelFlag.get()) { cb.accept(new AnalysisProgress("cancelled", 0, 0, "已取消")); return; }

        cb.accept(new AnalysisProgress("running", total, total, "写入数据库..."));
        sqliteRepo.upsertTicketsByType(classified, type);
        if (!allDeltaByProject.isEmpty()) sqliteRepo.mergeProjectSkillDeltas(allDeltaByProject);

        cb.accept(new AnalysisProgress("done", total, total, "完成！重试了 " + classified.size() + " 条工单"));
        log.info("V2 retry-failed done: {} tickets for {}", classified.size(), type);
    }

    public AnalysisResult runAnalysisBlocking(boolean sa) throws Exception {
        String type = sa ? "sa_v2" : "nsa_v2";
        if (runningMap.getOrDefault(type, false)) {
            throw new IllegalStateException("分析任务正在运行中，跳过本次定时执行");
        }
        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "定时任务初始化..."));
        try {
            return runAnalysis(sa, false, cancelFlag, p -> progressMap.put(type, p));
        } finally {
            runningMap.put(type, false);
        }
    }

    private AnalysisResult runAnalysis(boolean sa, boolean fullReset,
                              AtomicBoolean cancelFlag,
                              Consumer<AnalysisProgress> cb) {
        String type = sa ? "sa_v2" : "nsa_v2";
        String stateKey = sa ? "v2_last_fetch_end" : "v2_last_fetch_end_non_sa";
        String stateKeyTs = stateKey + "_ts";

        LocalDate todayDate = LocalDate.now();
        String today = todayDate.format(DateTimeFormatter.ISO_LOCAL_DATE);

        String start, end;
        long startMs, endMs;
        if (fullReset) {
            start = analysisStartDate;
            end = today;
            startMs = startOfDayMillis(analysisStartDate);
            endMs = System.currentTimeMillis();
        } else {
            Optional<String> lastCursor = sqliteRepo.getState(stateKeyTs);
            Optional<String> lastEnd = sqliteRepo.getState(stateKey);
            end = today;
            endMs = System.currentTimeMillis();
            if (lastCursor.isPresent()) {
                startMs = Long.parseLong(lastCursor.get()) + 1;
                start = formatDate(startMs);
            } else if (lastEnd.isPresent()) {
                start = lastEnd.get();
                startMs = startOfDayMillis(start);
            } else {
                // State key missing — derive start from the latest ticket already in DB,
                // falling back to yesterday if the table is empty.
                // This prevents a full-year reanalysis while minimising data gaps.
                start = sqliteRepo.getLatestClassifiedDate(type)
                        .orElseGet(() -> todayDate.minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE));
                startMs = startOfDayMillis(start);
                log.warn("V2 state key '{}' not found, falling back to latest DB date ({}) to avoid full reanalysis.", stateKey, start);
                sqliteRepo.insertAutoUpdateLog("warning",
                    "定时增量未找到上次运行记录，已以 " + start + " 为起始日期拉取。如数据有缺口，请手动执行全量分析。",
                    0, 0, sa ? "sa" : "nsa");
            }
            if (startMs > endMs) {
                cb.accept(new AnalysisProgress("done", 0, 0, "没有新工单"));
                sqliteRepo.setState(stateKey, end);
                sqliteRepo.setState(stateKeyTs, String.valueOf(endMs));
                return new AnalysisResult(0, 0);
            }
        }

        cb.accept(new AnalysisProgress("running", 0, 0,
            "从 MySQL 拉取数据 (" + start + " ~ " + end + ")..."));

        long createdAfterMs = startOfDayMillis(analysisStartDate);
        List<Map<String, Object>> rawTickets = sa
                ? mysqlRepo.fetchSaTickets(startMs, endMs, createdAfterMs)
                : mysqlRepo.fetchNonSaTickets(startMs, endMs, createdAfterMs);

        if (rawTickets.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "没有新工单"));
            if (!fullReset) {
                sqliteRepo.setState(stateKey, end);
                sqliteRepo.setState(stateKeyTs, String.valueOf(endMs));
            }
            return new AnalysisResult(0, 0);
        }

        log.info("V2 fetched {} tickets for {} ({} ~ {})", rawTickets.size(), type, start, end);
        AnalysisResult result = classifyAndSave(rawTickets, sa, fullReset, cancelFlag, cb);
        if (!cancelFlag.get()) {
            sqliteRepo.setState(stateKey, end);
            sqliteRepo.setState(stateKeyTs, String.valueOf(endMs));
        }
        return result;
    }

    // ── By-Month Analysis (非SA) ──────────────────────────────────────────

    public String triggerNsaAnalysisByMonth(String month) {
        String type = "nsa_v2";
        if (runningMap.getOrDefault(type, false)) return type;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runNsaAnalysisByMonth(month, cancelFlag, p -> progressMap.put(type, p));
            } catch (Exception e) {
                log.error("V2 by-month analysis failed: {}", e.getMessage(), e);
                progressMap.put(type, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(type, false);
            }
        }, "v2-bymonth-nsa").start();

        return type;
    }

    private void runNsaAnalysisByMonth(String month, AtomicBoolean cancelFlag,
                                        Consumer<AnalysisProgress> cb) {
        cb.accept(new AnalysisProgress("running", 0, 0, "从 MySQL 拉取 " + month + " 非SA工单..."));
        List<Map<String, Object>> rawTickets = mysqlRepo.fetchNonSaTicketsByCreatedMonth(month);
        if (rawTickets.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "没有 " + month + " 的非SA工单"));
            return;
        }
        log.info("V2 by-month fetched {} non-SA tickets for {}", rawTickets.size(), month);
        classifyAndSave(rawTickets, false, false, cancelFlag, cb);
    }

    // ── Common: Classify + Save ───────────────────────────────────────────

    private AnalysisResult classifyAndSave(List<Map<String, Object>> rawTickets, boolean sa,
                                            boolean fullReset, AtomicBoolean cancelFlag,
                                            Consumer<AnalysisProgress> cb) {
        String type = sa ? "sa_v2" : "nsa_v2";
        int total = rawTickets.size();
        int totalBatches = (int) Math.ceil((double) total / batchSize);

        List<List<Map<String, Object>>> allBatches = new ArrayList<>();
        for (int i = 0; i < total; i += batchSize) {
            List<Map<String, Object>> batch = new ArrayList<>();
            for (Map<String, Object> row : rawTickets.subList(i, Math.min(i + batchSize, total))) {
                Map<String, Object> m = new HashMap<>();
                m.put("no",            str(row, "NO"));
                m.put("title",         TextCleaner.clean(str(row, "title")));
                m.put("description",   TextCleaner.clean(str(row, "description")));
                m.put("caseAnalysis",  TextCleaner.clean(str(row, "case_analysis")));
                m.put("resolveMethod", TextCleaner.clean(str(row, "resolve_method")));
                m.put("productLine",   str(row, "product_line"));
                m.put("projectName",   str(row, "project_name"));
                m.put("region",        str(row, "region"));
                m.put("mon",           str(row, "mon"));
                m.put("createdDate",   str(row, "created_date"));
                m.put("status",        str(row, "status"));
                m.put("ticketId",      str(row, "ticket_id"));
                m.put("createdBy",     str(row, "created_by"));
                m.put("picName",       str(row, "pic_name"));
                m.put("problemNo",     str(row, "problem_no"));
                batch.add(m);
            }
            allBatches.add(batch);
        }

        ExecutorService pool = Executors.newFixedThreadPool(concurrency);
        AtomicInteger completedBatches = new AtomicInteger(0);
        List<Future<BatchResult>> futures = new ArrayList<>();

        for (List<Map<String, Object>> batch : allBatches) {
            futures.add(pool.submit(() -> {
                List<TicketClassification> clsf = new ArrayList<>();
                Map<String, Map<String, List<Map<String, Object>>>> delta = new HashMap<>();
                if (!cancelFlag.get()) {
                    try {
                        String raw = engine.llmClassifyV2Batch(batch);
                        clsf = parseBatch(raw, batch, sa);
                        delta = parseSkillDeltaByProject(raw, batch);
                    } catch (Exception e) {
                        log.warn("V2 batch LLM error: {}", e.getMessage());
                        for (Map<String, Object> m : batch) clsf.add(buildFallback(m, sa));
                    }
                }
                int done = completedBatches.incrementAndGet();
                cb.accept(new AnalysisProgress("running", done, totalBatches,
                    "LLM 分类 " + done + "/" + totalBatches + " 批（共 " + total + " 条）"));
                return new BatchResult(clsf, delta);
            }));
        }
        pool.shutdown();

        List<TicketClassification> classified = new ArrayList<>();
        Map<String, Map<String, List<Map<String, Object>>>> allDeltaByProject = new HashMap<>();
        for (Future<BatchResult> f : futures) {
            try {
                BatchResult br = f.get();
                classified.addAll(br.classifications());
                br.deltaByProject().forEach((proj, catMap) ->
                    catMap.forEach((cat, items) ->
                        allDeltaByProject.computeIfAbsent(proj, k -> new HashMap<>())
                                         .computeIfAbsent(cat, k -> new ArrayList<>())
                                         .addAll(items)));
            } catch (Exception e) { log.error("V2 future error: {}", e.getMessage()); }
        }

        if (cancelFlag.get()) {
            cb.accept(new AnalysisProgress("cancelled", 0, 0, "已取消"));
            return new AnalysisResult(0, 0);
        }

        List<String> classifiedNos = classified.stream().map(TicketClassification::getNo).toList();
        Set<String> existingNos = fullReset ? Set.of() : sqliteRepo.getExistingNos(classifiedNos, type);
        int reanalyzedCount = existingNos.size();
        int newCount = classified.size() - reanalyzedCount;

        cb.accept(new AnalysisProgress("running", total, total, "写入数据库..."));
        if (fullReset) sqliteRepo.clearTicketsByType(type);
        sqliteRepo.upsertTicketsByType(classified, type);
        if (!allDeltaByProject.isEmpty()) {
            sqliteRepo.mergeProjectSkillDeltas(allDeltaByProject);
            log.info("V2 skill delta persisted for {} projects", allDeltaByProject.size());
        }

        cb.accept(new AnalysisProgress("done", total, total,
            "完成！新增 " + newCount + " 条，重新分析 " + reanalyzedCount + " 条"));
        log.info("V2 analysis done: {} new, {} reanalyzed for {}", newCount, reanalyzedCount, type);
        return new AnalysisResult(newCount, reanalyzedCount);
    }

    // ── Parsing ───────────────────────────────────────────────────────────

    private static final Pattern RESULTS_PATTERN =
        Pattern.compile("\\[RESULTS\\]\\s*([\\s\\S]*?)(?=\\[/RESULTS\\]|\\[SKILL_DELTA\\]|\\z)");

    private static final Pattern PROMPT_DELTA_PATTERN =
        Pattern.compile("\\[SKILL_DELTA\\]\\s*([\\s\\S]*?)(?=\\[/SKILL_DELTA\\]|\\z)");

    @SuppressWarnings("unchecked")
    private List<TicketClassification> parseBatch(String rawText,
                                                   List<Map<String, Object>> batch,
                                                   boolean sa) {
        Map<String, Map<String, Object>> byNo = new HashMap<>();
        for (Map<String, Object> m : batch) byNo.put(str(m, "no"), m);

        List<TicketClassification> results = new ArrayList<>();
        Matcher rm = RESULTS_PATTERN.matcher(rawText);
        if (rm.find()) {
            try {
                String json = repairJson(rm.group(1).strip());
                List<Map<String, Object>> parsed = mapper.readValue(json,
                    new TypeReference<>() {});
                for (Map<String, Object> item : parsed) {
                    String no = str(item, "ticket_no");
                    Map<String, Object> orig = byNo.remove(no);
                    if (orig == null) continue;
                    results.add(buildFromV2(item, orig, sa));
                }
            } catch (Exception e) {
                log.warn("V2 parse error: {}", e.getMessage());
            }
        }
        // 未被 LLM 返回的工单
        for (Map<String, Object> leftover : byNo.values()) {
            results.add(buildFallback(leftover, sa));
        }
        return results;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Map<String, List<Map<String, Object>>>> parseSkillDeltaByProject(
            String rawText, List<Map<String, Object>> batch) {

        // Build source_ticket → projectName map from batch
        Map<String, String> noToProject = new HashMap<>();
        Map<String, Integer> projCount = new HashMap<>();
        for (Map<String, Object> t : batch) {
            String no = str(t, "no");
            String proj = str(t, "projectName");
            noToProject.put(no, proj);
            projCount.merge(proj, 1, Integer::sum);
        }
        String defaultProject = projCount.entrySet().stream()
            .max(Map.Entry.comparingByValue())
            .map(Map.Entry::getKey).orElse("");

        Map<String, Map<String, List<Map<String, Object>>>> result = new HashMap<>();

        Matcher dm = PROMPT_DELTA_PATTERN.matcher(rawText);
        if (!dm.find()) return result;

        try {
            String json = repairJson(dm.group(1).strip());
            Map<String, Object> delta = mapper.readValue(json, new TypeReference<Map<String, Object>>() {});
            String[] keys = {"new_term_mappings", "new_scenarios", "new_system_relations", "classification_corrections"};
            for (String key : keys) {
                Object val = delta.get(key);
                if (!(val instanceof List)) continue;
                for (Map<String, Object> item : (List<Map<String, Object>>) val) {
                    String sourceTicket = str(item, "source_ticket");
                    String proj = sourceTicket.isBlank()
                        ? defaultProject
                        : noToProject.getOrDefault(sourceTicket, defaultProject);
                    if (proj.isBlank()) proj = "_global";
                    result.computeIfAbsent(proj, k -> new HashMap<>())
                          .computeIfAbsent(key, k -> new ArrayList<>())
                          .add(item);
                }
            }
        } catch (Exception e) {
            log.debug("SKILL_DELTA parse error: {}", e.getMessage());
        }
        return result;
    }

    private TicketClassification buildFromV2(Map<String, Object> item,
                                              Map<String, Object> orig,
                                              boolean sa) {
        String main = str(item, "main_category");
        String sub  = str(item, "sub_category");
        if (main.isBlank()) main = "未分类";
        if (sub.isBlank())  sub  = "未分类";
        Object csObj = item.get("completeness_score");
        Integer cs = null;
        if (csObj != null) {
            try { cs = Integer.parseInt(csObj.toString().strip()); } catch (Exception ignored) {}
        }
        String confidence = str(item, "confidence");
        Object sysObj = item.get("affected_systems");
        String affectedSystems = "";
        if (sysObj instanceof java.util.List<?> sysList) {
            affectedSystems = sysList.stream()
                .map(Object::toString)
                .collect(java.util.stream.Collectors.joining(","));
        }
        return TicketClassification.builder()
            .no(str(orig, "no"))
            .projectName(str(orig, "projectName"))
            .region(str(orig, "region"))
            .productLine(str(orig, "productLine"))
            .mon(str(orig, "mon"))
            .title(str(orig, "title"))
            .createdDate(str(orig, "createdDate"))
            .status(str(orig, "status"))
            .main(main)
            .sub(sub)
            .method("llm_v2")
            .hitKw("")
            .caseAnalysis(str(orig, "caseAnalysis"))
            .resolveMethod(str(orig, "resolveMethod"))
            .ticketId(str(orig, "ticketId"))
            .createdBy(str(orig, "createdBy"))
            .picName(str(orig, "picName"))
            .problemNo(str(orig, "problemNo"))
            .completenessScore(cs)
            .confidence(confidence.isBlank() ? null : confidence)
            .affectedSystems(affectedSystems.isBlank() ? null : affectedSystems)
            .build();
    }

    private TicketClassification buildFallback(Map<String, Object> orig, boolean sa) {
        return TicketClassification.builder()
            .no(str(orig, "no"))
            .projectName(str(orig, "projectName"))
            .region(str(orig, "region"))
            .productLine(str(orig, "productLine"))
            .mon(str(orig, "mon"))
            .title(str(orig, "title"))
            .createdDate(str(orig, "createdDate"))
            .status(str(orig, "status"))
            .main("未分类").sub("未分类")
            .method("llm_v2_failed").hitKw("")
            .caseAnalysis(str(orig, "caseAnalysis"))
            .resolveMethod(str(orig, "resolveMethod"))
            .ticketId(str(orig, "ticketId"))
            .createdBy(str(orig, "createdBy"))
            .picName(str(orig, "picName"))
            .problemNo(str(orig, "problemNo"))
            .build();
    }

    private String repairJson(String json) {
        json = json.replace("“", "\\\"").replace("”", "\\\"");
        StringBuilder sb = new StringBuilder(json.length());
        boolean inString = false;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (inString && c == '\\' && i + 1 < json.length()) {
                sb.append(c).append(json.charAt(++i));
                continue;
            }
            if (c == '"') {
                if (!inString) {
                    inString = true; sb.append(c);
                } else {
                    int peek = i + 1;
                    while (peek < json.length() &&
                           (json.charAt(peek) == ' ' || json.charAt(peek) == '\t')) peek++;
                    char next = peek < json.length() ? json.charAt(peek) : 0;
                    if (next == ':' || next == ',' || next == '}' || next == ']'
                            || next == '\n' || next == '\r' || next == 0) {
                        inString = false; sb.append(c);
                    } else {
                        sb.append("\\\"");
                    }
                }
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    private String str(Map<String, Object> map, String key) {
        Object v = map.get(key);
        return v != null ? v.toString().strip() : "";
    }

    private long startOfDayMillis(String date) {
        return LocalDate.parse(date).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private String formatDate(long epochMillis) {
        return DateTimeFormatter.ISO_LOCAL_DATE.format(
            new java.util.Date(epochMillis).toInstant().atZone(ZoneId.systemDefault()).toLocalDate());
    }
}
