package com.geekplus.ticket.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.ClassificationEngine;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/skill")
@RequiredArgsConstructor
public class SkillController {

    private final SQLiteRepository repo;
    private final ClassificationEngine engine;

    @GetMapping
    public ResponseEntity<Map<String, String>> getSkill() {
        String content = engine.loadSkillV2();
        return ResponseEntity.ok(Map.of("content", content));
    }

    @PutMapping
    public ResponseEntity<Map<String, String>> updateSkill(@RequestBody Map<String, String> body) {
        String content = body.get("content");
        if (content == null || content.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "content 不能为空"));
        }
        repo.setState("skill_v2", content);
        engine.clearSkillV2Cache();
        return ResponseEntity.ok(Map.of("status", "ok"));
    }

    @GetMapping("/delta")
    public ResponseEntity<List<Map<String, Object>>> getSkillDelta() {
        return ResponseEntity.ok(repo.getAllProjectSkillDeltas());
    }

    @GetMapping("/sa-clients")
    public ResponseEntity<Map<String, Object>> getSaClients() throws Exception {
        String json = repo.getState("skill_sa_clients").orElse("{}");
        Map<String, String> clients = new ObjectMapper().readValue(json,
            new TypeReference<Map<String, String>>() {});
        return ResponseEntity.ok(Map.of("clients", clients));
    }

    @PutMapping("/sa-clients")
    public ResponseEntity<Map<String, String>> updateSaClients(
            @RequestBody Map<String, Object> body) throws Exception {
        Object clients = body.get("clients");
        if (clients == null) return ResponseEntity.badRequest().body(Map.of("error", "clients 不能为空"));
        repo.setState("skill_sa_clients", new ObjectMapper().writeValueAsString(clients));
        return ResponseEntity.ok(Map.of("status", "ok"));
    }

    @GetMapping("/ticket-id")
    public ResponseEntity<Map<String, String>> getTicketId(@RequestParam String no) {
        return repo.getTicketIdByNo(no)
            .map(id -> ResponseEntity.ok(Map.of("ticketId", id)))
            .orElse(ResponseEntity.notFound().<Map<String, String>>build());
    }
}
