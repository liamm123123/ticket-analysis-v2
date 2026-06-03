package com.geekplus.ticket.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.util.TokenUsageHolder;
import lombok.extern.slf4j.Slf4j;
import okhttp3.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import org.springframework.core.io.ClassPathResource;
import java.io.InputStream;
import java.util.*;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
public class ClassificationEngine {

    @Value("${llm.api-key:}")
    private String apiKey;

    @Value("${llm.base-url:https://api.openai.com}")
    private String baseUrl;

    @Value("${llm.model.cached:claude-sonnet-4-6}")
    private String modelCached;

    @Value("${llm.model.freeform:gpt-5.5}")
    private String modelFreeform;

    @Autowired
    private SQLiteRepository sqliteRepo;

    private final ObjectMapper mapper = new ObjectMapper();
    private final OkHttpClient http = new OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS)
        .build();

    private String normalizeBaseUrl(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    private List<Map<String, Object>> buildSystemBlockWithCache(String text) {
        return List.of(Map.of(
            "type", "text",
            "text", text,
            "cache_control", Map.of("type", "ephemeral")
        ));
    }

    private void logUsage(JsonNode usage, String tag, String model) {
        if (usage == null || usage.isMissingNode()) return;
        long input = usage.path("prompt_tokens").asLong(0);
        long output = usage.path("completion_tokens").asLong(0);
        long total = usage.path("total_tokens").asLong(0);
        if (total == 0) total = input + output;
        if (total > 0) TokenUsageHolder.add(total);
        log.info("[LLM {}] model={} input={} output={} total={}", tag, model, input, output, total);
    }

    // ── Skill v2 (纯语义分类) ─────────────────────────────────────────────

    private volatile String skillV2Cache = null;

    public void clearSkillV2Cache() {
        this.skillV2Cache = null;
    }

    public String loadSkillV2() {
        if (skillV2Cache != null) return skillV2Cache;
        // 1. Try app_state (allows runtime updates)
        try {
            Optional<String> stored = sqliteRepo.getState("skill_v2");
            if (stored.isPresent() && !stored.get().isBlank()) {
                skillV2Cache = stored.get();
                log.info("Loaded skill_v2 from app_state ({} chars)", skillV2Cache.length());
                return skillV2Cache;
            }
        } catch (Exception e) {
            log.warn("Failed to load skill_v2 from app_state: {}", e.getMessage());
        }
        // 2. Fallback to classpath
        try {
            InputStream is = new ClassPathResource("skill_v2.md").getInputStream();
            skillV2Cache = new String(is.readAllBytes(), StandardCharsets.UTF_8);
            log.info("Loaded skill_v2 from classpath ({} chars)", skillV2Cache.length());
            return skillV2Cache;
        } catch (Exception e) {
            log.error("Failed to load skill_v2.md: {}", e.getMessage());
            return "你是工单分类专家，请对工单进行分类分析。";
        }
    }

    // ── Skill v2 DeepSeek（宽松新分类规则版）────────────────────────────────

    private volatile String skillV2DeepSeekCache = null;

    public void clearSkillV2DeepSeekCache() {
        this.skillV2DeepSeekCache = null;
    }

    public String loadSkillV2DeepSeek() {
        if (skillV2DeepSeekCache != null) return skillV2DeepSeekCache;
        try {
            Optional<String> stored = sqliteRepo.getState("skill_v2_deepseek");
            if (stored.isPresent() && !stored.get().isBlank()) {
                skillV2DeepSeekCache = stored.get();
                log.info("Loaded skill_v2_deepseek from app_state ({} chars)", skillV2DeepSeekCache.length());
                return skillV2DeepSeekCache;
            }
        } catch (Exception e) {
            log.warn("Failed to load skill_v2_deepseek from app_state: {}", e.getMessage());
        }
        try {
            InputStream is = new ClassPathResource("skill_v2_deepseek.md").getInputStream();
            skillV2DeepSeekCache = new String(is.readAllBytes(), StandardCharsets.UTF_8);
            log.info("Loaded skill_v2_deepseek from classpath ({} chars)", skillV2DeepSeekCache.length());
            return skillV2DeepSeekCache;
        } catch (Exception e) {
            log.error("Failed to load skill_v2_deepseek.md: {}", e.getMessage());
            return loadSkillV2();
        }
    }

    /**
     * 使用 skill_v2.md 作为 system prompt，对一批工单进行语义分类。
     * 走 cached 路径：claude-sonnet-4-6 + cache_control，节省重复 system prompt 的 token。
     * 返回原始 LLM 响应文本（含 [RESULTS] 和 [SKILL_DELTA] 块）。
     */
    public String llmClassifyV2Batch(List<Map<String, Object>> batch) throws Exception {
        String systemPrompt = loadSkillV2();

        StringBuilder userMsg = new StringBuilder();
        for (int i = 0; i < batch.size(); i++) {
            Map<String, Object> t = batch.get(i);
            userMsg.append(i + 1).append(". ")
                   .append("工单号：").append(t.getOrDefault("no", "")).append("\n")
                   .append("标题：").append(t.getOrDefault("title", "")).append("\n")
                   .append("描述：").append(t.getOrDefault("description", "")).append("\n")
                   .append("原因分析：").append(t.getOrDefault("caseAnalysis", "")).append("\n")
                   .append("解决方法：").append(t.getOrDefault("resolveMethod", "")).append("\n")
                   .append("产品线：").append(t.getOrDefault("productLine", "")).append("\n\n");
        }

        return doCachedCompletion(systemPrompt, userMsg.toString().strip(), 16000, "classify");
    }

    /**
     * 走 cached 路径的通用接口：用 Claude Sonnet + cache_control。
     * 适用于 system prompt 固定、批量循环调用的场景（如 VOC 阶段一/二分类）。
     */
    public String chatCompletionCached(String systemPrompt, String userPrompt) throws Exception {
        return doCachedCompletion(systemPrompt, userPrompt, null, "voc-cached");
    }

    public String chatCompletionCached(String systemPrompt, String userPrompt, int maxTokens) throws Exception {
        return doCachedCompletion(systemPrompt, userPrompt, maxTokens > 0 ? maxTokens : null, "voc-cached");
    }

    private String doCachedCompletion(String systemPrompt, String userPrompt, Integer maxTokens, String tag) throws Exception {
        if (apiKey == null || apiKey.isBlank()) throw new IllegalStateException("LLM_API_KEY not configured");

        // Anthropic 原生 /v1/messages 端点（OpenAI 兼容层会吞掉 cache_control，必须用原生格式）
        Map<String, Object> requestBody = new LinkedHashMap<>();
        requestBody.put("model", modelCached);
        requestBody.put("max_tokens", maxTokens != null ? maxTokens : 8000);
        requestBody.put("system", buildSystemBlockWithCache(systemPrompt));
        requestBody.put("messages", List.of(
            Map.of("role", "user", "content", userPrompt)
        ));

        Request request = new Request.Builder()
            .url(normalizeBaseUrl(baseUrl) + "/v1/messages")
            .addHeader("Authorization", "Bearer " + apiKey)
            .addHeader("anthropic-version", "2023-06-01")
            .addHeader("content-type", "application/json")
            .post(RequestBody.create(mapper.writeValueAsString(requestBody), MediaType.parse("application/json")))
            .build();

        try (Response response = http.newCall(request).execute()) {
            String body = response.body() != null ? response.body().string() : "";
            if (!response.isSuccessful()) {
                throw new RuntimeException("LLM API error " + response.code() + ": " + body);
            }
            JsonNode json = mapper.readTree(body);
            logAnthropicUsage(json.path("usage"), tag, modelCached);
            // Anthropic 原生格式：content 是数组，取第一个 text block
            return json.path("content").path(0).path("text").asText("");
        }
    }

    private void logAnthropicUsage(JsonNode usage, String tag, String model) {
        if (usage == null || usage.isMissingNode()) return;
        long input = usage.path("input_tokens").asLong(0);
        long output = usage.path("output_tokens").asLong(0);
        long cacheRead = usage.path("cache_read_input_tokens").asLong(0);
        long cacheWrite = usage.path("cache_creation_input_tokens").asLong(0);
        long total = input + output + cacheRead + cacheWrite;
        if (total > 0) TokenUsageHolder.add(total);

        long billable = input + cacheWrite + cacheRead;
        double hitRate = billable > 0 ? (100.0 * cacheRead / billable) : 0;
        log.info("[LLM {}] model={} input={} cache_read={} cache_write={} output={} hit={}%",
            tag, model, input, cacheRead, cacheWrite, output, String.format("%.0f", hitRate));
    }

    /**
     * 通用 LLM 调用接口，供其他 Service（ReportService / VOC 排查 / 周报等）复用。
     * 走 freeform 路径：使用 GPT-5.5（一次性/随机调用，不期望 cache 命中）。
     */
    public String chatCompletion(String systemPrompt, String userPrompt, int maxTokens) throws Exception {
        return chatCompletion(systemPrompt, userPrompt, maxTokens > 0 ? maxTokens : null);
    }

    public String chatCompletion(String systemPrompt, String userPrompt) throws Exception {
        return chatCompletion(systemPrompt, userPrompt, (Integer) null);
    }

    private String chatCompletion(String systemPrompt, String userPrompt, Integer maxTokens) throws Exception {
        List<Map<String, String>> msgs = List.of(Map.of("role", "user", "content", userPrompt));
        return chatCompletionMessages(systemPrompt, msgs, maxTokens);
    }

    /**
     * 多轮对话版 freeform 调用：调用方传完整 messages 列表(role=user/assistant)。
     * 例如版本管理 AI 问答需要把历史对话发回 LLM 让它能基于上下文追问。
     */
    public String chatCompletionMessages(String systemPrompt, List<Map<String, String>> messages, int maxTokens) throws Exception {
        return chatCompletionMessages(systemPrompt, messages, maxTokens > 0 ? maxTokens : null);
    }

    private String chatCompletionMessages(String systemPrompt, List<Map<String, String>> messages, Integer maxTokens) throws Exception {
        if (apiKey == null || apiKey.isBlank()) throw new IllegalStateException("LLM_API_KEY not configured");

        List<Map<String, String>> all = new ArrayList<>();
        all.add(Map.of("role", "system", "content", systemPrompt));
        if (messages != null) all.addAll(messages);

        Map<String, Object> requestBody = new LinkedHashMap<>();
        requestBody.put("model", modelFreeform);
        // 默认 4000 上限：网关 nginx 60s 超时 + GPT-5.5 ~120tok/s → 6000tok 是硬墙。
        // 取 4000 留 30% 安全余量。调用方需要更长输出时显式传 maxTokens。
        requestBody.put("max_completion_tokens", maxTokens != null ? maxTokens : 4000);
        requestBody.put("messages", all);

        Request request = new Request.Builder()
            .url(normalizeBaseUrl(baseUrl) + "/v1/chat/completions")
            .addHeader("Authorization", "Bearer " + apiKey)
            .addHeader("content-type", "application/json")
            .post(RequestBody.create(mapper.writeValueAsString(requestBody), MediaType.parse("application/json")))
            .build();

        try (Response response = http.newCall(request).execute()) {
            String body = response.body() != null ? response.body().string() : "";
            if (!response.isSuccessful()) {
                throw new RuntimeException("LLM API error " + response.code() + ": " + body);
            }
            JsonNode json = mapper.readTree(body);
            logUsage(json.path("usage"), "freeform", modelFreeform);
            return json.path("choices").path(0).path("message").path("content").asText("");
        }
    }

}
