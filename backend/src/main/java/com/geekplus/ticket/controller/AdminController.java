package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
public class AdminController {

    private final SQLiteRepository repo;

    @GetMapping("/users")
    public List<?> listUsers() {
        return repo.findAllUsers().stream().map(u -> Map.of(
            "id", u.getId(),
            "email", u.getEmail(),
            "name", u.getName() != null ? u.getName() : "",
            "role", u.getRole() != null ? u.getRole() : "user",
            "createdAt", u.getCreatedAt() != null ? u.getCreatedAt() : ""
        )).toList();
    }

    @PatchMapping("/users/{id}/role")
    public ResponseEntity<?> updateRole(@PathVariable Long id, @RequestBody Map<String, String> body) {
        String role = body.get("role");
        if (!"super_admin".equals(role) && !"admin".equals(role) && !"user".equals(role)) {
            return ResponseEntity.badRequest().body(Map.of("error", "role 只能是 super_admin、admin 或 user"));
        }
        repo.updateUserRole(id, role);
        String msg;
        if ("super_admin".equals(role)) msg = "您已被设为超级管理员";
        else if ("admin".equals(role)) msg = "您已被设为管理员";
        else msg = "您的管理员权限已被撤销";
        repo.setUserNotification(id, msg);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @DeleteMapping("/users/{id}")
    public ResponseEntity<?> deleteUser(@PathVariable Long id) {
        repo.deleteUser(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }
}
