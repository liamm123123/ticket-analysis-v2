package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.ReportService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@Slf4j
@RestController
@RequestMapping("/api/report")
@RequiredArgsConstructor
public class ReportController {

    private final ReportService reportService;
    private final SQLiteRepository sqliteRepo;

    /** 返回所有项目名列表（两张表 UNION DISTINCT） */
    @GetMapping("/projects")
    public ResponseEntity<?> projects(@RequestParam(defaultValue = "all") String type) {
        List<String> names = sqliteRepo.getDistinctProjectNames(type);
        return ResponseEntity.ok(names);
    }

    /**
     * 生成项目分析报告（含 LLM 叙述，耗时较长）。
     * body: { "project": "合肥联合利华", "startMon": "2026-01", "endMon": "2026-03" }
     */
    @PostMapping("/generate")
    public ResponseEntity<?> generate(@RequestBody Map<String, String> body) {
        String project  = body.get("project");
        String type     = body.getOrDefault("type", "all");

        // Accept either full dates (startDate/endDate) or month strings (startMon/endMon)
        String startDate = body.get("startDate");
        String endDate   = body.get("endDate");
        String startMon  = startDate != null ? startDate.substring(0, 7) : body.get("startMon");
        String endMon    = endDate   != null ? endDate.substring(0, 7)   : body.get("endMon");

        if (project == null || project.isBlank() ||
            startMon == null || startMon.isBlank() ||
            endMon   == null || endMon.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "project / startMon(或startDate) / endMon(或endDate) 均为必填"));
        }
        if (startMon.compareTo(endMon) > 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "startMon 不能晚于 endMon"));
        }

        try {
            Map<String, Object> report = reportService.buildReport(project, startMon, endMon, type, startDate, endDate);
            return ResponseEntity.ok(report);
        } catch (Exception e) {
            log.error("Report generation failed: {}", e.getMessage(), e);
            return ResponseEntity.status(500).body(Map.of("error", e.getMessage()));
        }
    }
}
