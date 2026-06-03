package com.geekplus.ticket.controller;

import com.geekplus.ticket.service.TestService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@Slf4j
@RestController
@RequestMapping("/api/test")
@RequiredArgsConstructor
public class TestController {

    private final TestService testService;

    /** 触发异步分析（已在跑则返回 409） */
    @PostMapping("/start")
    public ResponseEntity<?> start() {
        boolean started = testService.triggerTest();
        if (!started) {
            return ResponseEntity.status(409).body(Map.of("message", "分析已在运行中"));
        }
        return ResponseEntity.ok(Map.of("message", "已启动"));
    }

    /** 轮询进度 */
    @GetMapping("/status")
    public ResponseEntity<?> status() {
        TestService.TestProgress p = testService.getProgress();
        return ResponseEntity.ok(Map.of(
            "status", p.status(),
            "current", p.current(),
            "total", p.total(),
            "message", p.message(),
            "running", testService.isRunning()
        ));
    }

    /** 获取结果（未完成返回 204） */
    @GetMapping("/results")
    public ResponseEntity<?> results() {
        Map<String, Object> r = testService.getResults();
        if (r == null) return ResponseEntity.noContent().build();
        return ResponseEntity.ok(r);
    }

    /** 取消 */
    @PostMapping("/cancel")
    public ResponseEntity<?> cancel() {
        testService.cancel();
        return ResponseEntity.ok(Map.of("message", "取消请求已发送"));
    }

    /** 加载持久化结果（无数据返回 204） */
    @GetMapping("/saved-results")
    public ResponseEntity<?> savedResults() {
        Map<String, Object> r = testService.getSavedResults();
        if (r == null) return ResponseEntity.noContent().build();
        return ResponseEntity.ok(r);
    }

    /** 基于当前测试结果生成统计描述报告（含 LLM 叙述） */
    @PostMapping("/report")
    public ResponseEntity<?> generateReport() {
        try {
            Map<String, Object> report = testService.generateTestReport();
            return ResponseEntity.ok(report);
        } catch (IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            log.error("Test report generation failed: {}", e.getMessage(), e);
            return ResponseEntity.status(500).body(Map.of("error", e.getMessage()));
        }
    }

    /** 获取已持久化的统计报告（无数据返回 204） */
    @GetMapping("/report")
    public ResponseEntity<?> getSavedReport() {
        Map<String, Object> report = testService.getSavedReport();
        if (report == null) return ResponseEntity.noContent().build();
        return ResponseEntity.ok(report);
    }

}
