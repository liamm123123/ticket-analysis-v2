package com.geekplus.ticket.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import okhttp3.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
public class DeepSeekClassificationEngine {

    private static final String MODEL = "deepseek-v4-pro";

    @Value("${deepseek.api-key:}")
    private String apiKey;

    @Value("${deepseek.base-url:https://api.deepseek.com}")
    private String baseUrl;

    @Autowired
    private ClassificationEngine classificationEngine;

    private final ObjectMapper mapper = new ObjectMapper();
    private final OkHttpClient http = new OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS)
        .build();

    public String llmClassifyV2Batch(List<Map<String, Object>> batch) throws Exception {
        return callDeepSeek(classificationEngine.loadSkillV2(), batch);
    }

    public String llmClassifyDashboardBatch(List<Map<String, Object>> batch) throws Exception {
        return callDeepSeek(classificationEngine.loadSkillV2DeepSeek(), batch);
    }

    private String callDeepSeek(String systemPrompt, List<Map<String, Object>> batch) throws Exception {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("DEEPSEEK_API_KEY not configured");
        }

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

        Map<String, Object> requestBody = new LinkedHashMap<>();
        requestBody.put("model", MODEL);
        requestBody.put("max_tokens", 16000);
        requestBody.put("messages", List.of(
            Map.of("role", "system", "content", systemPrompt),
            Map.of("role", "user",   "content", userMsg.toString().strip())
        ));

        Request request = new Request.Builder()
            .url(baseUrl + "/v1/chat/completions")
            .addHeader("Authorization", "Bearer " + apiKey)
            .addHeader("content-type", "application/json")
            .post(RequestBody.create(
                mapper.writeValueAsString(requestBody),
                MediaType.parse("application/json")))
            .build();

        try (Response response = http.newCall(request).execute()) {
            String body = response.body() != null ? response.body().string() : "";
            if (!response.isSuccessful()) {
                throw new RuntimeException("DeepSeek API error " + response.code() + ": " + body);
            }
            JsonNode json = mapper.readTree(body);
            return json.path("choices").path(0).path("message").path("content").asText("");
        }
    }
}
