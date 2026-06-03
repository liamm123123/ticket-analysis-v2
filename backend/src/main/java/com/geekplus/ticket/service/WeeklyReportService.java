package com.geekplus.ticket.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.util.TokenUsageHolder;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.extern.slf4j.Slf4j;
import okhttp3.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
public class WeeklyReportService {

    private final SQLiteRepository sqliteRepo;
    private final MySQLRepository mysqlRepo;
    private final ObjectMapper mapper = new ObjectMapper();
    private final OkHttpClient http = new OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build();

    @Value("${llm.api-key:}")
    private String apiKey;

    @Value("${llm.base-url:https://aigw.gino.plus}")
    private String baseUrl;

    @Value("${llm.model.freeform:gpt-5.5}")
    private String model;

    public WeeklyReportService(SQLiteRepository sqliteRepo, MySQLRepository mysqlRepo) {
        this.sqliteRepo = sqliteRepo;
        this.mysqlRepo = mysqlRepo;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> saveReport(long userId, Map<String, Object> body) {
        String yearWeek = (String) body.get("yearWeek");
        String nextWeekPlan = (String) body.getOrDefault("nextWeekPlan", "");
        List<Map<String, Object>> items = (List<Map<String, Object>>) body.getOrDefault("items", List.of());

        Long reportId = sqliteRepo.upsertWeeklyReport(userId, yearWeek, nextWeekPlan);
        if (reportId == null) {
            throw new RuntimeException("Failed to upsert weekly report");
        }
        sqliteRepo.deleteWeeklyReportItems(reportId);
        for (int i = 0; i < items.size(); i++) {
            Map<String, Object> item = items.get(i);
            sqliteRepo.insertWeeklyReportItem(
                reportId,
                (String) item.getOrDefault("category", ""),
                (String) item.getOrDefault("keyGoal", ""),
                (String) item.getOrDefault("content", ""),
                (String) item.getOrDefault("currentProgress", ""),
                (String) item.getOrDefault("completionTime", ""),
                (String) item.getOrDefault("status", ""),
                i
            );
        }
        return Map.of("success", true, "reportId", reportId);
    }

    public Map<String, Object> getMyReport(long userId, String yearWeek) {
        Optional<Map<String, Object>> reportOpt = sqliteRepo.findWeeklyReport(userId, yearWeek);
        if (reportOpt.isEmpty()) {
            return Map.of("yearWeek", yearWeek, "nextWeekPlan", "", "items", List.of());
        }
        Map<String, Object> report = reportOpt.get();
        long reportId = ((Number) report.get("id")).longValue();
        List<Map<String, Object>> items = sqliteRepo.findWeeklyReportItems(reportId);
        Map<String, Object> result = new LinkedHashMap<>(report);
        result.put("items", items);
        return result;
    }

    public List<Map<String, Object>> getAllReports(String yearWeek) {
        List<Map<String, Object>> reports = sqliteRepo.findAllWeeklyReports(yearWeek);
        List<Map<String, Object>> result = new ArrayList<>();
        for (Map<String, Object> report : reports) {
            long reportId = ((Number) report.get("id")).longValue();
            List<Map<String, Object>> items = sqliteRepo.findWeeklyReportItems(reportId);
            Map<String, Object> entry = new LinkedHashMap<>(report);
            entry.put("items", items);
            result.add(entry);
        }
        return result;
    }

    private static final Map<String, String> STATUS_LABELS = Map.of(
        "sys_tbp", "待排查",
        "sys_rdp", "研发处理中",
        "sys_sip", "解决实施中",
        "sys_hol", "搁置",
        "sys_comp", "已完成",
        "sys_cls", "已关闭",
        "sys_pdp", "产品处理中"
    );

    public List<Map<String, Object>> getProblemsForWeeklyReport(String email, String yearWeek) {
        long[] range = weekToMillisRange(yearWeek);
        List<Map<String, Object>> rows = mysqlRepo.fetchProblemsByEmailAndWeek(email, range[0], range[1]);
        return rows.stream().map(row -> {
            Map<String, Object> r = new LinkedHashMap<>(row);
            String status = (String) row.get("status");
            r.put("statusLabel", STATUS_LABELS.getOrDefault(status, status != null ? status : ""));
            return r;
        }).toList();
    }

    private long[] weekToMillisRange(String yearWeek) {
        String[] parts = yearWeek.split("-W");
        int year = Integer.parseInt(parts[0]);
        int week = Integer.parseInt(parts[1]);
        ZoneId zone = ZoneId.of("Asia/Shanghai");
        // ISO week 1 always contains Jan 4; Monday of week 1 + (week-1)*7 days
        LocalDate jan4 = LocalDate.of(year, 1, 4);
        LocalDate monday = jan4.with(DayOfWeek.MONDAY).plusWeeks(week - 1);
        long startMs = monday.atStartOfDay(zone).toInstant().toEpochMilli();
        long endMs = monday.plusWeeks(1).atStartOfDay(zone).toInstant().toEpochMilli();
        return new long[]{startMs, endMs};
    }

    public Map<String, Object> generateSummary(String yearWeek) {
        List<Map<String, Object>> allReports = getAllReports(yearWeek);
        if (allReports.isEmpty()) {
            return Map.of("summary", "本周暂无成员提交周报。");
        }

        String prompt = buildSummaryPrompt(yearWeek, allReports);
        String summary = callLlm(prompt);
        if (summary == null || summary.isBlank()) {
            summary = "AI 汇总生成失败，请检查 LLM 配置后重试。";
        }
        sqliteRepo.upsertWeeklyReportSummary(yearWeek, summary);
        return Map.of("yearWeek", yearWeek, "summary", summary);
    }

    public Map<String, Object> getSummary(String yearWeek) {
        return sqliteRepo.findWeeklyReportSummary(yearWeek)
            .orElse(Map.of("yearWeek", yearWeek, "summary", ""));
    }

    @SuppressWarnings("unchecked")
    private String buildSummaryPrompt(String yearWeek, List<Map<String, Object>> reports) {
        StringBuilder sb = new StringBuilder();
        sb.append("以下是系统服务团队 ").append(yearWeek).append(" 的全员周报内容，请帮我整理汇总一份团队周报。\n");
        sb.append("要求：按团队整体工作归纳，突出本周重点工作、主要问题和风险、下周计划；语言简洁专业。\n\n");

        for (Map<String, Object> report : reports) {
            String name = (String) report.getOrDefault("user_name", "未知");
            String nextWeekPlan = (String) report.getOrDefault("next_week_plan", "");
            List<Map<String, Object>> items = (List<Map<String, Object>>) report.getOrDefault("items", List.of());

            sb.append("## ").append(name).append("\n");
            for (Map<String, Object> item : items) {
                String category = (String) item.getOrDefault("category", "");
                String keyGoal = (String) item.getOrDefault("key_goal", "");
                String content = (String) item.getOrDefault("content", "");
                String currentProgress = (String) item.getOrDefault("current_progress", "");
                String completionTime = (String) item.getOrDefault("completion_time", "");
                String status = (String) item.getOrDefault("status", "");
                if (!category.isBlank() || !content.isBlank() || !keyGoal.isBlank()) {
                    sb.append("**").append(category.isBlank() ? keyGoal : category).append("**");
                    if (!status.isBlank()) sb.append("（").append(status).append("）");
                    if (!completionTime.isBlank()) sb.append("【完成时间：").append(completionTime).append("】");
                    sb.append("\n");
                    if (!keyGoal.isBlank()) sb.append("关键目标：").append(keyGoal).append("\n");
                    if (!content.isBlank()) sb.append("工作内容：").append(content).append("\n");
                    if (!currentProgress.isBlank()) sb.append("当前进展：").append(currentProgress).append("\n");
                    sb.append("\n");
                }
            }
            if (!nextWeekPlan.isBlank()) {
                sb.append("**下周工作计划**\n").append(nextWeekPlan).append("\n\n");
            }
            sb.append("---\n\n");
        }
        return sb.toString();
    }

    private String callLlm(String userPrompt) {
        if (apiKey == null || apiKey.isBlank()) {
            log.warn("LLM API key not set, cannot generate summary");
            return null;
        }
        try {
            String url = baseUrl.endsWith("/") ? baseUrl + "v1/chat/completions"
                                               : baseUrl + "/v1/chat/completions";
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("max_tokens", 2048);
            body.put("messages", List.of(
                Map.of("role", "system", "content", "你是极智嘉（Geek+）的团队管理助手。极智嘉是一家专注于仓储机器人与智能仓储系统的科技公司，主要产品包括料箱机器人、四向车、拣选机器人等，为全球零售、电商、制造业客户提供仓储自动化解决方案。当前团队负责售后服务与系统支持，日常工作涉及客户工单排查、系统升级、项目交付支持等。请基于这一背景，专业地整理和汇总团队工作周报。"),
                Map.of("role", "user", "content", userPrompt)
            ));

            Request request = new Request.Builder()
                .url(url)
                .addHeader("Authorization", "Bearer " + apiKey)
                .addHeader("content-type", "application/json")
                .post(RequestBody.create(mapper.writeValueAsString(body), MediaType.parse("application/json")))
                .build();

            try (Response response = http.newCall(request).execute()) {
                String responseBody = response.body() != null ? response.body().string() : "";
                if (!response.isSuccessful()) {
                    log.error("LLM API error {}: {}", response.code(), responseBody);
                    return null;
                }
                JsonNode json = mapper.readTree(responseBody);
                JsonNode usage = json.path("usage");
                if (!usage.isMissingNode()) {
                    long total = usage.path("total_tokens").asLong(0);
                    if (total == 0) total = usage.path("prompt_tokens").asLong(0) + usage.path("completion_tokens").asLong(0);
                    if (total > 0) TokenUsageHolder.add(total);
                }
                return json.path("choices").path(0).path("message").path("content").asText("");
            }
        } catch (Exception e) {
            log.error("LLM call failed", e);
            return null;
        }
    }
}
