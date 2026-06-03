package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/admin/audit-logs")
@RequiredArgsConstructor
public class AuditLogController {

    private final SQLiteRepository repo;

    @GetMapping
    public Map<String, Object> getAuditLogs(
            @RequestParam(defaultValue = "1")  int page,
            @RequestParam(defaultValue = "50") int pageSize,
            @RequestParam(required = false) String actor,
            @RequestParam(required = false) String path,
            @RequestParam(required = false) Long from,
            @RequestParam(required = false) Long to) {
        int size = Math.min(pageSize, 200);
        return repo.queryAuditLogs(page, size, actor, path, from, to);
    }
}
