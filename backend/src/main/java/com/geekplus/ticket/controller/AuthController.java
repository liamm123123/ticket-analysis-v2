package com.geekplus.ticket.controller;

import com.geekplus.ticket.config.JwtUtil;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.AuthService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final SQLiteRepository repo;
    private final JwtUtil jwtUtil;

    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody Map<String, String> body) {
        try {
            Map<String, String> result = authService.register(
                body.get("email"), body.get("password"), body.get("name"));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> body) {
        try {
            Map<String, String> result = authService.login(
                body.get("email"), body.get("password"));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(401).body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/me")
    public ResponseEntity<?> me() {
        String email = (String) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return ResponseEntity.ok(Map.of("email", email));
    }

    @GetMapping("/notification")
    public ResponseEntity<?> notification() {
        String email = (String) SecurityContextHolder.getContext().getAuthentication().getPrincipal();

        // Role the current JWT carries
        String tokenRole = SecurityContextHolder.getContext().getAuthentication()
            .getAuthorities().stream().findFirst()
            .map(a -> a.getAuthority()).orElse("user");

        // Authoritative role from DB
        String dbRole = repo.findUserByEmail(email)
            .map(u -> u.getRole() != null ? u.getRole() : "user")
            .orElse("user");

        var pending = repo.getAndClearNotification(email);

        Map<String, Object> resp = new HashMap<>();
        resp.put("notification", pending.map(d -> d.get("notification")).orElse(""));

        // Re-issue token whenever DB role differs from JWT role (covers: notification
        // already consumed, or admin was set while user was already online).
        if (!dbRole.equals(tokenRole) || pending.isPresent()) {
            resp.put("role", dbRole);
            resp.put("token", jwtUtil.generateToken(email, dbRole));
        }

        return ResponseEntity.ok(resp);
    }
}
