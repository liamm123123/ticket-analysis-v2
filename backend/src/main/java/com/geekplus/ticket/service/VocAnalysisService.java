package com.geekplus.ticket.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.model.VocClassification;
import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.util.TextCleaner;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.WeekFields;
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
public class VocAnalysisService {

    private static final int BATCH_SIZE  = 30;
    private static final int CONCURRENCY = 5;
    private static final long VOC_START_MS =
        LocalDate.of(2025, 1, 1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();

    private final MySQLRepository mysqlRepo;
    private final SQLiteRepository sqliteRepo;
    private final ClassificationEngine engine;
    private final ObjectMapper mapper = new ObjectMapper();

    // ── Progress ──────────────────────────────────────────────────────────

    public record AnalysisProgress(String status, int current, int total, String message) {
        public static final AnalysisProgress IDLE = new AnalysisProgress("idle", 0, 0, "");
    }

    private final Map<String, AnalysisProgress> progressMap = new ConcurrentHashMap<>();
    private final Map<String, Boolean>          runningMap  = new ConcurrentHashMap<>();
    private final Map<String, AtomicBoolean>    cancelFlags = new ConcurrentHashMap<>();

    public AnalysisProgress getProgress(String taskId) {
        return progressMap.getOrDefault(taskId, AnalysisProgress.IDLE);
    }

    public boolean isRunning(String taskId) {
        return Boolean.TRUE.equals(runningMap.get(taskId));
    }

    public void cancel(String taskId) {
        AtomicBoolean flag = cancelFlags.get(taskId);
        if (flag != null) flag.set(true);
    }

    // ── Trigger: Skill Generate ───────────────────────────────────────────

    public void triggerSkillGenerate() {
        String taskId = "voc_skill_gen";
        runningMap.put(taskId, true);
        progressMap.put(taskId, new AnalysisProgress("running", 0, 0, "正在读取全量数据并调用 AI 生成分类目录..."));

        new Thread(() -> {
            try {
                generateSkillDraft();
                progressMap.put(taskId, new AnalysisProgress("done", 1, 1, "分类目录草稿生成完成"));
            } catch (Exception e) {
                log.error("VOC skill generate failed: {}", e.getMessage(), e);
                progressMap.put(taskId, new AnalysisProgress("error", 0, 0, "生成失败：" + e.getMessage()));
            } finally {
                runningMap.put(taskId, false);
            }
        }, "voc-skill-gen").start();
    }

    // ── Trigger: Classify (Phase 2) ──────────────────────────────────────

    private static final int CLASSIFY_BATCH_SIZE = 15;

    public String triggerClassify(boolean fullReset) {
        String taskId = "voc_classify";
        if (isRunning(taskId)) return taskId;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(taskId, cancelFlag);
        runningMap.put(taskId, true);
        progressMap.put(taskId, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runClassify(fullReset, cancelFlag, p -> progressMap.put(taskId, p));
            } catch (Exception e) {
                log.error("VOC classify failed: {}", e.getMessage(), e);
                progressMap.put(taskId, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(taskId, false);
            }
        }, "voc-classify").start();

        return taskId;
    }

    private void runClassify(boolean fullReset, AtomicBoolean cancelFlag,
                             Consumer<AnalysisProgress> cb) throws Exception {
        if (fullReset) sqliteRepo.clearVocClassifications();

        String skillContent = sqliteRepo.getState("skill_voc").orElse("");
        if (skillContent.isBlank())
            throw new IllegalStateException("请先生成并保存分类目录（skill_voc.md）");

        long endMs = Instant.now().toEpochMilli();
        cb.accept(new AnalysisProgress("running", 0, 0, "从 MySQL 拉取 VOC 数据..."));

        List<Map<String, Object>> rawList = mysqlRepo.fetchVocRecords(VOC_START_MS, endMs);
        if (rawList.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "没有数据"));
            return;
        }

        if (!fullReset) {
            Set<String> existing = sqliteRepo.getExistingVocClassificationNos();
            rawList = rawList.stream()
                .filter(r -> !existing.contains(str(r, "no")))
                .collect(java.util.stream.Collectors.toList());
        }

        if (rawList.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "无新增 VOC 记录"));
            return;
        }

        int total = rawList.size();
        int totalBatches = (int) Math.ceil((double) total / CLASSIFY_BATCH_SIZE);
        cb.accept(new AnalysisProgress("running", 0, total,
            "共 " + total + " 条，分 " + totalBatches + " 批分类..."));

        List<List<Map<String, Object>>> batches = new ArrayList<>();
        for (int i = 0; i < total; i += CLASSIFY_BATCH_SIZE)
            batches.add(rawList.subList(i, Math.min(i + CLASSIFY_BATCH_SIZE, total)));

        ExecutorService pool = Executors.newFixedThreadPool(CONCURRENCY);
        AtomicInteger completedBatches = new AtomicInteger(0);
        List<Future<List<VocClassification>>> futures = new ArrayList<>();

        for (List<Map<String, Object>> batch : batches) {
            futures.add(pool.submit((java.util.concurrent.Callable<List<VocClassification>>) () -> {
                List<VocClassification> results = new ArrayList<>();
                if (!cancelFlag.get()) {
                    String userPrompt = buildClassifyUserPrompt(batch);
                    Exception lastErr = null;
                    for (int attempt = 0; attempt < 3; attempt++) {
                        try {
                            String raw = engine.chatCompletionCached(skillContent, userPrompt);
                            results = parseClassifyResults(raw, batch);
                            lastErr = null;
                            break;
                        } catch (Exception e) {
                            lastErr = e;
                            log.warn("VOC classify batch attempt {}/3 failed: {}", attempt + 1, e.getMessage());
                        }
                    }
                    if (lastErr != null) {
                        log.error("VOC classify batch failed after 3 attempts, using fallback");
                        for (Map<String, Object> row : batch)
                            results.add(buildClassifyFallback(row));
                    }
                }
                int done = completedBatches.incrementAndGet();
                cb.accept(new AnalysisProgress("running", done * CLASSIFY_BATCH_SIZE, total,
                    "分类 " + done + "/" + totalBatches + " 批"));
                return results;
            }));
        }
        pool.shutdown();

        List<VocClassification> all = new ArrayList<>();
        for (Future<List<VocClassification>> f : futures) {
            try { all.addAll(f.get()); }
            catch (Exception e) { log.error("VOC classify future error: {}", e.getMessage()); }
        }

        if (cancelFlag.get()) {
            cb.accept(new AnalysisProgress("cancelled", 0, 0, "已取消"));
            return;
        }

        cb.accept(new AnalysisProgress("running", total, total, "写入数据库..."));
        if (!all.isEmpty()) sqliteRepo.upsertVocClassifications(all);

        cb.accept(new AnalysisProgress("done", total, total,
            "分类完成！共处理 " + all.size() + " 条 VOC 记录"));
        log.info("VOC classify done: {} records", all.size());
    }

    private String buildClassifyUserPrompt(List<Map<String, Object>> batch) {
        StringBuilder sb = new StringBuilder();
        sb.append("请对以下 ").append(batch.size())
          .append(" 条 VOC/RCA 事件进行分类，按指定 JSON schema 输出，用 [RESULTS]...[/RESULTS] 包裹 JSON 数组：\n\n");
        for (Map<String, Object> row : batch) {
            sb.append("---\n");
            sb.append("event_id: ").append(str(row, "no")).append("\n");
            appendIfNotBlank(sb, "标题", clean(row, "title"));
            appendIfNotBlank(sb, "问题描述", clean(row, "phenomenon"));
            appendIfNotBlank(sb, "临时措施", clean(row, "temp_measures"));
            appendIfNotBlank(sb, "事件说明", clean(row, "reason_desc"));
            String ca = clean(row, "cause_analysis");
            String pm = clean(row, "progress_measures");
            String he = clean(row, "horizontal_expansion");
            String ms = clean(row, "measures_standardization");
            boolean hasRootCause = !ca.isBlank() || !pm.isBlank() || !he.isBlank() || !ms.isBlank();
            if (hasRootCause) {
                sb.append("【根因分析】\n");
                appendIfNotBlank(sb, "原因分析", ca);
                appendIfNotBlank(sb, "进展措施", pm);
                appendIfNotBlank(sb, "横向展开", he);
                appendIfNotBlank(sb, "措施标准化", ms);
            }
            sb.append("\n");
        }
        return sb.toString();
    }

    @SuppressWarnings("unchecked")
    private List<VocClassification> parseClassifyResults(String raw, List<Map<String, Object>> batch) {
        List<VocClassification> results = new ArrayList<>();
        try {
            String json = extractJsonArray(raw);
            List<Map<String, Object>> parsed = mapper.readValue(json, new TypeReference<>() {});
            Map<String, Map<String, Object>> batchByNo = new HashMap<>();
            for (Map<String, Object> row : batch) batchByNo.put(str(row, "no"), row);

            for (Map<String, Object> item : parsed) {
                String no = String.valueOf(item.getOrDefault("event_id", ""));
                Map<String, Object> orig = batchByNo.get(no);
                if (orig == null) continue;

                Map<String, Object> phen = item.get("phenomenon") instanceof Map
                    ? (Map<String, Object>) item.get("phenomenon") : Map.of();
                Map<String, Object> rc = item.get("root_cause") instanceof Map
                    ? (Map<String, Object>) item.get("root_cause") : Map.of();

                String phenCode = str(phen, "category_code");
                String phenName = str(phen, "category_name");
                String phenSubCode = str(phen, "subcategory_code");
                String phenSubName = str(phen, "subcategory_name");

                String rcCode  = str(rc, "category_code");
                String rcName  = str(rc, "category_name");
                String rcSub   = str(rc, "subcategory_code");
                String rcSubN  = str(rc, "subcategory_name");

                boolean rootPending = rcCode.isBlank();
                String phenFields = buildFieldList(orig, "phenomenon");
                String rcFields   = buildFieldList(orig, "root_cause");

                VocClassification vc = VocClassification.builder()
                    .no(no)
                    .vocId(toLong(orig.get("voc_id")))
                    .type(str(orig, "type"))
                    .vocType(str(orig, "voc_type"))
                    .level(str(orig, "level"))
                    .title(clean(orig, "title"))
                    .region(str(orig, "region"))
                    .projectName(str(orig, "project_name"))
                    .productLine(str(orig, "product_line"))
                    .receiveMon(toMonthLabel(toLong(orig.get("receive_time"))))
                    .receiveWeek(toWeekLabel(toLong(orig.get("receive_time"))))
                    .receiveDate(toDateLabel(toLong(orig.get("receive_time"))))
                    .status(str(orig, "status"))
                    .phenomenonMain(phenCode.isBlank() ? null : phenCode + " " + phenName)
                    .phenomenonSub(phenSubCode.isBlank() ? null : phenSubCode + " " + phenSubName)
                    .phenomenonFields(phenFields)
                    .phenomenonCompleteness(countFields(orig, "phenomenon"))
                    .rootCauseMain(rootPending ? null : rcCode + " " + rcName)
                    .rootCauseSub(rootPending ? null : rcSub + " " + rcSubN)
                    .rootCauseFields(rootPending ? null : rcFields)
                    .rootCauseCompleteness(countFields(orig, "root_cause"))
                    .rootCausePending(rootPending)
                    .method("llm_voc")
                    .build();
                results.add(vc);
            }
        } catch (Exception e) {
            log.warn("VOC classify parse error: {}", e.getMessage());
            for (Map<String, Object> row : batch) results.add(buildClassifyFallback(row));
        }
        return results;
    }

    private VocClassification buildClassifyFallback(Map<String, Object> row) {
        boolean rootPending = clean(row, "cause_analysis").isBlank()
            && clean(row, "progress_measures").isBlank()
            && clean(row, "horizontal_expansion").isBlank()
            && clean(row, "measures_standardization").isBlank();
        return VocClassification.builder()
            .no(str(row, "no"))
            .vocId(toLong(row.get("voc_id")))
            .type(str(row, "type"))
            .vocType(str(row, "voc_type"))
            .level(str(row, "level"))
            .title(clean(row, "title"))
            .region(str(row, "region"))
            .projectName(str(row, "project_name"))
            .productLine(str(row, "product_line"))
            .receiveMon(toMonthLabel(toLong(row.get("receive_time"))))
            .receiveWeek(toWeekLabel(toLong(row.get("receive_time"))))
            .receiveDate(toDateLabel(toLong(row.get("receive_time"))))
            .status(str(row, "status"))
            .rootCausePending(rootPending)
            .rootCauseCompleteness(countFields(row, "root_cause"))
            .phenomenonCompleteness(countFields(row, "phenomenon"))
            .method("llm_voc_failed")
            .build();
    }

    private String buildFieldList(Map<String, Object> row, String type) {
        List<String> fields = new ArrayList<>();
        if ("phenomenon".equals(type)) {
            if (!clean(row, "title").isBlank())        fields.add("标题");
            if (!clean(row, "phenomenon").isBlank())   fields.add("问题描述");
            if (!clean(row, "temp_measures").isBlank()) fields.add("临时措施");
            if (!clean(row, "reason_desc").isBlank())  fields.add("事件说明");
        } else {
            if (!clean(row, "cause_analysis").isBlank())         fields.add("原因分析");
            if (!clean(row, "progress_measures").isBlank())      fields.add("进展措施");
            if (!clean(row, "horizontal_expansion").isBlank())   fields.add("横向展开");
            if (!clean(row, "measures_standardization").isBlank()) fields.add("措施标准化");
        }
        return String.join(",", fields);
    }

    private int countFields(Map<String, Object> row, String type) {
        return (int) Arrays.stream(buildFieldList(row, type).split(","))
            .filter(s -> !s.isBlank()).count();
    }

    private long toLong(Object v) {
        if (v == null) return 0L;
        if (v instanceof Number n) return n.longValue();
        try { return Long.parseLong(v.toString()); } catch (Exception e) { return 0L; }
    }

    // ── Trigger: Explore (Phase 1) ────────────────────────────────────────

    public String triggerExplore(boolean fullReset) {
        String taskId = "voc_explore";
        if (isRunning(taskId)) return taskId;

        AtomicBoolean cancelFlag = new AtomicBoolean(false);
        cancelFlags.put(taskId, cancelFlag);
        runningMap.put(taskId, true);
        progressMap.put(taskId, new AnalysisProgress("running", 0, 0, "初始化..."));

        new Thread(() -> {
            try {
                runExplore(fullReset, cancelFlag, p -> progressMap.put(taskId, p));
            } catch (Exception e) {
                log.error("VOC explore failed: {}", e.getMessage(), e);
                progressMap.put(taskId, new AnalysisProgress("error", 0, 0, "错误：" + e.getMessage()));
            } finally {
                runningMap.put(taskId, false);
            }
        }, "voc-explore").start();

        return taskId;
    }

    // ── Core: Explore ─────────────────────────────────────────────────────

    private void runExplore(boolean fullReset, AtomicBoolean cancelFlag,
                            Consumer<AnalysisProgress> cb) throws Exception {

        if (fullReset) sqliteRepo.clearVocExploreTags();

        long endMs = Instant.now().toEpochMilli();
        cb.accept(new AnalysisProgress("running", 0, 0, "从 MySQL 拉取 VOC 数据..."));

        List<Map<String, Object>> rawList = mysqlRepo.fetchVocRecords(VOC_START_MS, endMs);
        if (rawList.isEmpty()) {
            cb.accept(new AnalysisProgress("done", 0, 0, "没有数据"));
            return;
        }

        // 构建每条记录的分析批次
        List<Map<String, Object>> vocItems = new ArrayList<>();
        for (Map<String, Object> row : rawList) {
            vocItems.add(buildVocItem(row));
        }

        int total        = vocItems.size();
        int totalBatches = (int) Math.ceil((double) total / BATCH_SIZE);
        cb.accept(new AnalysisProgress("running", 0, total, "共 " + total + " 条，分 " + totalBatches + " 批处理..."));

        List<List<Map<String, Object>>> batches = new ArrayList<>();
        for (int i = 0; i < total; i += BATCH_SIZE) {
            batches.add(vocItems.subList(i, Math.min(i + BATCH_SIZE, total)));
        }

        String systemPrompt = loadSkillVocExplore();
        ExecutorService pool = Executors.newFixedThreadPool(CONCURRENCY);
        AtomicInteger completedBatches = new AtomicInteger(0);
        List<Future<List<Map<String, Object>>>> futures = new ArrayList<>();

        for (List<Map<String, Object>> batch : batches) {
            futures.add(pool.submit(() -> {
                List<Map<String, Object>> results = new ArrayList<>();
                if (!cancelFlag.get()) {
                    try {
                        String userPrompt = buildExploreUserPrompt(batch);
                        String raw = engine.chatCompletionCached(systemPrompt, userPrompt, 8000);
                        results = parseExploreResults(raw, batch);
                    } catch (Exception e) {
                        log.warn("VOC explore batch LLM error: {}", e.getMessage());
                        // fallback: mark all as pending
                        for (Map<String, Object> item : batch) {
                            results.add(buildExploreFallback(item));
                        }
                    }
                }
                int done = completedBatches.incrementAndGet();
                cb.accept(new AnalysisProgress("running", done * BATCH_SIZE, total,
                    "LLM 标注 " + done + "/" + totalBatches + " 批"));
                return results;
            }));
        }
        pool.shutdown();

        List<Map<String, Object>> allResults = new ArrayList<>();
        for (Future<List<Map<String, Object>>> f : futures) {
            try { allResults.addAll(f.get()); }
            catch (Exception e) { log.error("VOC explore future error: {}", e.getMessage()); }
        }

        if (cancelFlag.get()) {
            cb.accept(new AnalysisProgress("cancelled", 0, 0, "已取消"));
            return;
        }

        cb.accept(new AnalysisProgress("running", total, total, "写入数据库..."));
        if (!allResults.isEmpty()) sqliteRepo.upsertVocExploreTags(allResults);

        cb.accept(new AnalysisProgress("done", total, total,
            "完成！已标注 " + allResults.size() + " 条 VOC 数据"));
        log.info("VOC explore done: {} records", allResults.size());
    }

    // ── Build VOC item for LLM ────────────────────────────────────────────

    private Map<String, Object> buildVocItem(Map<String, Object> row) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("no", str(row, "no"));

        // 现象字段
        item.put("title",        clean(row, "title"));
        item.put("phenomenon",   clean(row, "phenomenon"));
        item.put("tempMeasures", clean(row, "temp_measures"));
        item.put("reasonDesc",   clean(row, "reason_desc"));

        // 根因字段（有内容才放）
        Map<String, String> rcFields = new LinkedHashMap<>();
        String causeAnalysis = clean(row, "cause_analysis");
        String progressMeasures = clean(row, "progress_measures");
        String horizontalExpansion = clean(row, "horizontal_expansion");
        String measuresStd = clean(row, "measures_standardization");
        if (!causeAnalysis.isBlank())        rcFields.put("原因分析", causeAnalysis);
        if (!progressMeasures.isBlank())     rcFields.put("进展措施", progressMeasures);
        if (!horizontalExpansion.isBlank())  rcFields.put("横向展开", horizontalExpansion);
        if (!measuresStd.isBlank())          rcFields.put("措施标准化", measuresStd);

        item.put("rootCauseFields", rcFields);
        item.put("rootCausePending", rcFields.isEmpty());

        // 用于结果回填的元数据
        item.put("_type",        str(row, "type"));
        item.put("_vocType",     str(row, "voc_type"));
        item.put("_level",       str(row, "level"));
        item.put("_status",      str(row, "status"));
        item.put("_region",      str(row, "region"));
        item.put("_projectName", str(row, "project_name"));
        item.put("_productLine", str(row, "product_line"));
        item.put("_receiveTime", row.get("receive_time"));

        return item;
    }

    private String buildExploreUserPrompt(List<Map<String, Object>> batch) {
        StringBuilder sb = new StringBuilder("请对以下 VOC/RCA 事件进行分析标注：\n\n");
        for (Map<String, Object> item : batch) {
            sb.append("---\n");
            sb.append("编号：").append(item.get("no")).append("\n");
            sb.append("【事件现象描述】\n");
            appendIfNotBlank(sb, "标题", (String) item.get("title"));
            appendIfNotBlank(sb, "问题描述", (String) item.get("phenomenon"));
            appendIfNotBlank(sb, "临时措施", (String) item.get("tempMeasures"));
            appendIfNotBlank(sb, "事件说明", (String) item.get("reasonDesc"));

            @SuppressWarnings("unchecked")
            Map<String, String> rcFields = (Map<String, String>) item.get("rootCauseFields");
            if (rcFields != null && !rcFields.isEmpty()) {
                sb.append("【根因分析字段】\n");
                rcFields.forEach((k, v) -> appendIfNotBlank(sb, k, v));
            } else {
                sb.append("【根因分析字段】（暂无）\n");
            }
            sb.append("\n");
        }
        return sb.toString();
    }

    private void appendIfNotBlank(StringBuilder sb, String label, String value) {
        if (value != null && !value.isBlank()) {
            sb.append(label).append("：").append(value.trim()).append("\n");
        }
    }

    // ── Parse LLM response ────────────────────────────────────────────────

    private static final Pattern RESULTS_PATTERN =
        Pattern.compile("\\[RESULTS\\]\\s*(.*?)\\[/RESULTS\\]", Pattern.DOTALL);

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> parseExploreResults(String raw, List<Map<String, Object>> batch) {
        List<Map<String, Object>> results = new ArrayList<>();
        try {
            Matcher m = RESULTS_PATTERN.matcher(raw);
            String json = m.find() ? m.group(1).trim() : raw.trim();
            // 去掉可能的 markdown 代码块
            json = json.replaceAll("^```json\\s*", "").replaceAll("^```\\s*", "").replaceAll("```\\s*$", "").trim();

            List<Map<String, Object>> parsed = mapper.readValue(json, new TypeReference<>() {});
            Map<String, Map<String, Object>> batchByNo = new HashMap<>();
            for (Map<String, Object> item : batch) batchByNo.put((String) item.get("no"), item);

            for (Map<String, Object> r : parsed) {
                String no = (String) r.get("no");
                Map<String, Object> orig = batchByNo.get(no);
                if (orig == null) continue;

                List<String> phenTags = toStringList(r.get("phenomenon_tags"));
                List<String> rcTags   = toStringList(r.get("root_cause_tags"));
                List<String> rcFields = toStringList(r.get("root_cause_fields"));
                boolean pending       = Boolean.TRUE.equals(r.get("root_cause_pending"))
                                        || ((Map<?, ?>) orig.get("rootCauseFields")).isEmpty();

                Map<String, Object> out = new LinkedHashMap<>();
                out.put("no", no);
                out.put("phenomenonTags", mapper.writeValueAsString(phenTags));
                out.put("rootCauseTags",  mapper.writeValueAsString(pending ? List.of() : rcTags));
                out.put("rootCauseFields", String.join(",", rcFields));
                out.put("rootCausePending", pending);
                results.add(out);
            }
        } catch (Exception e) {
            log.warn("VOC explore parse error: {}", e.getMessage());
            for (Map<String, Object> item : batch) results.add(buildExploreFallback(item));
        }
        return results;
    }

    private Map<String, Object> buildExploreFallback(Map<String, Object> item) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("no", item.get("no"));
        out.put("phenomenonTags", "[]");
        out.put("rootCauseTags",  "[]");
        out.put("rootCauseFields", "");
        out.put("rootCausePending", ((Map<?, ?>) item.get("rootCauseFields")).isEmpty());
        return out;
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    private String loadSkillVocExplore() {
        try {
            var is = new ClassPathResource("skill_voc_explore.md").getInputStream();
            return new String(is.readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            log.error("Failed to load skill_voc_explore.md: {}", e.getMessage());
            return "你是VOC事件分析专家，请对事件进行分析标注。";
        }
    }

    /**
     * 极智嘉系统运维关键信息：进程识别、日志路径、JVM诊断关键字、急停参数。
     * 这些是Geekplus私有环境细节，通用LLM不具备，需内嵌于诊断类prompt。
     */
    private static final String GEEKPLUS_ENV_KNOWLEDGE = """
        ## 极智嘉系统运维关键信息

        **进程识别**
        - WMS/RMS应用（Tomcat）：`ps -ef | grep tomcat`，找不到说明进程已停止
        - RMS专用进程：`ps aux | grep tomcat-rms`

        **关键日志路径**
        - RMS业务日志：`/var/log/geekplus/tomcat-rms/athena.log`
        - WMS/通用业务日志：`/var/log/geekplus/`（含 `catalina.out`）
        - MySQL慢查询：`/usr/log/geekplus/data/mysql/mysql-slow.log`
        - MySQL数据目录：`/usr/local/geekplus/data/mysql`
        - Nginx错误日志：`/var/log/nginx/error.log`
        - Redis日志：`/var/log/redis/`
        - 系统日志：`/var/log/messages`，`/var/log/syslog`

        **JVM健康诊断（WMS/RMS通用）**
        - 搜索关键字 `【motan-memoryStatistic】` 或 `【memory】` 观察JVM内存趋势，长期 >90% 需重启服务
        - 搜索 `has been blocked for`，>1000ms 的线程阻塞表示RMS调度出现性能问题
        - `jstack <pid>` 分析线程快照，BLOCKED状态线程过多可能存在死锁

        **机器人连接诊断**
        - 大量 `robot:* disconnected` 或 `obotState from NORMAL to DISCONNECTED` 表示批量掉线
        - 急停操作记录表：`athena.t_chaos_sys_stop_log`（可查急停是否未解除）
        - PLD急停地图上无显示，需引导客户现场恢复

        **急停无法恢复（区分版本）**
        - 58X之前：将系统参数 `system.stop.enabledLevel` 由 `true` 临时改为 `false`，从页面恢复
        - 58X及之后（已删除该参数）：在 `monitor.groups` 中加入 `SysStopLevelMonitorPoller` 后从前端恢复；
          或通过RMS开发者工具 → Modbus小工具强制恢复（`-1` 为全局恢复，填区域id为局部恢复）
        - 使用了急停控制器按钮：将 `system.stop.controller.mode` 由 `1` 临时改为 `0`
        """;

    private String str(Map<String, Object> row, String key) {
        Object v = row.get(key);
        return v == null ? "" : v.toString();
    }

    private String clean(Map<String, Object> row, String key) {
        return TextCleaner.clean(str(row, key));
    }

    @SuppressWarnings("unchecked")
    private List<String> toStringList(Object obj) {
        if (obj instanceof List) {
            return ((List<?>) obj).stream().map(Object::toString).toList();
        }
        return Collections.emptyList();
    }

    // ── Week formatter ────────────────────────────────────────────────────

    public static String toWeekLabel(long epochMs) {
        LocalDate date = Instant.ofEpochMilli(epochMs)
            .atZone(ZoneId.systemDefault()).toLocalDate();
        int year = date.get(WeekFields.ISO.weekBasedYear());
        int week = date.get(WeekFields.ISO.weekOfWeekBasedYear());
        return String.format("%dW%02d", year, week);
    }

    public static String toMonthLabel(long epochMs) {
        return Instant.ofEpochMilli(epochMs)
            .atZone(ZoneId.systemDefault()).toLocalDate()
            .format(DateTimeFormatter.ofPattern("yyyy-MM"));
    }

    public static String toDateLabel(long epochMs) {
        return Instant.ofEpochMilli(epochMs)
            .atZone(ZoneId.systemDefault()).toLocalDate()
            .format(DateTimeFormatter.ofPattern("yyyy-MM-dd"));
    }

    // ── Skill Draft Generation ─────────────────────────────────────────────

    /**
     * 读取所有 VOC 记录全文，调用 LLM 归纳两套分类体系并输出 skill_voc.md 草稿。
     * 草稿保存到 SQLite app_state（key = skill_voc），同时返回文本内容。
     */
    public String generateSkillDraft() throws Exception {
        long endMs = Instant.now().toEpochMilli();
        List<Map<String, Object>> rawList = mysqlRepo.fetchVocRecords(VOC_START_MS, endMs);
        if (rawList.isEmpty()) throw new IllegalStateException("没有 VOC 数据");

        String systemPrompt = """
            你是极智嘉（Geek+）仓储机器人系统的售后事件分析专家。
            极智嘉系统包含：WMS/WES（仓库管理/执行系统）、RMS（机器人管理）、RCS（路径控制）、
            DMP（设备管理/急停）、IOP（IoT监控）、机器人硬件、服务器/网络、中间件（Nginx/MySQL/Redis）等组件。

            归纳分类体系时，请参考以下已知的主要问题大类（来自业务经验）：
            - 系统访问类：WMS/RMS页面无法访问，涉及网络连通性、服务器资源、应用进程、中间件等层面
            - 机器人整体异常类：全场机器人不动/批量掉线（紫灯）/走走停停，涉及RMS服务、任务调度、网络、急停、地图等
            - 急停恢复类：现场急停无法恢复，涉及系统版本相关的参数配置
            - 单台设备类：单台机器人/充电桩故障，涉及硬件、固件、软件层面
            以上为已知大类，实际数据中可能还有其他类别，请据实归纳，不必局限于此。
            """;

        String userPrompt = buildSkillDraftPrompt(rawList);
        log.info("VOC skill draft: sending {} records ({} chars) to LLM", rawList.size(), userPrompt.length());

        String raw = engine.chatCompletion(systemPrompt, userPrompt, 16000);

        // 从响应里提取 [SKILL_DRAFT]...[/SKILL_DRAFT] 或直接取全文
        String draft = extractBlock(raw, "SKILL_DRAFT");
        if (draft.isBlank()) draft = raw.trim();

        sqliteRepo.setState("skill_voc", draft);
        log.info("VOC skill draft saved ({} chars)", draft.length());
        return draft;
    }

    public String getSkillDraft() {
        return sqliteRepo.getState("skill_voc").orElse("");
    }

    public void saveSkillDraft(String content) {
        sqliteRepo.setState("skill_voc", content);
    }

    public String getFaultTreeSkill() {
        String stored = sqliteRepo.getState("skill_fault_tree").orElse("");
        return stored.isBlank() ? GEEKPLUS_ENV_KNOWLEDGE : stored;
    }

    public void saveFaultTreeSkill(String content) {
        sqliteRepo.setState("skill_fault_tree", content);
    }

    /**
     * 新增子分类时，自动将其同步到 skill_voc 的对应主分类表格中。
     * AI 生成一句话描述，然后以字符串插入方式（不调用全量 LLM）写入表格末尾。
     */
    public String syncNewSubcategoryToSkillVoc(String phenomenonMain, String phenomenonSub) throws Exception {
        String skill = getSkillDraft();
        if (skill.isBlank()) return "";

        // 生成一句话描述（小模型调用，约 1-2 秒）
        String descPrompt = "为极智嘉仓储机器人系统VOC分类新子分类「" + phenomenonSub
            + "」（归属「" + phenomenonMain + "」），生成15字以内的一句话描述，概括该类问题的核心特征。只输出描述文字，不要标点以外的任何内容。";
        String desc = engine.chatCompletion("你是极智嘉VOC分类专家", descPrompt, 200)
            .trim().replaceAll("^[\"']+|[\"']+$", "").trim();

        // 解析 E 编号和名称
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(E\\d+)\\s+(.+)$").matcher(phenomenonSub);
        String code, name;
        if (m.matches()) {
            code = m.group(1);
            name = m.group(2);
        } else {
            code = detectNextECode(skill, phenomenonMain);
            name = phenomenonSub;
        }

        String newRow = "| " + name + " | " + code + " | " + desc + " |";

        // 找到主分类章节并在表格末尾插入新行
        int sStart = skill.indexOf("### " + phenomenonMain);
        if (sStart == -1) {
            log.warn("syncNewSubcategoryToSkillVoc: section not found for [{}]", phenomenonMain);
            return desc;
        }
        int sEnd = skill.indexOf("\n---", sStart);
        if (sEnd == -1) sEnd = skill.length();

        String section = skill.substring(sStart, sEnd);
        String[] lines = section.split("\n");

        int lastTableLine = -1;
        for (int i = lines.length - 1; i >= 0; i--) {
            if (lines[i].startsWith("|")) { lastTableLine = i; break; }
        }
        if (lastTableLine == -1) {
            log.warn("syncNewSubcategoryToSkillVoc: no table found in section [{}]", phenomenonMain);
            return desc;
        }

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i <= lastTableLine; i++) sb.append(lines[i]).append("\n");
        sb.append(newRow).append("\n");
        for (int i = lastTableLine + 1; i < lines.length; i++) {
            sb.append(lines[i]);
            if (i < lines.length - 1) sb.append("\n");
        }

        String updated = skill.substring(0, sStart) + sb + skill.substring(sEnd);
        saveSkillDraft(updated);
        log.info("syncNewSubcategoryToSkillVoc: added [{} > {}] to skill_voc", phenomenonMain, phenomenonSub);
        return desc;
    }

    private String detectNextECode(String skill, String phenomenonMain) {
        int sStart = skill.indexOf("### " + phenomenonMain);
        if (sStart == -1) return "E1";
        int sEnd = skill.indexOf("\n---", sStart);
        if (sEnd == -1) sEnd = skill.length();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\|\\s*E(\\d+)\\s*\\|")
            .matcher(skill.substring(sStart, sEnd));
        int max = 0;
        while (m.find()) {
            int n = Integer.parseInt(m.group(1));
            if (n > max) max = n;
        }
        return "E" + (max + 1);
    }

    public String mergeFaultTreeSkill(String documentContent) throws Exception {
        String current = getFaultTreeSkill();
        String systemPrompt = """
            你是极智嘉（Geek+）仓储机器人系统的技术支持专家。
            你的任务是将补充文档的内容合并到现有故障排查知识库中。

            合并规则：
            1. 以【当前知识库】为基础，保持其完整结构和所有已有内容不变
            2. 找到补充文档对应的章节（如 P5、E5.x 等），将新内容补充或更新到该章节
            3. 若补充文档描述的是全新章节，在合适位置新增（保持 P 编号顺序）
            4. 保留所有具体可操作的命令、路径、参数名，不得泛化描述
            5. 直接输出更新后的完整故障排查知识库，不要有任何额外解释或说明
            """;
        String userPrompt = "【当前故障排查知识库（以此为基础，保持完整）】\n\n" + current
            + "\n\n---\n\n【补充文档（将此内容合并进上方知识库对应章节）】\n\n" + documentContent
            + "\n\n---\n\n请输出合并后的完整故障排查知识库：";
        // 注意：当前 fault-skill 知识库较大时（~50K tokens），合并输出会超出 chatCompletion
        // 默认 4000 上限被截断，返回可能为空字符串。这是网关 60s 硬上限的根本限制，
        // 需要分段合并设计来彻底解决（暂未实现）。
        return engine.chatCompletion(systemPrompt, userPrompt);
    }

    public String mergeSkillFromDocument(String documentContent) throws Exception {
        String currentSkill = getSkillDraft();
        String systemPrompt = """
            你是极智嘉（Geek+）仓储机器人系统的分析专家。
            你的任务是将一份新的业务补充文档合并到现有的VOC事件分类标准中。

            合并规则：
            1. 对于新文档中与现有分类有重叠的内容：增强和丰富现有分类的描述，不要重复出现相同内容
            2. 对于新文档中涉及的新故障类型或现象：在合适的位置添加新的分类条目
            3. 保持原有的格式和结构风格
            4. 不要删除现有分类标准中已有的内容
            5. 直接输出更新后的完整分类标准，不要有任何额外解释或说明
            """;
        String userPrompt = "【当前分类标准】\n\n" + currentSkill
            + "\n\n---\n\n【新补充文档】\n\n" + documentContent
            + "\n\n---\n\n请将新文档内容智能合并到当前分类标准中，输出更新后的完整分类标准：";
        return engine.chatCompletion(systemPrompt, userPrompt, 16000);
    }

    private String buildSkillDraftPrompt(List<Map<String, Object>> rawList) {
        StringBuilder sb = new StringBuilder();
        sb.append("""
            以下是 %d 条极智嘉仓储系统 VOC/RCA 事件的完整记录。
            请通读所有记录，然后归纳出两套独立的分类体系，并按指定格式输出一份分类 Skill 文件草稿。

            ## 输出要求

            1. **现象分类体系**：基于"发生了什么"（标题、问题描述、临时措施、事件说明字段）
               - 4-8 个一级类别，每个类别 2-5 个子类别
               - 分类名称要简洁、有业务意义

            2. **根因分类体系**：基于"为什么发生"（原因分析、进展措施、横向展开、措施标准化字段）
               - 4-8 个一级类别，每个类别 2-5 个子类别
               - 根因待补充（字段为空）的记录跳过，不影响归纳

            3. 输出格式：用 [SKILL_DRAFT]...[/SKILL_DRAFT] 包裹，内容是一份完整的 Markdown 文本，
               作为后续正式分类的 system prompt（skill_voc.md），要求：
               - 清晰定义每个类别的名称和描述
               - 标注分类依据字段（现象 vs 根因）
               - 包含输出 JSON 格式要求（用于正式分类阶段）

            ---

            ## 事件记录

            """.formatted(rawList.size()));

        for (Map<String, Object> row : rawList) {
            String no = str(row, "no");
            String title = clean(row, "title");
            String phenomenon = clean(row, "phenomenon");
            String tempMeasures = clean(row, "temp_measures");
            String reasonDesc = clean(row, "reason_desc");
            String causeAnalysis = clean(row, "cause_analysis");
            String progressMeasures = clean(row, "progress_measures");
            String horizontalExpansion = clean(row, "horizontal_expansion");
            String measuresStd = clean(row, "measures_standardization");

            sb.append("### ").append(no).append("\n");
            appendIfNotBlank(sb, "标题", title);
            appendIfNotBlank(sb, "问题描述", phenomenon);
            appendIfNotBlank(sb, "临时措施", tempMeasures);
            appendIfNotBlank(sb, "事件说明", reasonDesc);
            appendIfNotBlank(sb, "原因分析", causeAnalysis);
            appendIfNotBlank(sb, "进展措施", progressMeasures);
            appendIfNotBlank(sb, "横向展开", horizontalExpansion);
            appendIfNotBlank(sb, "措施标准化", measuresStd);
            sb.append("\n");
        }

        return sb.toString();
    }

    private String extractBlock(String text, String tag) {
        String open  = "[" + tag + "]";
        String close = "[/" + tag + "]";
        int s = text.indexOf(open);
        int e = text.indexOf(close);
        if (s >= 0 && e > s) return text.substring(s + open.length(), e).trim();
        return "";
    }

    // 从 LLM 响应中提取 JSON 数组，容忍 [RESULTS] 标签缺闭合、markdown 代码块等格式
    private String extractJsonArray(String raw) {
        // 1. 尝试匹配 [RESULTS]...[/RESULTS]
        Matcher m = RESULTS_PATTERN.matcher(raw);
        if (m.find()) {
            return cleanMarkdown(m.group(1).trim());
        }
        // 2. 剥掉所有 [RESULTS] / [/RESULTS] 标签后重试
        String stripped = raw.replaceAll("(?i)\\[/?RESULTS\\]", "").trim();
        stripped = cleanMarkdown(stripped);
        // 3. 找第一个 '[' 作为 JSON 数组起点（跳过前置说明文字）
        int start = stripped.indexOf('[');
        if (start > 0) stripped = stripped.substring(start);
        return stripped;
    }

    private String cleanMarkdown(String text) {
        return text.replaceAll("(?s)^```json\\s*", "").replaceAll("(?s)^```\\s*", "").replaceAll("```\\s*$", "").trim();
    }

    // ── Voc Troubleshoot Tree ─────────────────────────────────────────────

    public List<Map<String, Object>> getAllTreesMeta() {
        return sqliteRepo.getAllVocTreesMeta();
    }

    public Optional<Map<String, Object>> getTree(String phenomenonMain, String phenomenonSub) {
        return sqliteRepo.getVocTree(phenomenonMain, phenomenonSub);
    }

    public String generateTree(String phenomenonMain, String phenomenonSub) throws Exception {
        List<String> nos = sqliteRepo.getVocNosByPhenomenon(phenomenonMain, phenomenonSub);
        if (nos.isEmpty()) throw new IllegalArgumentException("该子类下暂无已分类记录");

        List<Map<String, Object>> records = mysqlRepo.fetchVocByNos(nos);

        StringBuilder userPrompt = new StringBuilder();
        userPrompt.append("以下是「").append(phenomenonMain).append(" > ").append(phenomenonSub)
                  .append("」类别下共 ").append(records.size()).append(" 条历史 VOC/RCA 记录的根因分析与处置经验：\n\n");

        int idx = 1;
        for (Map<String, Object> r : records) {
            String causeAnalysis    = str(r, "cause_analysis");
            String reasonDesc       = str(r, "reason_desc");
            String progressMeasures = str(r, "progress_measures");
            String horizontal       = str(r, "horizontal_expansion");
            String measuresStd      = str(r, "measures_standardization");
            String phenomenon       = str(r, "phenomenon");
            String tempMeasures     = str(r, "temp_measures");

            boolean hasContent = !causeAnalysis.isBlank() || !reasonDesc.isBlank()
                              || !progressMeasures.isBlank() || !horizontal.isBlank()
                              || !phenomenon.isBlank();
            if (!hasContent) continue;

            userPrompt.append("--- 记录 ").append(idx++).append("（").append(str(r, "no")).append("）---\n");
            if (!phenomenon.isBlank())       userPrompt.append("问题描述：").append(phenomenon).append("\n");
            if (!tempMeasures.isBlank())     userPrompt.append("临时措施：").append(tempMeasures).append("\n");
            if (!reasonDesc.isBlank())       userPrompt.append("原因描述：").append(reasonDesc).append("\n");
            if (!causeAnalysis.isBlank())    userPrompt.append("原因分析：").append(causeAnalysis).append("\n");
            if (!progressMeasures.isBlank()) userPrompt.append("进展措施：").append(progressMeasures).append("\n");
            if (!horizontal.isBlank())       userPrompt.append("横向展开：").append(horizontal).append("\n");
            if (!measuresStd.isBlank())      userPrompt.append("措施标准化：").append(measuresStd).append("\n");
            userPrompt.append("\n");
        }

        userPrompt.append("""
            请基于以上 %d 条历史记录，为「%s」子类生成结构化故障排查手册。
            直接输出 Markdown 文本，不要包裹在代码块中，按以下结构：

            ## 典型现象
            - 该子类的典型现象特征描述1
            - 特征描述2

            ## 通用处置步骤
            1. 不论根因如何的通用处置步骤1
            2. 步骤2

            ## 根因分析

            ### 根因1：[根因名称]（出现 N 次）
            **排查步骤**
            1. 具体可操作的步骤（引用上方知识库中的命令和路径）
            2. 步骤2

            **处置建议**
            处置方法描述

            ### 根因2：[根因名称]（出现 N 次）
            ...

            ## 预防措施
            - 横向展开建议或标准化措施1
            - 措施2

            要求：
            - 根因按出现频次从高到低排序
            - 排查步骤3-5条，具体可操作，引用知识库中的命令、日志路径、参数名
            - 内容实用，可直接指导现场操作
            - 仅输出 Markdown，不要 JSON，不要代码块标记
            """.formatted(records.size(), phenomenonSub));

        String skillContent = getSkillDraft();
        String faultTreeSkill = getFaultTreeSkill();
        String systemPrompt = (skillContent.isBlank() ? "" : skillContent + "\n\n")
            + faultTreeSkill + "\n"
            + """
            你是极智嘉仓储机器人系统的技术支持专家，请基于上述知识库和历史故障记录生成通用排查手册，用中文输出，格式清晰。
            生成 checkSteps 时，若涉及进程检查、日志查看、JVM诊断、急停恢复等操作，请直接使用上方故障排查知识库中的具体命令和路径，而非泛化描述。
            """;

        String content = engine.chatCompletion(systemPrompt, userPrompt.toString(), 16000);
        content = content.replaceAll("(?i)^```(?:markdown)?\\s*\\n?", "").replaceAll("\\n?```\\s*$", "").trim();
        sqliteRepo.saveVocTree(phenomenonMain, phenomenonSub, content, records.size());
        return content;
    }

    public Map<String, String> treeFromDocument(String phenomenonMain, String phenomenonSub, String documentContent) throws Exception {
        String faultTreeSkill = getFaultTreeSkill();
        String systemPrompt = faultTreeSkill + "\n你是极智嘉仓储机器人系统的技术支持专家，请用中文输出，格式清晰。";

        // 自动识别分类（main 或 sub 为空时）
        if (phenomenonMain.isBlank() || phenomenonSub.isBlank()) {
            List<String> existingMains = sqliteRepo.getAllVocTreesMeta().stream()
                .map(m -> (String) m.get("phenomenon_main")).filter(s -> s != null && !s.isBlank())
                .distinct().sorted().toList();
            String mainsHint = existingMains.isEmpty() ? "（暂无已有分类）"
                : String.join("、", existingMains);
            String detectPrompt = """
                请从以下故障排查文档中识别其所属的主分类和子分类。
                已有主分类供参考（尽量从中选择匹配的，格式如"P1 系统与服务不可用"）：%s
                若文档明显属于某个已有主分类，请直接使用已有分类名称；若是全新分类，自行命名（格式：P编号 分类名）。
                子分类为该文档具体描述的故障场景名称（简洁，10字以内）。
                严格按以下JSON格式输出，不要其他任何文字：
                {"phenomenonMain":"主分类","phenomenonSub":"子分类"}

                【文档内容（前2000字）】
                %s
                """.formatted(mainsHint, documentContent.substring(0, Math.min(2000, documentContent.length())));
            String detected = engine.chatCompletion(systemPrompt, detectPrompt, 200);
            try {
                detected = detected.replaceAll("(?i)^```(?:json)?\\s*\\n?", "").replaceAll("\\n?```\\s*$", "").trim();
                com.fasterxml.jackson.databind.JsonNode node = new com.fasterxml.jackson.databind.ObjectMapper().readTree(detected);
                if (phenomenonMain.isBlank())  phenomenonMain  = node.path("phenomenonMain").asText("").strip();
                if (phenomenonSub.isBlank())   phenomenonSub   = node.path("phenomenonSub").asText("").strip();
            } catch (Exception e) {
                log.warn("treeFromDocument: 自动识别分类失败: {}", e.getMessage());
            }
            if (phenomenonMain.isBlank()) phenomenonMain = "未分类";
            if (phenomenonSub.isBlank())  phenomenonSub  = "未命名子类";
        }

        Optional<Map<String, Object>> existing = sqliteRepo.getVocTree(phenomenonMain, phenomenonSub);
        String userPrompt;
        if (existing.isPresent() && existing.get().get("content") != null) {
            String existingContent = (String) existing.get().get("content");
            userPrompt = """
                请将新补充文档的内容合并到已有排查手册中。
                合并规则：
                1. 以【已有排查手册】为基础，保持其结构不变
                2. 将新文档中每个故障场景作为新根因补充到 ## 根因分析 中
                3. 若与现有根因内容重叠则合并丰富，不重复出现
                4. 保留所有具体命令、路径、参数名，不泛化描述
                5. 适当更新典型现象和通用处置步骤（如有新内容）
                直接输出完整排查手册 Markdown，不要代码块标记和多余文字。

                【已有排查手册】
                %s

                【新补充文档】
                %s
                """.formatted(existingContent, documentContent);
        } else {
            userPrompt = """
                请将以下故障排查文档转换为结构化排查手册 Markdown。
                文档中每个故障场景（如E5.1、E5.2等编号项）对应一个根因。
                直接输出 Markdown，不要代码块标记，按以下结构：

                ## 典型现象
                - 特征描述1

                ## 通用处置步骤
                1. 步骤1

                ## 根因分析

                ### 根因1：[名称]
                **排查步骤**
                1. 具体步骤

                **处置建议**
                处置方法

                ## 预防措施
                - 建议1

                【故障排查文档】
                %s
                """.formatted(documentContent);
        }

        String content = engine.chatCompletion(systemPrompt, userPrompt, 16000);
        content = content.replaceAll("(?i)^```(?:markdown)?\\s*\\n?", "").replaceAll("\\n?```\\s*$", "").trim();

        int recordCount = existing.map(m -> {
            Object rc = m.get("record_count");
            return rc instanceof Number ? ((Number) rc).intValue() : 0;
        }).orElse(0);
        sqliteRepo.saveVocTree(phenomenonMain, phenomenonSub, content, recordCount);

        return Map.of("content", content, "phenomenonMain", phenomenonMain, "phenomenonSub", phenomenonSub);
    }

    private String sanitizeTree(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String s = raw.replaceAll("(?i)^```(?:json)?\\s*\\n?", "")
                      .replaceAll("\\n?```\\s*$", "")
                      .trim();
        s = s.replaceAll(",\\s*([}\\]])", "$1");
        try {
            new ObjectMapper().readTree(s);
            return s;
        } catch (Exception e) {
            return null;
        }
    }

    public List<Map<String, String>> treeFromDocumentBatch(String documentContent) throws Exception {
        List<String> existingMains = sqliteRepo.getAllVocTreesMeta().stream()
            .map(m -> (String) m.get("phenomenon_main")).filter(s -> s != null && !s.isBlank())
            .distinct().sorted().toList();
        String mainsHint = existingMains.isEmpty() ? "（暂无）" : String.join("、", existingMains);

        String faultTreeSkill = getFaultTreeSkill();
        String systemPrompt = faultTreeSkill + "\n你是极智嘉仓储机器人系统的技术支持专家，请用中文输出。";

        // Step 1: 识别文档中各章节的边界和分类
        String detectSample = documentContent.substring(0, Math.min(8000, documentContent.length()));
        String detectPrompt = """
            分析以下故障排查文档，识别其中各个独立章节（每个章节对应一个主分类+子分类）。
            已有主分类供参考（优先匹配）：%s

            严格输出JSON数组，只输出数组，不要代码块标记和其他文字：
            [{"phenomenonMain":"P1 系统与服务不可用","phenomenonSub":"子分类名","startMarker":"该章节开头的标志性文字前20字"}]

            规则：
            - 若文档只有一个章节，返回一个元素的数组
            - startMarker 用于在原文中定位章节起始位置，取该章节第一行的前20个字符
            - 子分类名简洁，不超过15字

            【文档内容】
            %s
            """.formatted(mainsHint, detectSample);

        String detectRaw = engine.chatCompletion(systemPrompt, detectPrompt, 2000);
        detectRaw = detectRaw.replaceAll("(?i)^```(?:json)?\\s*\\n?", "").replaceAll("\\n?```\\s*$", "").trim();
        detectRaw = detectRaw.replaceAll(",\\s*([}\\]])", "$1");

        List<Map<String, Object>> sections;
        try {
            sections = new ObjectMapper().readValue(detectRaw, new TypeReference<>() {});
        } catch (Exception e) {
            log.warn("treeFromDocumentBatch: 章节检测解析失败，作为单章节处理: {}", e.getMessage());
            return List.of(treeFromDocument("", "", documentContent));
        }

        if (sections.isEmpty()) return List.of(treeFromDocument("", "", documentContent));

        // Step 2: 按 startMarker 切分文档
        List<int[]> ranges = new ArrayList<>();
        for (int i = 0; i < sections.size(); i++) {
            String marker = sections.get(i).get("startMarker") instanceof String s ? s.strip() : null;
            int start = (marker != null && !marker.isBlank()) ? documentContent.indexOf(marker) : -1;
            if (start < 0) start = (i == 0) ? 0 : ranges.get(i - 1)[1];
            String nextMarker = (i + 1 < sections.size() && sections.get(i + 1).get("startMarker") instanceof String nm) ? nm.strip() : null;
            int end = (nextMarker != null && !nextMarker.isBlank()) ? documentContent.indexOf(nextMarker) : documentContent.length();
            if (end <= start) end = documentContent.length();
            ranges.add(new int[]{start, end});
        }

        // Step 3: 逐章节生成排查树
        List<Map<String, String>> results = new ArrayList<>();
        for (int i = 0; i < sections.size(); i++) {
            String main = sections.get(i).getOrDefault("phenomenonMain", "") instanceof String m ? m.strip() : "";
            String sub  = sections.get(i).getOrDefault("phenomenonSub",  "") instanceof String s ? s.strip() : "";
            String sectionContent = documentContent.substring(ranges.get(i)[0], ranges.get(i)[1]).strip();
            try {
                Map<String, String> r = treeFromDocument(main, sub, sectionContent);
                results.add(Map.of("phenomenonMain", r.get("phenomenonMain"), "phenomenonSub", r.get("phenomenonSub"), "status", "ok"));
            } catch (Exception e) {
                log.error("treeFromDocumentBatch section [{}>{}] failed: {}", main, sub, e.getMessage());
                results.add(Map.of("phenomenonMain", main, "phenomenonSub", sub, "status", "error", "error", e.getMessage()));
            }
        }
        return results;
    }

    // ── Per-VOC AI Troubleshoot ───────────────────────────────────────────

    public String troubleshootVoc(String no) throws Exception {
        Map<String, Object> row = mysqlRepo.fetchVocByNo(no);
        if (row == null) throw new IllegalArgumentException("VOC记录不存在: " + no);

        String title               = str(row, "title");
        String phenomenon          = str(row, "phenomenon");
        String process             = str(row, "process");
        String tempMeasures        = str(row, "temp_measures");
        String reasonDesc          = str(row, "reason_desc");
        String causeAnalysis       = str(row, "cause_analysis");
        String progressMeasures    = str(row, "progress_measures");
        String horizontalExpansion = str(row, "horizontal_expansion");
        String measuresStd         = str(row, "measures_standardization");
        String region              = str(row, "region");
        String projectName         = str(row, "project_name");
        String productLine         = str(row, "product_line");
        String level               = str(row, "level");

        boolean hasRootCause = !causeAnalysis.isBlank() || !reasonDesc.isBlank()
                            || !progressMeasures.isBlank() || !horizontalExpansion.isBlank();

        // Build VOC record description (reused in both identification and diagnosis)
        StringBuilder vocDesc = new StringBuilder();
        vocDesc.append("## 工单基本信息\n");
        vocDesc.append("- 编号：").append(no).append("\n");
        if (!region.isBlank())      vocDesc.append("- 大区：").append(region).append("\n");
        if (!projectName.isBlank()) vocDesc.append("- 项目：").append(projectName).append("\n");
        if (!productLine.isBlank()) vocDesc.append("- 产品线：").append(productLine).append("\n");
        if (!level.isBlank())       vocDesc.append("- 等级：").append(level).append("\n");
        vocDesc.append("\n## 现象描述\n");
        if (!title.isBlank())       vocDesc.append("**标题**：").append(title).append("\n\n");
        if (!phenomenon.isBlank())  vocDesc.append("**问题描述**：").append(phenomenon).append("\n\n");
        if (!process.isBlank())     vocDesc.append("**处理过程**：").append(process).append("\n\n");
        if (!tempMeasures.isBlank()) vocDesc.append("**临时措施**：").append(tempMeasures).append("\n\n");
        if (hasRootCause) {
            vocDesc.append("## 根因信息\n");
            if (!reasonDesc.isBlank())         vocDesc.append("**原因描述**：").append(reasonDesc).append("\n\n");
            if (!causeAnalysis.isBlank())       vocDesc.append("**原因分析**：").append(causeAnalysis).append("\n\n");
            if (!progressMeasures.isBlank())    vocDesc.append("**进展措施**：").append(progressMeasures).append("\n\n");
            if (!horizontalExpansion.isBlank()) vocDesc.append("**横向展开**：").append(horizontalExpansion).append("\n\n");
            if (!measuresStd.isBlank())         vocDesc.append("**措施标准化**：").append(measuresStd).append("\n\n");
        }

        // ── Step 1: 确定使用哪棵排查树 ────────────────────────────────────────
        String treeMain = null, treeSub = null, treeContent = null;

        // 优先使用已分类的 phenomenon_sub 对应的树
        Map<String, String> phen = sqliteRepo.getVocPhenomenon(no);
        if (!phen.isEmpty() && !phen.get("sub").isBlank()) {
            Optional<Map<String, Object>> treeOpt = sqliteRepo.getVocTree(phen.get("main"), phen.get("sub"));
            if (treeOpt.isPresent()) {
                Object c = treeOpt.get().get("content");
                if (c != null && !c.toString().isBlank()) {
                    treeMain = phen.get("main");
                    treeSub  = phen.get("sub");
                    treeContent = c.toString();
                }
            }
        }

        // 若已分类子类无树，用 AI 从现有树列表中识别最匹配的子类
        if (treeContent == null) {
            List<Map<String, Object>> allTrees = sqliteRepo.getAllVocTreesMeta();
            if (!allTrees.isEmpty()) {
                StringBuilder catList = new StringBuilder();
                allTrees.forEach(t -> catList.append("- ").append(t.get("phenomenon_sub")).append("\n"));
                String identifyPrompt = "以下是已有故障排查树的子类列表：\n" + catList
                    + "\n请判断以下工单最可能属于哪个子类，仅输出该子类名称（完整字符串），无合适匹配则输出【无】。\n\n"
                    + vocDesc;
                String identified = engine.chatCompletion(
                    "你是极智嘉仓储机器人系统技术专家，请从列表中匹配最贴合的子类，仅输出名称。",
                    identifyPrompt, 200).trim();
                log.info("troubleshootVoc [{}]: AI identified tree category = [{}]", no, identified);
                for (Map<String, Object> t : allTrees) {
                    String sub = t.get("phenomenon_sub").toString();
                    if (identified.contains(sub)) {
                        Optional<Map<String, Object>> treeOpt = sqliteRepo.getVocTree(
                            t.get("phenomenon_main").toString(), sub);
                        if (treeOpt.isPresent()) {
                            Object c = treeOpt.get().get("content");
                            if (c != null && !c.toString().isBlank()) {
                                treeMain = t.get("phenomenon_main").toString();
                                treeSub  = sub;
                                treeContent = c.toString();
                            }
                        }
                        break;
                    }
                }
            }
        }

        // ── Step 2: 构建 prompt 并调用 LLM ────────────────────────────────────
        String skillContent = getSkillDraft();
        String treeSection  = treeContent != null ? formatTreeForPrompt(treeContent, treeSub) : "";

        String systemPrompt = (skillContent.isBlank() ? "" : skillContent + "\n\n")
            + (treeSection.isBlank() ? "" : treeSection + "\n\n")
            + getFaultTreeSkill() + "\n"
            + "你是极智嘉仓储机器人系统的技术支持专家。"
            + (treeSection.isBlank()
                ? "尚无针对此类问题的专属排查手册，请直接运用你的通用技术知识和仓储机器人领域经验进行诊断分析，给出完整的排查建议。"
                : "请以上方故障排查手册为主要依据进行诊断，同时结合你的通用技术知识进行补充说明；若手册内容不足以覆盖该问题，可直接运用通用知识给出完整建议。")
            + "用中文回答，格式清晰。";

        StringBuilder userPrompt = new StringBuilder();
        userPrompt.append("请对以下工单进行故障排查诊断分析。\n\n");
        userPrompt.append(vocDesc);

        if (!treeSection.isBlank()) {
            userPrompt.append("""
                ## 诊断输出要求（请结合上方故障排查手册）
                1. **现象确认**：该工单的现象是否符合排查手册中的典型特征？逐条对照说明匹配情况
                2. **根因定位**：对照排查手册的根因列表，推断最可能的 1-2 个根因，并说明依据
                3. **排查步骤**：根据匹配的根因，列出应优先执行的具体排查步骤（编号）
                4. **处置建议**：参考排查手册的处置方案，结合本工单实际情况给出建议
                5. **补充说明**：本工单的特殊情况或额外注意点（如有）
                """);
        } else if (hasRootCause) {
            userPrompt.append("""
                ## 输出要求
                根因字段已有内容，请基于记录内容输出以下结构：
                1. **问题定性**：用1-2句话概括这个问题的核心现象和根因
                2. **根因确认**：根据记录中的原因分析，明确指出根因类别和具体原因
                3. **排查验证步骤**：从记录的处置过程提炼出可复用的排查步骤（3-5步，编号列出）
                4. **解决方案**：本次实际采用的解决方案
                5. **预防措施**：横向展开和标准化建议（如有）
                6. **同类问题排查建议**：下次遇到类似现象时，优先检查哪几点
                """);
        } else {
            userPrompt.append("""
                ## 输出要求
                根因字段尚未填写，请基于现象描述结合分类知识库进行推断，输出以下结构：
                1. **问题定性**：用1-2句话概括这个问题的核心现象
                2. **可能根因推断**：列出2-4个最可能的根因（参考知识库的根因分类体系），每项说明推断依据
                3. **建议排查步骤**：针对上述可能根因，给出优先级排序的排查步骤（编号列出）
                4. **临时缓解措施建议**：在根因确认前可采取的临时措施
                5. **需要收集的信息**：排查时需要现场提供哪些日志/截图/数据
                """);
        }

        return engine.chatCompletion(systemPrompt.strip(), userPrompt.toString(), 4000);
    }

    @SuppressWarnings("unchecked")
    private String formatTreeForPrompt(String treeContent, String sub) {
        // New format: markdown — inject directly
        String trimmed = treeContent == null ? "" : treeContent.trim();
        if (!trimmed.startsWith("{")) {
            return "## 故障排查手册：" + sub + "\n\n" + trimmed;
        }
        // Legacy JSON format — convert to readable markdown for prompt
        try {
            ObjectMapper mapper = new ObjectMapper();
            Map<String, Object> tree = mapper.readValue(treeContent, new TypeReference<Map<String, Object>>() {});
            StringBuilder sb = new StringBuilder();
            sb.append("## 故障排查手册：").append(sub).append("\n\n");

            List<String> symptoms = (List<String>) tree.get("typicalSymptoms");
            if (symptoms != null && !symptoms.isEmpty()) {
                sb.append("### 典型特征\n");
                symptoms.forEach(s -> sb.append("- ").append(s).append("\n"));
                sb.append("\n");
            }

            List<Map<String, Object>> causes = (List<Map<String, Object>>) tree.get("rootCauses");
            if (causes != null && !causes.isEmpty()) {
                sb.append("### 根因列表（按历史频次排序）\n\n");
                for (int i = 0; i < causes.size(); i++) {
                    Map<String, Object> cause = causes.get(i);
                    String name = (String) cause.get("name");
                    Object freq = cause.get("frequency");
                    sb.append(i + 1).append(". **").append(name).append("**");
                    if (freq != null) sb.append("（历史 ").append(freq).append(" 次）");
                    sb.append("\n");
                    List<String> steps = (List<String>) cause.get("checkSteps");
                    if (steps != null && !steps.isEmpty()) {
                        sb.append("   排查步骤：\n");
                        for (int j = 0; j < steps.size(); j++)
                            sb.append("   ").append(j + 1).append(". ").append(steps.get(j)).append("\n");
                    }
                    String resolution = (String) cause.get("resolution");
                    if (resolution != null && !resolution.isBlank())
                        sb.append("   处置方案：").append(resolution).append("\n");
                    sb.append("\n");
                }
            }

            List<String> generalSteps = (List<String>) tree.get("generalSteps");
            if (generalSteps != null && !generalSteps.isEmpty()) {
                sb.append("### 通用处置步骤\n");
                for (int i = 0; i < generalSteps.size(); i++)
                    sb.append(i + 1).append(". ").append(generalSteps.get(i)).append("\n");
                sb.append("\n");
            }

            List<String> prevention = (List<String>) tree.get("prevention");
            if (prevention != null && !prevention.isEmpty()) {
                sb.append("### 预防措施\n");
                prevention.forEach(p -> sb.append("- ").append(p).append("\n"));
            }

            return sb.toString();
        } catch (Exception e) {
            log.warn("formatTreeForPrompt failed for [{}]: {}", sub, e.getMessage());
            return "## 故障排查手册：" + sub + "\n\n" + treeContent;
        }
    }

    /**
     * 根据用户输入的问题描述，匹配排查树并生成诊断建议。
     * 不依赖具体工单号，直接基于用户提供的文字信息。
     */
    public Map<String, String> diagnoseIssue(String project, String warehouse,
                                              String device, String system, String problem) throws Exception {
        // Build problem description
        StringBuilder desc = new StringBuilder();
        if (project != null && !project.isBlank())   desc.append("- 项目：").append(project).append("\n");
        if (warehouse != null && !warehouse.isBlank()) desc.append("- 仓库：").append(warehouse).append("\n");
        if (device != null && !device.isBlank())     desc.append("- 设备：").append(device).append("\n");
        if (system != null && !system.isBlank())     desc.append("- 系统：").append(system).append("\n");
        desc.append("- 问题描述：").append(problem);

        // Step 1: identify best matching tree
        String treeMain = null, treeSub = null, treeContent = null;
        List<Map<String, Object>> allTrees = sqliteRepo.getAllVocTreesMeta();
        if (!allTrees.isEmpty()) {
            StringBuilder catList = new StringBuilder();
            allTrees.forEach(t -> catList.append("- ").append(t.get("phenomenon_main"))
                .append(" > ").append(t.get("phenomenon_sub")).append("\n"));
            String identifyPrompt = "以下是已有故障排查树的分类列表：\n" + catList
                + "\n请判断以下问题最可能属于哪个子类，仅输出该子类名称（完整字符串），无合适匹配则输出【无】。\n\n"
                + desc;
            String identified = engine.chatCompletion(
                "你是极智嘉仓储机器人系统技术专家，请从列表中匹配最贴合的子类，仅输出子类名称。",
                identifyPrompt).trim();
            log.info("diagnoseIssue: AI identified tree category = [{}]", identified);
            for (Map<String, Object> t : allTrees) {
                String sub = t.get("phenomenon_sub").toString();
                if (identified.contains(sub)) {
                    Optional<Map<String, Object>> treeOpt = sqliteRepo.getVocTree(
                        t.get("phenomenon_main").toString(), sub);
                    if (treeOpt.isPresent()) {
                        Object c = treeOpt.get().get("content");
                        if (c != null && !c.toString().isBlank()) {
                            treeMain = t.get("phenomenon_main").toString();
                            treeSub  = sub;
                            treeContent = c.toString();
                        }
                    }
                    break;
                }
            }
        }

        // Step 2: build prompt and call LLM
        String skillContent = getSkillDraft();
        String treeSection  = treeContent != null ? formatTreeForPrompt(treeContent, treeSub) : "";

        String systemPrompt = (skillContent.isBlank() ? "" : skillContent + "\n\n")
            + (treeSection.isBlank() ? "" : treeSection + "\n\n")
            + getFaultTreeSkill() + "\n"
            + "你是极智嘉仓储机器人系统的技术支持专家。"
            + (treeSection.isBlank()
                ? "尚无针对此类问题的专属排查手册，请直接运用你的通用技术知识和仓储机器人领域经验进行诊断分析，给出完整的排查建议。"
                : "请以上方故障排查手册为主要依据进行诊断，同时结合你的通用技术知识进行补充说明；若手册内容不足以覆盖该问题，可直接运用通用知识给出完整建议。")
            + "用中文回答，格式清晰，语言简洁实用。";

        String userPrompt = "请对以下问题进行故障排查诊断：\n\n" + desc + "\n\n"
            + (treeSection.isBlank()
                ? """
                  ## 输出要求
                  1. **问题定性**：概括该问题的核心现象和可能类型
                  2. **可能根因**：列出 2-4 个最可能的根因，每项说明推断依据
                  3. **排查步骤**：针对上述根因，给出优先级排序的排查步骤（编号）
                  4. **处置建议**：可立即采取的措施
                  5. **需收集的信息**：排查时需要现场提供的日志/截图/数据
                  """
                : """
                  ## 输出要求（请结合上方故障排查手册）
                  1. **现象确认**：问题是否符合排查手册中的典型特征？简要说明匹配情况
                  2. **根因定位**：对照排查手册的根因列表，推断最可能的 1-2 个根因及依据
                  3. **排查步骤**：根据匹配的根因，列出应优先执行的具体排查步骤（编号）
                  4. **处置建议**：参考排查手册的处置方案，结合本问题实际情况给出建议
                  5. **注意事项**：特殊情况或额外注意点（如有）
                  """);

        String content = engine.chatCompletion(systemPrompt.strip(), userPrompt);

        Map<String, String> result = new java.util.LinkedHashMap<>();
        result.put("content", content);
        result.put("matchedMain", treeMain != null ? treeMain : "");
        result.put("matchedSub",  treeSub  != null ? treeSub  : "");
        return result;
    }

}
