package com.geekplus.ticket.service;

import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 版本管理 AI 多轮问答：Text-to-SQL → 受限执行 → 自然语言回答。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class VmChatService {

    private final ClassificationEngine engine;
    private final SQLiteRepository pgRepo;

    private static final int MAX_ROWS = 1000;
    private static final int RESULT_PREVIEW_ROWS = 80;

    private static final String SYSTEM_PROMPT = """
        你是极智嘉机器人项目"版本管理"的查询助手。下面是 PostgreSQL 表结构,请只用 SELECT 查询。

        表 1 vm_project_versions — 各项目当前系统版本快照
          列: project_code, project_name, region, product_line,
              rms, wes, skycube, dmp, ips, iop, gms, ark, gss, ems  (版本号字符串,可空),
              last_upgrade_date

        表 2 vm_robot_versions — 各项目机器人系列/主控版本/数量
          列: project_code, product_series (如 'X系列'), ver_robot, ver_upper, robot_count

        表 3 vm_upgrade_history — 已完成升级 FROM→TO 历史
          列: project_code, project_name, app_code (如 'RMS','IOP'), from_ver, to_ver, upgraded_at

        表 4 vm_version_notes — 系统版本 Release Notes
          列: app_code, version, type ('notice' | 'config'), content, update_desc

        规则:
        - 只能用 SELECT 语句,引用以上 4 张表;不要分号、不要注释
        - 版本通配符: 5.8.x → ILIKE '5.8.%'
        - 版本号有 4 段(5.8.7.16)需归一时用: regexp_replace(col,'^(\\d+\\.\\d+\\.\\d+)\\..*$','\\1')
        - 不要主动加 LIMIT,除非用户明确要"前 N 个"或"取最近 N 条";系统会自动兜底防止结果过大

        输出格式(只能二选一):
          ① 需要查库时,先输出一个 ```sql ... ``` 代码块,后面可写一句中文意图说明
          ② 已能基于上文/常识直接回答时,只输出中文文本,不要代码块

        收到查询结果后(role=user 提供 JSON 数据时),请用中文给出简洁结论:
          - 引用具体项目名/版本号
          - 必要时点明"共 N 条"
          - 不要罗列大段原始数据(前端会单独渲染表格)
        """;

    private static final Pattern SQL_BLOCK = Pattern.compile("```sql\\s*([\\s\\S]+?)```", Pattern.CASE_INSENSITIVE);

    public Map<String, Object> chat(List<Map<String, String>> messages) {
        return chat(messages, null, null);
    }

    public Map<String, Object> chat(List<Map<String, String>> messages, Long sessionId, Long userId) {
        Map<String, Object> result = chatImpl(messages);
        if (sessionId != null && userId != null && messages != null && !messages.isEmpty()) {
            persistTurn(sessionId, userId, messages, result);
        }
        return result;
    }

    private Map<String, Object> chatImpl(List<Map<String, String>> messages) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (messages == null || messages.isEmpty()) {
            result.put("answer", "请输入问题。");
            return result;
        }

        // 第一轮：让 LLM 决定是直接回答还是先查 SQL
        String firstResp;
        try {
            firstResp = engine.chatCompletionMessages(SYSTEM_PROMPT, messages, 1500);
        } catch (Exception e) {
            log.warn("vm chat first call failed", e);
            result.put("answer", "AI 调用失败：" + e.getMessage());
            result.put("error", e.getMessage());
            return result;
        }

        Matcher m = SQL_BLOCK.matcher(firstResp == null ? "" : firstResp);
        if (!m.find()) {
            // 直接回答
            result.put("answer", (firstResp == null ? "" : firstResp.trim()));
            return result;
        }

        String sql = m.group(1).trim();

        // 执行 SQL（带安全闸门 + 10s 超时）
        List<Map<String, Object>> rows;
        try {
            rows = pgRepo.executeVmReadOnlyQuery(sql, MAX_ROWS);
        } catch (IllegalArgumentException e) {
            result.put("answer", "无法执行该查询（" + e.getMessage() + "）。请换一个问法。");
            result.put("sql", sql);
            result.put("error", e.getMessage());
            return result;
        } catch (Exception e) {
            log.warn("vm chat sql execution failed: {}", sql, e);
            result.put("answer", "查询执行出错：" + e.getMessage());
            result.put("sql", sql);
            result.put("error", e.getMessage());
            return result;
        }

        List<String> columns = rows.isEmpty() ? List.of() : new ArrayList<>(rows.get(0).keySet());

        // 第二轮：把执行结果回喂给 LLM 总结
        String preview = previewJson(rows, RESULT_PREVIEW_ROWS);
        List<Map<String, String>> followup = new ArrayList<>(messages);
        followup.add(Map.of("role", "assistant", "content", firstResp));
        followup.add(Map.of("role", "user", "content",
            "SQL 已执行。结果共 " + rows.size() + " 行（最多预览 " + RESULT_PREVIEW_ROWS + " 行）：\n```json\n" + preview + "\n```\n请用中文给出简洁结论。"));

        String finalAnswer;
        try {
            finalAnswer = engine.chatCompletionMessages(SYSTEM_PROMPT, followup, 1500);
        } catch (Exception e) {
            log.warn("vm chat second call failed", e);
            finalAnswer = "查询成功（共 " + rows.size() + " 行），但生成结论失败：" + e.getMessage();
        }

        result.put("answer", finalAnswer == null ? "" : finalAnswer.trim());
        result.put("sql", sql);
        result.put("columns", columns);
        result.put("rows", rows);
        return result;
    }

    private void persistTurn(Long sessionId, Long userId,
                             List<Map<String, String>> requestMessages,
                             Map<String, Object> result) {
        try {
            com.fasterxml.jackson.databind.ObjectMapper mapper =
                new com.fasterxml.jackson.databind.ObjectMapper();

            // 读取 DB 中已存的 messages（保留历史轮的 sql/rows/columns）
            Map<String, Object> existing = pgRepo.getVmChatSession(sessionId, userId);
            List<Map<String, Object>> all = new ArrayList<>();
            if (existing != null) {
                Object raw = existing.get("messages");
                String existingJson = raw != null ? raw.toString() : null;
                if (existingJson != null && !existingJson.isBlank()
                        && !existingJson.equals("null") && !existingJson.equals("[]")) {
                    try {
                        List<?> parsed = mapper.readValue(existingJson, List.class);
                        for (Object item : parsed) {
                            if (item instanceof Map<?,?> m) {
                                @SuppressWarnings("unchecked")
                                Map<String, Object> entry = (Map<String, Object>) m;
                                all.add(entry);
                            }
                        }
                    } catch (Exception e) {
                        log.warn("vm chat parse existing messages failed", e);
                    }
                }
            }

            // 追加本轮用户问题（requestMessages 的最后一条）
            if (requestMessages != null && !requestMessages.isEmpty()) {
                Map<String, String> lastMsg = requestMessages.get(requestMessages.size() - 1);
                if ("user".equals(lastMsg.get("role"))) {
                    Map<String, Object> userEntry = new LinkedHashMap<>();
                    userEntry.put("role", lastMsg.get("role"));
                    userEntry.put("content", lastMsg.get("content"));
                    all.add(userEntry);
                }
            }

            // 追加本轮 assistant 回答（含 sql/rows/columns）
            Map<String, Object> assistant = new LinkedHashMap<>();
            assistant.put("role", "assistant");
            assistant.put("content", result.getOrDefault("answer", ""));
            if (result.get("sql") != null)     assistant.put("sql",     result.get("sql"));
            if (result.get("columns") != null) assistant.put("columns", result.get("columns"));
            if (result.get("rows") != null)    assistant.put("rows",    result.get("rows"));
            if (result.get("error") != null)   assistant.put("error",   result.get("error"));
            all.add(assistant);

            String json = mapper.writeValueAsString(all);

            // 自动派生标题：首条 user 内容前 20 字（仅在仍为"新会话"时才更新）
            String firstUser = requestMessages != null ? requestMessages.stream()
                .filter(x -> "user".equals(x.get("role")))
                .map(x -> x.get("content"))
                .filter(s -> s != null && !s.isBlank())
                .findFirst().orElse(null) : null;
            String autoTitle = null;
            if (firstUser != null && existing != null
                    && "新会话".equals(String.valueOf(existing.get("title")))) {
                autoTitle = firstUser.length() > 20 ? firstUser.substring(0, 20) : firstUser;
            }

            pgRepo.updateVmChatSession(sessionId, userId, autoTitle, json);
        } catch (Exception e) {
            log.warn("vm chat persist failed sessionId={} userId={}", sessionId, userId, e);
        }
    }

    private static String previewJson(List<Map<String, Object>> rows, int limit) {
        List<Map<String, Object>> sample = rows.size() > limit ? rows.subList(0, limit) : rows;
        try {
            return new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(sample);
        } catch (Exception e) {
            return sample.toString();
        }
    }
}
