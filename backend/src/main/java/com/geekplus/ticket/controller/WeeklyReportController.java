package com.geekplus.ticket.controller;

import com.geekplus.ticket.model.User;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.WeeklyReportService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/weekly-report")
@RequiredArgsConstructor
public class WeeklyReportController {

    private final WeeklyReportService service;
    private final SQLiteRepository repo;

    @GetMapping("/my")
    public ResponseEntity<?> getMyReport(@RequestParam String week, Principal principal) {
        User user = findUser(principal);
        if (user == null) return ResponseEntity.status(401).body(Map.of("error", "未登录"));
        return ResponseEntity.ok(service.getMyReport(user.getId(), week));
    }

    @PostMapping("/my")
    public ResponseEntity<?> saveMyReport(@RequestBody Map<String, Object> body, Principal principal) {
        User user = findUser(principal);
        if (user == null) return ResponseEntity.status(401).body(Map.of("error", "未登录"));
        body.put("userId", user.getId());
        return ResponseEntity.ok(service.saveReport(user.getId(), body));
    }

    @GetMapping("/all")
    public List<Map<String, Object>> getAllReports(@RequestParam String week) {
        return service.getAllReports(week);
    }

    @PostMapping("/summarize")
    public ResponseEntity<?> generateSummary(@RequestBody Map<String, String> body) {
        String week = body.get("week");
        if (week == null || week.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "缺少 week 参数"));
        }
        return ResponseEntity.ok(service.generateSummary(week));
    }

    @GetMapping("/summary")
    public Map<String, Object> getSummary(@RequestParam String week) {
        return service.getSummary(week);
    }

    @GetMapping("/import-problems")
    public ResponseEntity<?> importProblems(@RequestParam String week, @RequestParam String email) {
        if (week == null || week.isBlank() || email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "缺少 week 或 email 参数"));
        }
        return ResponseEntity.ok(service.getProblemsForWeeklyReport(email, week));
    }

    @PostMapping("/admin/save")
    public ResponseEntity<?> adminSaveReport(@RequestBody Map<String, Object> body, Principal principal) {
        User caller = findUser(principal);
        if (caller == null) return ResponseEntity.status(401).body(Map.of("error", "未登录"));
        if (!"guangna.yue@geekplus.com".equals(caller.getEmail())) {
            return ResponseEntity.status(403).body(Map.of("error", "无权限"));
        }
        String email = (String) body.get("email");
        if (email == null || email.isBlank()) return ResponseEntity.badRequest().body(Map.of("error", "缺少 email"));
        User target = repo.findUserByEmail(email).orElse(null);
        if (target == null) {
            repo.insertUser(User.builder()
                .email(email).password("").name(email.split("@")[0]).role("user").build());
            target = repo.findUserByEmail(email).orElse(null);
        }
        if (target == null) return ResponseEntity.badRequest().body(Map.of("error", "无法创建用户: " + email));
        return ResponseEntity.ok(service.saveReport(target.getId(), body));
    }

    private User findUser(Principal principal) {
        if (principal == null) return null;
        return repo.findUserByEmail(principal.getName()).orElse(null);
    }
}
