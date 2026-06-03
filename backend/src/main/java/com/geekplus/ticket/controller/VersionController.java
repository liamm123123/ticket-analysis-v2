package com.geekplus.ticket.controller;

import com.geekplus.ticket.model.User;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.VersionService;
import com.geekplus.ticket.service.VmChatService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/vm")
@RequiredArgsConstructor
public class VersionController {

    private final VersionService versionService;
    private final SQLiteRepository pgRepo;
    private final VmChatService vmChatService;

    private Long currentUserId(Principal principal) {
        if (principal == null) return null;
        return pgRepo.findUserByEmail(principal.getName()).map(User::getId).orElse(null);
    }

    @PostMapping("/sync")
    public Map<String, Object> startSync() {
        versionService.startSync();
        return Map.of("ok", true);
    }

    @GetMapping("/sync/status")
    public Map<String, Object> syncStatus() {
        return versionService.getSyncStatus();
    }

    @GetMapping("/dashboard")
    public Map<String, Object> dashboard() {
        return pgRepo.getVmDashboard();
    }

    @GetMapping("/options")
    public Map<String, Object> options() {
        return pgRepo.getVmFilterOptions();
    }

    @GetMapping("/projects")
    public List<Map<String, Object>> projects(
            @RequestParam(required = false) String projectName,
            @RequestParam(required = false) String productLine,
            @RequestParam(required = false) String region,
            @RequestParam(required = false) String appCode,
            @RequestParam(required = false) String version,
            @RequestParam(required = false) String robotModel,
            @RequestParam(required = false) String robotVersion) {
        return pgRepo.queryVmProjects(projectName, productLine, region, appCode, version, robotModel, robotVersion);
    }

    @GetMapping("/matrix")
    public List<Map<String, Object>> matrix(
            @RequestParam(defaultValue = "rms")         String xAxis,
            @RequestParam(defaultValue = "robot_model") String yAxis) {
        if ("robot_model".equals(yAxis)) {
            return pgRepo.getVmMatrixWithRobot(xAxis);
        }
        return pgRepo.getVmMatrix(xAxis, yAxis);
    }

    @GetMapping("/tree/{appCode}")
    public List<Map<String, Object>> tree(@PathVariable String appCode) {
        return pgRepo.getVmVersionTree(appCode);
    }

    @GetMapping("/upgrade-history")
    public List<Map<String, Object>> upgradeHistory(
            @RequestParam(required = false)           String projectCode,
            @RequestParam(required = false)           String appCode,
            @RequestParam(defaultValue = "200") int   limit) {
        return pgRepo.getVmUpgradeHistory(projectCode, appCode, limit);
    }

    @GetMapping("/version-notes")
    public List<Map<String, Object>> versionNotes(
            @RequestParam(required = false) String appCode,
            @RequestParam(required = false) String version) {
        return pgRepo.getVmVersionNotes(appCode, version);
    }

    @PostMapping("/chat")
    @SuppressWarnings("unchecked")
    public Map<String, Object> chat(@RequestBody Map<String, Object> body, Principal principal) {
        Object raw = body == null ? null : body.get("messages");
        List<Map<String, String>> messages = raw instanceof List<?>
            ? (List<Map<String, String>>) raw
            : List.of();
        Long sessionId = body != null && body.get("sessionId") != null
            ? ((Number) body.get("sessionId")).longValue() : null;
        Long userId = currentUserId(principal);
        return vmChatService.chat(messages, sessionId, userId);
    }

    // ── 会话持久化 CRUD ──────────────────────────────────────────────────────

    @GetMapping("/chat/sessions")
    public List<Map<String, Object>> listSessions(Principal principal) {
        Long userId = currentUserId(principal);
        if (userId == null) return List.of();
        return pgRepo.listVmChatSessions(userId);
    }

    @PostMapping("/chat/sessions")
    public ResponseEntity<Map<String, Object>> createSession(@RequestBody(required = false) Map<String, Object> body, Principal principal) {
        Long userId = currentUserId(principal);
        if (userId == null) return ResponseEntity.status(401).build();
        String title = body == null ? null : (String) body.get("title");
        long id = pgRepo.createVmChatSession(userId, title);
        return ResponseEntity.ok(Map.of("id", id, "title", title == null || title.isBlank() ? "新会话" : title));
    }

    @GetMapping("/chat/sessions/{id}")
    public ResponseEntity<Map<String, Object>> getSession(@PathVariable long id, Principal principal) {
        Long userId = currentUserId(principal);
        if (userId == null) return ResponseEntity.status(401).build();
        Map<String, Object> row = pgRepo.getVmChatSession(id, userId);
        if (row == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok(row);
    }

    @PutMapping("/chat/sessions/{id}")
    public ResponseEntity<Map<String, Object>> updateSession(@PathVariable long id, @RequestBody Map<String, Object> body, Principal principal) {
        Long userId = currentUserId(principal);
        if (userId == null) return ResponseEntity.status(401).build();
        String title = body == null ? null : (String) body.get("title");
        Object messagesObj = body == null ? null : body.get("messages");
        String messagesJson = null;
        if (messagesObj != null) {
            try {
                messagesJson = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(messagesObj);
            } catch (Exception e) {
                return ResponseEntity.badRequest().body(Map.of("error", "messages 序列化失败"));
            }
        }
        boolean ok = pgRepo.updateVmChatSession(id, userId, title, messagesJson);
        return ok ? ResponseEntity.ok(Map.of("ok", true)) : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/chat/sessions/{id}")
    public ResponseEntity<Map<String, Object>> deleteSession(@PathVariable long id, Principal principal) {
        Long userId = currentUserId(principal);
        if (userId == null) return ResponseEntity.status(401).build();
        boolean ok = pgRepo.deleteVmChatSession(id, userId);
        return ok ? ResponseEntity.ok(Map.of("ok", true)) : ResponseEntity.notFound().build();
    }
}
