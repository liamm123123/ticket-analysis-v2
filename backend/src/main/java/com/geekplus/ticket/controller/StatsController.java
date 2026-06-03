package com.geekplus.ticket.controller;

import com.geekplus.ticket.model.ClassificationRule;
import com.geekplus.ticket.model.TicketClassification;
import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/stats")
@RequiredArgsConstructor
public class StatsController {

    private final SQLiteRepository repo;
    private final MySQLRepository mysqlRepo;

    @GetMapping("/sa")
    public Map<String, Object> getSaStats(@RequestParam(required = false) String mon) {
        return buildStats(repo.findAllTickets(true), mon, getConfiguredMainOrder());
    }

    @GetMapping("/nsa")
    public Map<String, Object> getNsaStats(@RequestParam(required = false) String mon) {
        return buildStats(repo.findAllTickets(false), mon, getConfiguredMainOrder());
    }

    @GetMapping("/sa_v2")
    public Map<String, Object> getSaV2Stats(@RequestParam(required = false) String mon) {
        return buildStats(repo.findAllTicketsByType("sa_v2"), mon, List.of());
    }

    @GetMapping("/nsa_v2")
    public Map<String, Object> getNsaV2Stats(@RequestParam(required = false) String mon) {
        return buildStats(repo.findAllTicketsByType("nsa_v2"), mon, List.of());
    }

    @GetMapping("/sa_deepseek")
    public Map<String, Object> getSaDeepSeekStats(@RequestParam(required = false) String mon) {
        return buildStats(repo.findAllTicketsByType("sa_deepseek"), mon, List.of());
    }

    @GetMapping("/nsa_deepseek")
    public Map<String, Object> getNsaDeepSeekStats(@RequestParam(required = false) String mon) {
        return buildStats(repo.findAllTicketsByType("nsa_deepseek"), mon, List.of());
    }

    private Map<String, Object> buildStats(List<TicketClassification> tickets, String mon, List<String> mainOrder) {
        Map<String, Object> result = new HashMap<>();
        result.put("mainOrder", mainOrder);

        // Summary counts
        long total = tickets.size();
        long classified = tickets.stream().filter(t -> !isUnclassified(t.getMain())).count();
        long aiUnclassified = tickets.stream().filter(t -> isUnclassified(t.getMain())).count();
        long keywordClassified = tickets.stream().filter(t -> "keyword".equals(t.getMethod())).count();
        long llmClassified = tickets.stream().filter(t -> "llm".equals(t.getMethod())).count();

        result.put("total", total);
        result.put("classified", classified);
        result.put("aiUnclassified", aiUnclassified);
        result.put("keywordClassified", keywordClassified);
        result.put("llmClassified", llmClassified);

        // Year overview: region counts
        Map<String, Long> regionCounts = tickets.stream()
            .collect(Collectors.groupingBy(
                t -> t.getRegion() != null && !t.getRegion().isBlank() ? t.getRegion() : "未知",
                Collectors.counting()));
        result.put("regionCounts", regionCounts);

        // Year overview: product line counts
        Map<String, Long> productLineCounts = tickets.stream()
            .collect(Collectors.groupingBy(
                t -> t.getProductLine() != null && !t.getProductLine().isBlank() ? t.getProductLine() : "未知",
                Collectors.counting()));
        result.put("productLineCounts", productLineCounts);

        // Monthly trend: [{mon, main, count}]
        List<Map<String, Object>> monthlyTrend = tickets.stream()
            .collect(Collectors.groupingBy(
                t -> t.getMon() + "|" + t.getMain(),
                Collectors.counting()))
            .entrySet().stream()
            .map(e -> {
                String[] parts = e.getKey().split("\\|", 2);
                return Map.of("mon", (Object)parts[0], "main", parts[1], "count", e.getValue());
            })
            .sorted(Comparator.comparing(m -> (String) m.get("mon")))
            .collect(Collectors.toList());
        result.put("monthlyTrend", monthlyTrend);

        // Monthly trend by region
        List<Map<String, Object>> monthlyRegion = tickets.stream()
            .collect(Collectors.groupingBy(
                t -> (t.getRegion() != null && !t.getRegion().isBlank() ? t.getRegion() : "未知") + "|" + (t.getMon() != null ? t.getMon() : ""),
                Collectors.counting()))
            .entrySet().stream()
            .filter(e -> !e.getKey().endsWith("|"))
            .map(e -> {
                String[] p = e.getKey().split("\\|", 2);
                return Map.of("region", (Object)p[0], "mon", p[1], "count", e.getValue());
            })
            .sorted(Comparator.comparing(m -> (String) m.get("mon")))
            .collect(Collectors.toList());
        result.put("monthlyRegion", monthlyRegion);

        // Monthly trend by product line
        List<Map<String, Object>> monthlyProductLine = tickets.stream()
            .collect(Collectors.groupingBy(
                t -> (t.getProductLine() != null && !t.getProductLine().isBlank() ? t.getProductLine() : "未知") + "|" + (t.getMon() != null ? t.getMon() : ""),
                Collectors.counting()))
            .entrySet().stream()
            .filter(e -> !e.getKey().endsWith("|"))
            .map(e -> {
                String[] p = e.getKey().split("\\|", 2);
                return Map.of("pl", (Object)p[0], "mon", p[1], "count", e.getValue());
            })
            .sorted(Comparator.comparing(m -> (String) m.get("mon")))
            .collect(Collectors.toList());
        result.put("monthlyProductLine", monthlyProductLine);

        // Available months
        List<String> months = tickets.stream()
            .map(TicketClassification::getMon)
            .filter(m -> m != null && !m.isBlank())
            .distinct().sorted().collect(Collectors.toList());
        result.put("months", months);

        // Month-filtered stats
        List<TicketClassification> filtered = mon != null && !mon.isBlank()
            ? tickets.stream().filter(t -> mon.equals(t.getMon())).toList()
            : tickets;

        // Main category distribution (pie)
        Map<String, Long> mainDist = filtered.stream()
            .collect(Collectors.groupingBy(
                t -> t.getMain() != null ? t.getMain() : "未分类",
                Collectors.counting()));
        result.put("mainDistribution", mainDist);

        // Sub category distribution
        Map<String, Object> subDist = new LinkedHashMap<>();
        filtered.stream()
            .collect(Collectors.groupingBy(
                t -> (t.getMain() != null ? t.getMain() : "未分类") + "|" + (t.getSub() != null ? t.getSub() : "未分类"),
                Collectors.counting()))
            .forEach((key, count) -> {
                String[] parts = key.split("\\|", 2);
                subDist.put(key, Map.of("main", parts[0], "sub", parts[1], "count", count));
            });
        result.put("subDistribution", subDist);

        // Region x main breakdown
        Map<String, Long> regionMainBreakdown = filtered.stream()
            .collect(Collectors.groupingBy(
                t -> (t.getRegion() != null && !t.getRegion().isBlank() ? t.getRegion() : "未知") + "|" + (t.getMain() != null ? t.getMain() : "未分类"),
                Collectors.counting()));
        result.put("regionMainBreakdown", regionMainBreakdown);

        // ProductLine x main breakdown
        Map<String, Long> plMainBreakdown = filtered.stream()
            .collect(Collectors.groupingBy(
                t -> (t.getProductLine() != null && !t.getProductLine().isBlank() ? t.getProductLine() : "未知") + "|" + (t.getMain() != null ? t.getMain() : "未分类"),
                Collectors.counting()));
        result.put("productLineMainBreakdown", plMainBreakdown);

        // Month region/product line counts (filtered)
        Map<String, Long> monRegion = filtered.stream()
            .collect(Collectors.groupingBy(
                t -> t.getRegion() != null && !t.getRegion().isBlank() ? t.getRegion() : "未知",
                Collectors.counting()));
        result.put("monRegionCounts", monRegion);

        Map<String, Long> monPl = filtered.stream()
            .collect(Collectors.groupingBy(
                t -> t.getProductLine() != null && !t.getProductLine().isBlank() ? t.getProductLine() : "未知",
                Collectors.counting()));
        result.put("monProductLineCounts", monPl);

        // Sub category → project distribution
        Map<String, Map<String, Long>> subProjectDist = new LinkedHashMap<>();
        for (TicketClassification t : filtered) {
            String subKey = (t.getMain() != null ? t.getMain() : "未分类") + "|" + (t.getSub() != null ? t.getSub() : "未分类");
            String proj = t.getProjectName() != null && !t.getProjectName().isBlank() ? t.getProjectName() : "未知";
            subProjectDist.computeIfAbsent(subKey, k -> new HashMap<>())
                .merge(proj, 1L, Long::sum);
        }
        result.put("subProjectDistribution", subProjectDist);

        // Region → project distribution
        Map<String, Map<String, Object>> regionProjectDist = new LinkedHashMap<>();
        for (TicketClassification t : filtered) {
            String region = t.getRegion() != null && !t.getRegion().isBlank() ? t.getRegion() : "未知";
            String proj = t.getProjectName() != null && !t.getProjectName().isBlank() ? t.getProjectName() : "未知";
            String sub = (t.getMain() != null ? t.getMain() : "未分类") + "|" + (t.getSub() != null ? t.getSub() : "未分类");
            regionProjectDist
                .computeIfAbsent(region, k -> new LinkedHashMap<>())
                .merge(proj + "|" + sub, Map.of("project", proj, "main", t.getMain(), "sub", t.getSub(), "count", 1L),
                    (old, neu) -> Map.of("project", proj, "main", t.getMain(), "sub", t.getSub(),
                        "count", (Long)((Map<?,?>)old).get("count") + 1L));
        }
        result.put("regionProjectDistribution", regionProjectDist);

        return result;
    }

    private List<String> getConfiguredMainOrder() {
        LinkedHashSet<String> mains = repo.findAllRules().stream()
            .map(ClassificationRule::getMain)
            .filter(Objects::nonNull)
            .map(String::strip)
            .filter(s -> !s.isBlank())
            .collect(Collectors.toCollection(LinkedHashSet::new));

        List<String> ordered = new ArrayList<>(mains);
        ordered.remove("AI无法分类");
        ordered.add("AI无法分类");
        return ordered;
    }

    private boolean isUnclassified(String main) {
        return main == null || "NEW".equals(main) || "未分类".equals(main);
    }

    @GetMapping("/sub-type")
    public Map<String, Object> getSubTypeCounts(
            @RequestParam String type,
            @RequestParam long start,
            @RequestParam long end) {
        return mysqlRepo.fetchSubTypeCounts(start, end, type);
    }

    @GetMapping("/sla")
    public Map<String, Object> getSlaStats(
            @RequestParam String dateFrom,
            @RequestParam String dateTo) {
        return mysqlRepo.fetchSaSlaStats(dateFrom, dateTo);
    }
}
