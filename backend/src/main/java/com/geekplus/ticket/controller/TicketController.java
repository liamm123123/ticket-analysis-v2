package com.geekplus.ticket.controller;

import com.geekplus.ticket.model.TicketClassification;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.AnalysisServiceV2;
import com.geekplus.ticket.service.DeepSeekAnalysisService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class TicketController {

    private final SQLiteRepository repo;
    private final AnalysisServiceV2 analysisServiceV2;
    private final DeepSeekAnalysisService deepSeekAnalysisService;

    // ── Ticket Data ───────────────────────────────────────────────────────

    @GetMapping("/tickets/sa_v2")
    public List<TicketClassification> getSaV2Tickets(
            @RequestParam(required = false) String mon,
            @RequestParam(required = false) String main,
            @RequestParam(required = false) String method) {
        return filter(repo.findAllTicketsByType("sa_v2"), mon, main, method);
    }

    @GetMapping("/tickets/nsa_v2")
    public List<TicketClassification> getNsaV2Tickets(
            @RequestParam(required = false) String mon,
            @RequestParam(required = false) String main,
            @RequestParam(required = false) String method) {
        return filter(repo.findAllTicketsByType("nsa_v2"), mon, main, method);
    }

    @GetMapping("/tickets/sa_deepseek")
    public List<TicketClassification> getSaDeepSeekTickets(
            @RequestParam(required = false) String mon,
            @RequestParam(required = false) String main,
            @RequestParam(required = false) String method) {
        return filter(repo.findAllTicketsByType("sa_deepseek"), mon, main, method);
    }

    @GetMapping("/tickets/nsa_deepseek")
    public List<TicketClassification> getNsaDeepSeekTickets(
            @RequestParam(required = false) String mon,
            @RequestParam(required = false) String main,
            @RequestParam(required = false) String method) {
        return filter(repo.findAllTicketsByType("nsa_deepseek"), mon, main, method);
    }

    private List<TicketClassification> filter(List<TicketClassification> tickets,
                                               String mon, String main, String method) {
        return tickets.stream()
            .filter(t -> mon == null || mon.isBlank() || mon.equals(t.getMon()))
            .filter(t -> main == null || main.isBlank() || main.equals(t.getMain()))
            .filter(t -> method == null || method.isBlank() || method.equals(t.getMethod()))
            .toList();
    }

    // ── Trigger Analysis ──────────────────────────────────────────────────

    @PostMapping("/analyze/sa_v2")
    public ResponseEntity<Map<String, String>> triggerSaV2() {
        if (analysisServiceV2.isRunning("sa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "sa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerAnalysis(true, false), "status", "started"));
    }

    @PostMapping("/analyze/sa_v2/full")
    public ResponseEntity<Map<String, String>> triggerSaV2Full() {
        if (analysisServiceV2.isRunning("sa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "sa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerAnalysis(true, true), "status", "started"));
    }

    @PostMapping("/analyze/nsa_v2")
    public ResponseEntity<Map<String, String>> triggerNsaV2() {
        if (analysisServiceV2.isRunning("nsa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerAnalysis(false, false), "status", "started"));
    }

    @PostMapping("/analyze/nsa_v2/by-month")
    public ResponseEntity<Map<String, String>> triggerNsaV2ByMonth(@RequestParam String month) {
        if (analysisServiceV2.isRunning("nsa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerNsaAnalysisByMonth(month), "status", "started"));
    }

    @PostMapping("/analyze/nsa_v2/full")
    public ResponseEntity<Map<String, String>> triggerNsaV2Full() {
        if (analysisServiceV2.isRunning("nsa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerAnalysis(false, true), "status", "started"));
    }

    @PostMapping("/analyze/sa_v2/retry-failed")
    public ResponseEntity<Map<String, String>> retrySaV2Failed() {
        if (analysisServiceV2.isRunning("sa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "sa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerRetryFailed(true), "status", "started"));
    }

    @PostMapping("/analyze/nsa_v2/retry-failed")
    public ResponseEntity<Map<String, String>> retryNsaV2Failed() {
        if (analysisServiceV2.isRunning("nsa_v2"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_v2", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", analysisServiceV2.triggerRetryFailed(false), "status", "started"));
    }

    @PostMapping("/analyze/sa_deepseek")
    public ResponseEntity<Map<String, String>> triggerSaDeepSeek() {
        if (deepSeekAnalysisService.isRunning("sa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "sa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerAnalysis(true, false), "status", "started"));
    }

    @PostMapping("/analyze/sa_deepseek/full")
    public ResponseEntity<Map<String, String>> triggerSaDeepSeekFull() {
        if (deepSeekAnalysisService.isRunning("sa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "sa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerAnalysis(true, true), "status", "started"));
    }

    @PostMapping("/analyze/nsa_deepseek")
    public ResponseEntity<Map<String, String>> triggerNsaDeepSeek() {
        if (deepSeekAnalysisService.isRunning("nsa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerAnalysis(false, false), "status", "started"));
    }

    @PostMapping("/analyze/nsa_deepseek/full")
    public ResponseEntity<Map<String, String>> triggerNsaDeepSeekFull() {
        if (deepSeekAnalysisService.isRunning("nsa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerAnalysis(false, true), "status", "started"));
    }

    @PostMapping("/analyze/sa_deepseek/by-month")
    public ResponseEntity<Map<String, String>> triggerSaDeepSeekByMonth(@RequestParam String month) {
        if (deepSeekAnalysisService.isRunning("sa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "sa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerAnalysisByMonth(true, month), "status", "started"));
    }

    @PostMapping("/analyze/nsa_deepseek/by-month")
    public ResponseEntity<Map<String, String>> triggerNsaDeepSeekByMonth(@RequestParam String month) {
        if (deepSeekAnalysisService.isRunning("nsa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerAnalysisByMonth(false, month), "status", "started"));
    }

    @PostMapping("/analyze/sa_deepseek/retry-failed")
    public ResponseEntity<Map<String, String>> retrySaDeepSeekFailed() {
        if (deepSeekAnalysisService.isRunning("sa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "sa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerRetryFailed(true), "status", "started"));
    }

    @PostMapping("/analyze/nsa_deepseek/retry-failed")
    public ResponseEntity<Map<String, String>> retryNsaDeepSeekFailed() {
        if (deepSeekAnalysisService.isRunning("nsa_deepseek"))
            return ResponseEntity.ok(Map.of("taskId", "nsa_deepseek", "status", "already_running"));
        return ResponseEntity.ok(Map.of("taskId", deepSeekAnalysisService.triggerRetryFailed(false), "status", "started"));
    }

    // ── Cancel ────────────────────────────────────────────────────────────

    @PostMapping("/analyze/{type}/cancel")
    public ResponseEntity<Map<String, String>> cancelAnalysis(@PathVariable String type) {
        switch (type) {
            case "sa_v2", "nsa_v2" -> analysisServiceV2.cancelAnalysis(type);
            case "sa_deepseek", "nsa_deepseek" -> deepSeekAnalysisService.cancelAnalysis(type);
            default -> { return ResponseEntity.badRequest().body(Map.of("error", "invalid type")); }
        }
        return ResponseEntity.ok(Map.of("status", "cancelling"));
    }

    // ── Status ────────────────────────────────────────────────────────────

    @GetMapping("/analyze/status")
    public Map<String, Object> getStatus() {
        return Map.of(
            "sa_v2",         entry(analysisServiceV2.getProgress("sa_v2"),           analysisServiceV2.isRunning("sa_v2")),
            "nsa_v2",        entry(analysisServiceV2.getProgress("nsa_v2"),          analysisServiceV2.isRunning("nsa_v2")),
            "sa_deepseek",   entry(deepSeekAnalysisService.getProgress("sa_deepseek"),  deepSeekAnalysisService.isRunning("sa_deepseek")),
            "nsa_deepseek",  entry(deepSeekAnalysisService.getProgress("nsa_deepseek"), deepSeekAnalysisService.isRunning("nsa_deepseek"))
        );
    }

    private Map<String, Object> entry(AnalysisServiceV2.AnalysisProgress p, boolean running) {
        return Map.of("status", p.status(), "current", p.current(),
                      "total", p.total(), "message", p.message(), "running", running);
    }

    private Map<String, Object> entry(DeepSeekAnalysisService.AnalysisProgress p, boolean running) {
        return Map.of("status", p.status(), "current", p.current(),
                      "total", p.total(), "message", p.message(), "running", running);
    }

    // ── Manual Classification Update ──────────────────────────────────────

    @PutMapping("/tickets/{no}/classify")
    public ResponseEntity<Map<String, Object>> updateTicketClassify(
            @PathVariable String no,
            @RequestBody Map<String, String> body) {
        int updated = repo.updateTicketClassification(no,
            body.getOrDefault("main", ""),
            body.getOrDefault("sub", ""));
        return updated > 0
            ? ResponseEntity.ok(Map.of("ok", true))
            : ResponseEntity.badRequest().body(Map.of("error", "工单不存在"));
    }

    // ── Lookup ────────────────────────────────────────────────────────────

    @GetMapping("/tickets/lookup")
    public ResponseEntity<Map<String, String>> lookupTicket(@RequestParam String no) {
        List<TicketClassification> all = repo.findAllTickets(true);
        all.addAll(repo.findAllTickets(false));
        return all.stream()
            .filter(t -> no.equals(t.getNo()))
            .findFirst()
            .map(t -> ResponseEntity.ok(Map.of("ticketId", t.getTicketId() != null ? t.getTicketId() : "", "no", no)))
            .orElse(ResponseEntity.notFound().build());
    }
}
