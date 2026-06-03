package com.geekplus.ticket.service;

import com.geekplus.ticket.model.User;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.Map;

@Service
@RequiredArgsConstructor
public class AuthService {

    private final SQLiteRepository repo;
    private final PasswordEncoder passwordEncoder;
    private final com.geekplus.ticket.config.JwtUtil jwtUtil;

    public Map<String, String> register(String email, String password, String name) {
        if (email == null || email.isBlank()) throw new IllegalArgumentException("邮箱不能为空");
        if (password == null || password.length() < 6) throw new IllegalArgumentException("密码长度至少6位");
        if (repo.findUserByEmail(email).isPresent()) throw new IllegalArgumentException("该邮箱已被注册");

        User user = User.builder()
            .email(email.trim().toLowerCase())
            .password(passwordEncoder.encode(password))
            .name(name != null ? name.trim() : email.split("@")[0])
            .role("user")
            .build();
        repo.insertUser(user);

        String token = jwtUtil.generateToken(user.getEmail(), user.getRole());
        return Map.of("token", token, "email", user.getEmail(), "name", user.getName(), "role", user.getRole());
    }

    public Map<String, String> login(String email, String password) {
        if (email == null || password == null) throw new IllegalArgumentException("邮箱或密码不能为空");

        User user = repo.findUserByEmail(email.trim().toLowerCase())
            .orElseThrow(() -> new IllegalArgumentException("该邮箱尚未注册，请先注册账号"));

        if (!passwordEncoder.matches(password, user.getPassword())) {
            throw new IllegalArgumentException("邮箱或密码错误");
        }

        String token = jwtUtil.generateToken(user.getEmail(), user.getRole());
        return Map.of("token", token, "email", user.getEmail(),
                      "name", user.getName() != null ? user.getName() : "",
                      "role", user.getRole() != null ? user.getRole() : "user");
    }
}
