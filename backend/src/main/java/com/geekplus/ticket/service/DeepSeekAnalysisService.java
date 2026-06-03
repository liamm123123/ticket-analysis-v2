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
public class DeepSeekAnalysisService {

    @Value("${llm.batch-size:15}")
    private int batchSize;

    @Value("${llm.concurrency:2}")
    private int concurrency;

    private final MySQLRepository mysqlRepo;
    private final SQLiteRepository sqliteRepo;
    private final DeepSeekClassificationEngine engine;
    private final ObjectMapper mapper = new ObjectMapper();

    @Value("${analysis.start-date:2026-01-01}")
    private String analysisStartDate;

    public record AnalysisProgress(String status, int current, int total, String message) {
        public static final AnalysisProgress IDLE = new AnalysisProgress("idle", 0, 0, "");
    }

    public record AnalysisResult(int newCount, int reanalyzedCount) {}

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

    public String triggerAnalysisByMonth(boolean sa, String month) {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        if (runningMap.getOrDefault(type, false)) return type;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runAnalysisByMonth(sa, month, cancelFlag, p -> progressMap.put(type, p));
            } catch (Exception e) {
                log.error("DeepSeek by-month analysis failed: {}", e.getMessage(), e);
                progressMap.put(type, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(type, false);
            }
        }, "deepseek-bymonth-" + type).start();

        return type;
    }

    private void runAnalysisByMonth(boolean sa, String month,
                                     AtomicBoolean cancelFlag,
                                     Consumer<AnalysisProgress> cb) {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        cb.accept(new AnalysisProgress("running", 0, 0,
            "从 MySQL 拉取 " + month + (sa ? " SA" : " 非SA") + " 工单..."));

        List<Map<String, Object>> rawTickets = sa
            ? mysqlRepo.fetchSaTicketsByCreatedMonth(month)
            : mysqlRepo.fetchNonSaTicketsByCreatedMonth(month);

        if (rawTickets.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "没有 " + month + " 的工单"));
            return;
        }

        log.info("DeepSeek by-month fetched {} {} tickets for {}", rawTickets.size(), type, month);
        classifyAndSave(rawTickets, sa, false, cancelFlag, cb);
    }

    public String triggerRetryFailed(boolean sa) {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        if (runningMap.getOrDefault(type, false)) return type;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runRetryFailed(sa, cancelFlag, p -> progressMap.put(type, p));
            } catch (Exception e) {
                log.error("DeepSeek retry-failed error: {}", e.getMessage(), e);
                progressMap.put(type, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(type, false);
            }
        }, "deepseek-retry-" + type).start();

        return type;
    }

    private void runRetryFailed(boolean sa, AtomicBoolean cancelFlag,
                                 Consumer<AnalysisProgress> cb) {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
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
        List<Future<List<TicketClassification>>> futures = new ArrayList<>();

        for (List<Map<String, Object>> batch : allBatches) {
            futures.add(pool.submit(() -> {
                List<TicketClassification> clsf = new ArrayList<>();
                if (!cancelFlag.get()) {
                    try {
                        String raw = engine.llmClassifyDashboardBatch(batch);
                        clsf = parseBatch(raw, batch, sa);
                    } catch (Exception e) {
                        log.warn("DeepSeek retry batch LLM error: {}", e.getMessage());
                        for (Map<String, Object> m : batch) clsf.add(buildFallback(m));
                    }
                }
                int done = completedBatches.incrementAndGet();
                cb.accept(new AnalysisProgress("running", done, totalBatches,
                    "LLM 重试 " + done + "/" + totalBatches + " 批"));
                return clsf;
            }));
        }
        pool.shutdown();

        List<TicketClassification> classified = new ArrayList<>();
        for (Future<List<TicketClassification>> f : futures) {
            try { classified.addAll(f.get()); }
            catch (Exception e) { log.error("DeepSeek retry future error: {}", e.getMessage()); }
        }

        if (cancelFlag.get()) { cb.accept(new AnalysisProgress("cancelled", 0, 0, "已取消")); return; }

        cb.accept(new AnalysisProgress("running", total, total, "写入数据库..."));
        sqliteRepo.upsertTicketsByType(classified, type);

        cb.accept(new AnalysisProgress("done", total, total, "完成！重试了 " + classified.size() + " 条工单"));
        log.info("DeepSeek retry-failed done: {} tickets for {}", classified.size(), type);
    }

    public String triggerAnalysis(boolean sa, boolean fullReset) {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        if (runningMap.getOrDefault(type, false)) return type;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(type, cancelFlag);
        runningMap.put(type, true);
        progressMap.put(type, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runAnalysis(sa, fullReset, cancelFlag, p -> progressMap.put(type, p));
            } catch (Exception e) {
                log.error("DeepSeek analysis failed: {}", e.getMessage(), e);
                progressMap.put(type, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(type, false);
            }
        }, "deepseek-analysis-" + type).start();

        return type;
    }

    public AnalysisResult runAnalysisBlocking(boolean sa) throws Exception {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        if (runningMap.getOrDefault(type, false)) {
            throw new IllegalStateException("DeepSeek 分析任务正在运行中，跳过本次定时执行");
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
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        String stateKey = sa ? "deepseek_last_fetch_end" : "deepseek_last_fetch_end_non_sa";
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
                start = sqliteRepo.getLatestClassifiedDate(type)
                        .orElseGet(() -> todayDate.minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE));
                startMs = startOfDayMillis(start);
                log.warn("DeepSeek state key '{}' not found, falling back to latest DB date ({})", stateKey, start);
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

        log.info("DeepSeek fetched {} tickets for {} ({} ~ {})", rawTickets.size(), type, start, end);
        AnalysisResult result = classifyAndSave(rawTickets, sa, fullReset, cancelFlag, cb);
        if (!cancelFlag.get()) {
            sqliteRepo.setState(stateKey, end);
            sqliteRepo.setState(stateKeyTs, String.valueOf(endMs));
        }
        return result;
    }

    private AnalysisResult classifyAndSave(List<Map<String, Object>> rawTickets, boolean sa,
                                 boolean fullReset, AtomicBoolean cancelFlag,
                                 Consumer<AnalysisProgress> cb) {
        String type = sa ? "sa_deepseek" : "nsa_deepseek";
        int total = rawTickets.size();
        int totalBatches = (int) Math.ceil((double) total / batchSize);

        cb.accept(new AnalysisProgress("running", 0, totalBatches,
            "LLM 分类中，共 " + total + " 条 / " + totalBatches + " 批，等待结果..."));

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
        List<Future<List<TicketClassification>>> futures = new ArrayList<>();

        for (List<Map<String, Object>> batch : allBatches) {
            futures.add(pool.submit(() -> {
                List<TicketClassification> clsf = new ArrayList<>();
                if (!cancelFlag.get()) {
                    try {
                        String raw = engine.llmClassifyDashboardBatch(batch);
                        clsf = parseBatch(raw, batch, sa);
                    } catch (Exception e) {
                        log.warn("DeepSeek batch LLM error: {}", e.getMessage());
                        for (Map<String, Object> m : batch) clsf.add(buildFallback(m));
                    }
                }
                int done = completedBatches.incrementAndGet();
                cb.accept(new AnalysisProgress("running", done, totalBatches,
                    "LLM 分类 " + done + "/" + totalBatches + " 批（共 " + total + " 条）"));
                return clsf;
            }));
        }
        pool.shutdown();

        List<TicketClassification> classified = new ArrayList<>();
        for (Future<List<TicketClassification>> f : futures) {
            try { classified.addAll(f.get()); }
            catch (Exception e) { log.error("DeepSeek future error: {}", e.getMessage()); }
        }

        if (cancelFlag.get()) {
            cb.accept(new AnalysisProgress("cancelled", 0, 0, "已取消"));
            return new AnalysisResult(0, 0);
        }

        cb.accept(new AnalysisProgress("running", total, total, "写入数据库..."));
        if (fullReset) sqliteRepo.clearTicketsByType(type);
        sqliteRepo.upsertTicketsByType(classified, type);

        cb.accept(new AnalysisProgress("done", total, total,
            "完成！共处理 " + classified.size() + " 条工单"));
        log.info("DeepSeek analysis done: {} tickets for {}", classified.size(), type);
        return new AnalysisResult(classified.size(), 0);
    }

    // ── Parsing ───────────────────────────────────────────────────────────

    private static final Pattern RESULTS_PATTERN =
        Pattern.compile("\\[RESULTS\\]\\s*([\\s\\S]*?)(?=\\[/RESULTS\\]|\\[SKILL_DELTA\\]|\\z)");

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
                List<Map<String, Object>> parsed = mapper.readValue(json, new TypeReference<>() {});
                for (Map<String, Object> item : parsed) {
                    String no = str(item, "ticket_no");
                    Map<String, Object> orig = byNo.remove(no);
                    if (orig == null) continue;
                    results.add(buildFromItem(item, orig));
                }
            } catch (Exception e) {
                log.warn("DeepSeek parse error: {}", e.getMessage());
            }
        }
        for (Map<String, Object> leftover : byNo.values()) {
            results.add(buildFallback(leftover));
        }
        return results;
    }

    private TicketClassification buildFromItem(Map<String, Object> item, Map<String, Object> orig) {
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
        if (sysObj instanceof List<?> sysList) {
            affectedSystems = sysList.stream()
                .map(Object::toString)
                .collect(java.util.stream.Collectors.joining(","));
        }
        boolean needsReview = Boolean.TRUE.equals(item.get("needs_review"));
        String reviewReason = str(item, "review_reason");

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
            .method("llm_deepseek")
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
            .needsReview(needsReview)
            .reviewReason(reviewReason.isBlank() ? null : reviewReason)
            .build();
    }

    private TicketClassification buildFallback(Map<String, Object> orig) {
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
            .method("llm_deepseek_failed").hitKw("")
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
