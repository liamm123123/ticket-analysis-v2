package com.geekplus.ticket.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.util.TokenUsageHolder;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;

@Component
@RequiredArgsConstructor
public class AuditLogInterceptor implements HandlerInterceptor {

    private final SQLiteRepository repo;
    private final ObjectMapper objectMapper = new ObjectMapper();

    private static final Set<String> EXCLUDED = Set.of(
        "/api/analyze/status",
        "/api/voc/explore/status",
        "/api/voc/analyze/status",
        "/api/voc/skill/generate/status",
        "/api/test/status",
        "/api/auth/notification"
    );

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        request.setAttribute("_audit_start", System.currentTimeMillis());
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
        String path = request.getRequestURI();
        if (EXCLUDED.contains(path)) return;

        Long start = (Long) request.getAttribute("_audit_start");
        long duration = start != null ? System.currentTimeMillis() - start : 0;

        String actor = "anonymous";
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && !"anonymousUser".equals(String.valueOf(auth.getPrincipal()))) {
            actor = auth.getName();
        }

        String params = null;
        Map<String, String[]> paramMap = request.getParameterMap();
        if (!paramMap.isEmpty()) {
            Map<String, String[]> safe = new HashMap<>(paramMap);
            safe.remove("password");
            try { params = objectMapper.writeValueAsString(safe); } catch (Exception ignored) {}
        }

        repo.insertAuditLog(actor, request.getMethod(), path, params, response.getStatus(), duration,
                            TokenUsageHolder.get() > 0, TokenUsageHolder.get());
        TokenUsageHolder.clear();
    }
}
