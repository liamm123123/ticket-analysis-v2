package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.InfraRepository;
import com.geekplus.ticket.service.InfraLogParser;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.*;

@Slf4j
@RestController
@RequestMapping("/api/infra")
@RequiredArgsConstructor
public class InfraController {

    private final InfraLogParser parser;
    private final InfraRepository repo;

    @PostMapping("/upload")
    public ResponseEntity<List<Map<String, Object>>> upload(
            @RequestParam("files") List<MultipartFile> files,
            @RequestParam(defaultValue = "false") boolean force) {

        List<Map<String, Object>> results = new ArrayList<>();

        for (MultipartFile file : files) {
            Map<String, Object> result = new LinkedHashMap<>();
            String filename = file.getOriginalFilename() != null ? file.getOriginalFilename() : file.getName();
            result.put("filename", filename);
            try {
                // duplicate check
                Map<String, Object> existing = repo.findByFilename(filename);
                if (existing != null && !force) {
                    result.put("status", "duplicate");
                    result.put("existingSnapshotId", existing.get("id"));
                    result.put("existingSnapshotTime", existing.get("snapshot_time"));
                    result.put("existingHostname", existing.get("hostname"));
                    results.add(result);
                    continue;
                }

                // force overwrite: delete old snapshot first
                if (existing != null) {
                    repo.deleteSnapshot(((Number) existing.get("id")).intValue());
                }

                String content = readContent(file);
                InfraLogParser.ParsedLog parsed = parser.parse(filename, content);

                int serverId = repo.upsertServer(parsed.server());
                int snapshotId = repo.insertSnapshot(serverId, parsed.snapshot());
                repo.insertSoftwareVersions(snapshotId, parsed.softwareVersions());
                repo.insertServiceVersions(snapshotId, parsed.serviceVersions());
                repo.insertProcessMetrics(snapshotId, parsed.processMetrics());
                repo.insertLargeFiles(snapshotId, parsed.largeFiles());
                repo.insertMysqlConfig(snapshotId, parsed.mysqlConfig());
                repo.insertMysqlReplication(snapshotId, parsed.mysqlReplication());
                repo.insertRedisStatus(snapshotId, parsed.redisStatus());
                repo.insertWarnings(snapshotId, parsed.warnings());

                result.put("status", "ok");
                result.put("snapshotId", snapshotId);
                result.put("warningCount", parsed.warnings().size());
                result.put("detail", repo.getSnapshotDetail(snapshotId));

            } catch (Exception e) {
                log.error("解析日志失败: {}", filename, e);
                result.put("status", "error");
                result.put("error", e.getMessage());
            }
            results.add(result);
        }

        return ResponseEntity.ok(results);
    }

    @GetMapping("/snapshots")
    public ResponseEntity<List<Map<String, Object>>> getSnapshots() {
        return ResponseEntity.ok(repo.getSnapshots());
    }

    @GetMapping("/snapshot/{id}")
    public ResponseEntity<Map<String, Object>> getSnapshotDetail(@PathVariable int id) {
        Map<String, Object> detail = repo.getSnapshotDetail(id);
        if (detail == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok(detail);
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    private String readContent(MultipartFile file) throws Exception {
        byte[] bytes = file.getBytes();
        try {
            return new String(bytes, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return new String(bytes, Charset.forName("GBK"));
        }
    }
}
