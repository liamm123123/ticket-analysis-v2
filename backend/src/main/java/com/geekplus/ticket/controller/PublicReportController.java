package com.geekplus.ticket.controller;

import com.geekplus.ticket.service.ReportService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Public report API — no JWT required, protected by a static X-API-Key header.
 *
 * POST /api/public/report
 * Headers: X-API-Key: <key>
 * Body:    { "project": "合肥联合利华", "startMon": "2026-01", "endMon": "2026-04" }
 *          Optional: "type": "sa" | "nsa" | "all"  (default: "all")
 */
@Slf4j
@RestController
@RequestMapping("/api/public")
@RequiredArgsConstructor
public class PublicReportController {

    private final ReportService reportService;

    @Value("${public.api-key}")
    private String configuredApiKey;

    @PostMapping("/report")
    public ResponseEntity<?> generateReport(
            @RequestHeader(value = "X-API-Key", required = false) String apiKey,
            @RequestBody Map<String, String> body) {

        if (apiKey == null || !apiKey.equals(configuredApiKey)) {
            return ResponseEntity.status(401).body(Map.of("error", "Invalid or missing X-API-Key"));
        }

        String project  = body.get("project");
        String type     = body.getOrDefault("type", "all");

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
            log.info("Public report request: project='{}' {}-{} type={}", project, startMon, endMon, type);
            Map<String, Object> report = reportService.buildReport(project, startMon, endMon, type, startDate, endDate);
            return ResponseEntity.ok(report);
        } catch (Exception e) {
            log.error("Public report generation failed: {}", e.getMessage(), e);
            return ResponseEntity.status(500).body(Map.of("error", e.getMessage()));
        }
    }
}
