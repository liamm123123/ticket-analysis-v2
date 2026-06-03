package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/auto-update")
@RequiredArgsConstructor
public class AutoUpdateController {

    private final SQLiteRepository sqliteRepo;

    @GetMapping("/latest")
    public ResponseEntity<?> getLatest(@RequestParam(defaultValue = "sa") String type) {
        return sqliteRepo.getLatestUnreadAutoUpdateLog(type)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.ok(null));
    }

    @PostMapping("/mark-read")
    public ResponseEntity<?> markRead(@RequestBody Map<String, Long> body) {
        sqliteRepo.markAutoUpdateLogRead(body.get("id"));
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/history")
    public ResponseEntity<List<Map<String, Object>>> getHistory(
            @RequestParam(defaultValue = "sa") String type,
            @RequestParam(defaultValue = "30") int limit) {
        return ResponseEntity.ok(sqliteRepo.getAutoUpdateHistory(type, Math.min(limit, 100)));
    }
}
