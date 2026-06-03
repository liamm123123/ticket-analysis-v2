package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.MySQLRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@RestController
@RequestMapping("/api/knowledge")
@RequiredArgsConstructor
public class KnowledgeController {

    private final MySQLRepository mysqlRepo;

    @GetMapping("/stats")
    public Map<String, Object> getStats(
            @RequestParam String startDate,
            @RequestParam String endDate) {

        long startMs = toStartMs(startDate);
        long endMs = toEndMs(endDate);

        List<Map<String, Object>> rawStatus = mysqlRepo.fetchKnowledgeStatusDist(startMs, endMs);
        List<Map<String, Object>> rawCreator = mysqlRepo.fetchKnowledgeByCreator(startMs, endMs);

        long total = rawStatus.stream()
                .mapToLong(r -> ((Number) r.get("cnt")).longValue())
                .sum();

        List<Map<String, Object>> statusDist = rawStatus.stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("state", r.get("state"));
            item.put("count", ((Number) r.get("cnt")).longValue());
            return item;
        }).toList();

        List<Map<String, Object>> byCreator = rawCreator.stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("creator", r.get("creator"));
            item.put("count", ((Number) r.get("cnt")).longValue());
            return item;
        }).toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("total", total);
        result.put("statusDistribution", statusDist);
        result.put("byCreator", byCreator);
        return result;
    }

    @GetMapping("/trend")
    public List<Map<String, Object>> getTrend(
            @RequestParam String startDate,
            @RequestParam String endDate) {
        return mysqlRepo.fetchKnowledgeTrend(toStartMs(startDate), toEndMs(endDate))
                .stream().map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("day", r.get("day").toString());
                    item.put("count", ((Number) r.get("cnt")).longValue());
                    return item;
                }).toList();
    }

    @GetMapping("/type-dist")
    public List<Map<String, Object>> getTypeDist(
            @RequestParam String startDate,
            @RequestParam String endDate) {
        return mysqlRepo.fetchKnowledgeTypeDistribution(toStartMs(startDate), toEndMs(endDate))
                .stream().map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("type", r.get("type"));
                    item.put("count", ((Number) r.get("cnt")).longValue());
                    return item;
                }).toList();
    }

    @GetMapping("/top-viewed")
    public List<Map<String, Object>> getTopViewed(
            @RequestParam(defaultValue = "10") int limit) {
        return mysqlRepo.fetchKnowledgeTopViewed(limit).stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", r.get("id"));
            item.put("code", r.get("code"));
            item.put("title", r.get("title"));
            item.put("type", r.get("type"));
            item.put("state", r.get("state"));
            item.put("viewCount", ((Number) r.get("view_count")).longValue());
            item.put("createdDay", r.get("created_day"));
            return item;
        }).toList();
    }

    @GetMapping("/list")
    public Map<String, Object> getList(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String state,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        int offset = (page - 1) * size;
        List<Map<String, Object>> rows = mysqlRepo.fetchKnowledgeList(keyword, type, state, offset, size);
        long total = mysqlRepo.countKnowledgeList(keyword, type, state);

        List<Map<String, Object>> items = rows.stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", r.get("id"));
            item.put("code", r.get("code"));
            item.put("title", r.get("title"));
            item.put("type", r.get("type"));
            item.put("state", r.get("state"));
            item.put("sourceType", r.get("source_type"));
            item.put("viewCount", r.get("view_count") != null ? ((Number) r.get("view_count")).longValue() : 0L);
            item.put("createdDay", r.get("created_day"));
            return item;
        }).toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("total", total);
        result.put("page", page);
        result.put("size", size);
        result.put("items", items);
        return result;
    }

    @GetMapping("/{id}/content")
    public Map<String, Object> getContent(@PathVariable long id) {
        Map<String, Object> row = mysqlRepo.fetchKnowledgeContent(id);
        if (row == null) return Map.of();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", row.get("id"));
        result.put("code", row.get("code"));
        result.put("title", row.get("title"));
        result.put("content", row.get("content"));
        return result;
    }

    /** 需求一：状态 × 来源 二维分布 */
    @GetMapping("/state-source-matrix")
    public Map<String, Object> getStateSourceMatrix(
            @RequestParam String startDate,
            @RequestParam String endDate) {
        List<Map<String, Object>> raw = mysqlRepo.fetchKnowledgeStateSourceMatrix(toStartMs(startDate), toEndMs(endDate));

        long total = 0;
        Set<String> stateSet = new LinkedHashSet<>();
        Set<String> sourceSet = new LinkedHashSet<>();
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> r : raw) {
            String state = String.valueOf(r.getOrDefault("state", ""));
            String source = String.valueOf(r.getOrDefault("source_type", ""));
            long cnt = ((Number) r.get("cnt")).longValue();
            stateSet.add(state);
            sourceSet.add(source);
            total += cnt;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("state", state);
            item.put("sourceType", source);
            item.put("count", cnt);
            rows.add(item);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("total", total);
        result.put("states", new ArrayList<>(stateSet));
        result.put("sourceTypes", new ArrayList<>(sourceSet));
        result.put("rows", rows);
        return result;
    }

    /** 需求二：项目知识覆盖（默认仅 SA） */
    @GetMapping("/project-coverage")
    public Map<String, Object> getProjectCoverage(
            @RequestParam(defaultValue = "true") boolean saOnly) {
        List<Map<String, Object>> raw = mysqlRepo.fetchKnowledgeProjectCoverage(saOnly);

        List<Map<String, Object>> items = new ArrayList<>();
        long covered = 0;
        for (Map<String, Object> r : raw) {
            long cnt = ((Number) r.get("knowledge_count")).longValue();
            if (cnt > 0) covered++;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("projectName", r.get("project_name"));
            item.put("projectCode", r.get("project_code"));
            item.put("knowledgeCount", cnt);
            items.add(item);
        }

        long totalProjects = raw.size();
        double coverageRate = totalProjects > 0 ? (covered * 1.0 / totalProjects) : 0.0;

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("saOnly", saOnly);
        result.put("totalProjects", totalProjects);
        result.put("coveredProjects", covered);
        result.put("coverageRate", coverageRate);
        result.put("items", items);
        return result;
    }

    /** 需求三：工单 / 问题 → 知识 转化率 */
    @GetMapping("/conversion-rate")
    public Map<String, Object> getConversionRate(
            @RequestParam String startDate,
            @RequestParam String endDate,
            @RequestParam(defaultValue = "false") boolean saOnly) {
        long startMs = toStartMs(startDate);
        long endMs = toEndMs(endDate);

        Map<String, Long> ticketStats = mysqlRepo.fetchTicketConversionStats(startMs, endMs, saOnly);
        long ticketAnalyzed = ticketStats.getOrDefault("analyzedTickets", 0L);
        long ticketKnowledge = ticketStats.getOrDefault("knowledgeFromTicket", 0L);
        Map<String, Object> ticket = new LinkedHashMap<>();
        ticket.put("analyzed", ticketAnalyzed);
        ticket.put("fromTicket", ticketKnowledge);
        ticket.put("rate", ticketAnalyzed > 0 ? (ticketKnowledge * 1.0 / ticketAnalyzed) : 0.0);

        Map<String, Object> probStats = mysqlRepo.fetchProblemConversionStats(startMs, endMs, saOnly);
        long probAnalyzed = ((Number) probStats.getOrDefault("analyzedProblems", 0L)).longValue();
        long probKnowledge = ((Number) probStats.getOrDefault("knowledgeFromProblem", 0L)).longValue();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> byStatusRaw = (List<Map<String, Object>>) probStats.get("byStatus");
        List<Map<String, Object>> byStatus = byStatusRaw == null ? List.of() : byStatusRaw.stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("status", r.get("status"));
            item.put("statusLabel", r.getOrDefault("statusLabel", r.get("status")));
            item.put("count", ((Number) r.get("cnt")).longValue());
            return item;
        }).toList();
        Map<String, Object> problem = new LinkedHashMap<>();
        problem.put("analyzed", probAnalyzed);
        problem.put("fromProblem", probKnowledge);
        problem.put("rate", probAnalyzed > 0 ? (probKnowledge * 1.0 / probAnalyzed) : 0.0);
        problem.put("byStatus", byStatus);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ticket", ticket);
        result.put("problem", problem);
        return result;
    }

    private long toStartMs(String date) {
        return LocalDate.parse(date).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private long toEndMs(String date) {
        return LocalDate.parse(date).plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() - 1;
    }
}
