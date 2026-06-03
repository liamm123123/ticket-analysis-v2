package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.MySQLRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/problem")
@RequiredArgsConstructor
public class ProblemController {

    private final MySQLRepository mysqlRepo;

    @GetMapping("/stats")
    public Map<String, Object> getStats(
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(defaultValue = "false") boolean activeOnly,
            @RequestParam(defaultValue = "L2") String supportLevel,
            @RequestParam(defaultValue = "false") boolean saOnly) {

        List<Map<String, Object>> rawStatus;
        List<Map<String, Object>> rawByPic;

        if (activeOnly) {
            rawStatus = mysqlRepo.fetchActiveProblemStatusDist(supportLevel, saOnly);
            rawByPic = mysqlRepo.fetchActiveProblemByPicAndStatus(supportLevel, saOnly);
        } else {
            long startMs = toStartMs(startDate);
            long endMs = toEndMs(endDate);
            rawStatus = mysqlRepo.fetchProblemStatusDist(startMs, endMs, supportLevel, saOnly);
            rawByPic = mysqlRepo.fetchProblemByPicAndStatus(startMs, endMs, supportLevel, saOnly);
        }

        long total = rawStatus.stream()
                .mapToLong(r -> ((Number) r.get("cnt")).longValue())
                .sum();

        List<Map<String, Object>> statusDist = rawStatus.stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("status", r.get("status"));
            item.put("statusLabel", r.getOrDefault("statusLabel", r.get("status")));
            item.put("count", ((Number) r.get("cnt")).longValue());
            return item;
        }).toList();

        List<Map<String, Object>> byPic = rawByPic.stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("pic", r.get("pic"));
            item.put("status", r.get("status"));
            item.put("statusLabel", r.getOrDefault("statusLabel", r.get("status")));
            item.put("count", ((Number) r.get("cnt")).longValue());
            return item;
        }).toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("total", total);
        result.put("statusDistribution", statusDist);
        result.put("byPic", byPic);
        return result;
    }

    @GetMapping("/trend")
    public List<Map<String, Object>> getTrend(
            @RequestParam String startDate,
            @RequestParam String endDate,
            @RequestParam(defaultValue = "L2") String supportLevel,
            @RequestParam(defaultValue = "false") boolean saOnly) {
        return mysqlRepo.fetchProblemTrend(toStartMs(startDate), toEndMs(endDate), supportLevel, saOnly)
                .stream().map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("day", r.get("day").toString());
                    item.put("count", ((Number) r.get("cnt")).longValue());
                    return item;
                }).toList();
    }

    @GetMapping("/top-projects")
    public List<Map<String, Object>> getTopProjects(
            @RequestParam String startDate,
            @RequestParam String endDate,
            @RequestParam(defaultValue = "10") int topN,
            @RequestParam(defaultValue = "false") boolean saOnly) {
        return mysqlRepo.fetchProblemTopProjects(toStartMs(startDate), toEndMs(endDate), topN, saOnly)
                .stream().map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("projectName", r.get("project_name"));
                    item.put("count", ((Number) r.get("cnt")).longValue());
                    return item;
                }).toList();
    }

    @GetMapping("/sa-analysis")
    public Map<String, Object> getSaAnalysis(
            @RequestParam String startDate,
            @RequestParam String endDate,
            @RequestParam(defaultValue = "true") boolean saOnly) {
        long startMs = toStartMs(startDate);
        long endMs = toEndMs(endDate);

        List<Map<String, Object>> rawActive = mysqlRepo.fetchSaProjectActiveProblems(startMs, endMs, saOnly);

        // 按项目聚合总数，按总数降序排列
        Map<String, Long> projectTotals = new LinkedHashMap<>();
        rawActive.forEach(r -> {
            String proj = (String) r.get("project_name");
            long cnt = ((Number) r.get("cnt")).longValue();
            projectTotals.merge(proj, cnt, Long::sum);
        });
        Set<String> allProjects = projectTotals.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .map(Map.Entry::getKey)
                .collect(Collectors.toCollection(LinkedHashSet::new));

        List<Map<String, Object>> activeProjects = rawActive.stream()
                .filter(r -> allProjects.contains(r.get("project_name")))
                .map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("projectName", r.get("project_name"));
                    item.put("status", r.get("status"));
                    item.put("statusLabel", r.getOrDefault("statusLabel", r.get("status")));
                    item.put("count", ((Number) r.get("cnt")).longValue());
                    return item;
                }).toList();

        List<Map<String, Object>> trend = mysqlRepo.fetchSaProblemTrend(startMs, endMs, saOnly)
                .stream()
                .filter(r -> r.get("day") != null)
                .map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("day", r.get("day").toString());
                    item.put("newCount", r.get("new_cnt") != null ? ((Number) r.get("new_cnt")).longValue() : 0L);
                    item.put("resolvedCount", r.get("resolved_cnt") != null ? ((Number) r.get("resolved_cnt")).longValue() : 0L);
                    return item;
                }).toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("activeProjects", activeProjects);
        result.put("trend", trend);
        return result;
    }

    @GetMapping("/list")
    public List<Map<String, Object>> getProblemList(
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(defaultValue = "L2") String supportLevel,
            @RequestParam(defaultValue = "false") boolean saOnly,
            @RequestParam(required = false) String pic,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String projectName,
            @RequestParam(defaultValue = "false") boolean activeOnly) {
        Long startMs = startDate != null ? toStartMs(startDate) : null;
        Long endMs   = endDate   != null ? toEndMs(endDate)     : null;
        return mysqlRepo.fetchProblemList(startMs, endMs, supportLevel, saOnly, pic, status, projectName, activeOnly)
                .stream().map(r -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", r.get("id"));
                    item.put("no", r.get("no"));
                    item.put("title", r.get("title"));
                    item.put("status", r.get("status"));
                    item.put("statusLabel", r.getOrDefault("statusLabel", r.get("status")));
                    item.put("pic", r.get("pic"));
                    item.put("projectNames", r.get("projectNames"));
                    item.put("createdDate", r.get("createdDate") != null ? r.get("createdDate").toString() : "");
                    return item;
                }).toList();
    }

    private long toStartMs(String date) {
        return LocalDate.parse(date).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private long toEndMs(String date) {
        return LocalDate.parse(date).plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() - 1;
    }
}
