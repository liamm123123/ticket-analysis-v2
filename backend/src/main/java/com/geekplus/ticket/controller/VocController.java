package com.geekplus.ticket.controller;

import com.geekplus.ticket.model.User;
import com.geekplus.ticket.model.VocClassification;
import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.VocAnalysisService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/voc")
@RequiredArgsConstructor
@Slf4j
public class VocController {

    private final SQLiteRepository repo;
    private final MySQLRepository mysqlRepo;
    private final VocAnalysisService vocService;

    // ── Recent VOC (新更新的 VOC 问题) ──────────────────────────────────────

    @GetMapping("/recent")
    public ResponseEntity<Map<String, Object>> getRecentVoc(
            @RequestParam(required = false) String since) {
        try {
            long sinceMs;
            String sinceLabel;
            if (since != null && !since.isBlank()) {
                sinceMs = LocalDate.parse(since).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
                sinceLabel = since;
            } else {
                // 默认用上次全量 VOC 分类的完成时间
                Optional<String> lastTime = repo.getLastVocClassifyTime();
                if (lastTime.isPresent()) {
                    String t = lastTime.get(); // "2026-04-28 16:50:54"
                    sinceMs = LocalDate.parse(t.substring(0, 10))
                        .atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
                    sinceLabel = t.substring(0, 16);
                } else {
                    sinceMs = Instant.now().minusSeconds(30L * 24 * 3600).toEpochMilli();
                    sinceLabel = "近 30 天";
                }
            }
            List<Map<String, Object>> mysqlRows = mysqlRepo.fetchRecentVocRecords(sinceMs);
            List<String> nos = mysqlRows.stream()
                .map(r -> r.getOrDefault("no", "").toString()).toList();
            Map<String, VocClassification> classMap = repo.getVocClassificationsByNos(nos);

            List<Map<String, Object>> rows = new ArrayList<>();
            for (Map<String, Object> row : mysqlRows) {
                String no = row.getOrDefault("no", "").toString();
                Map<String, Object> item = new LinkedHashMap<>(row);
                VocClassification vc = classMap.get(no);
                if (vc != null) {
                    item.put("phenomenonMain", vc.getPhenomenonMain());
                    item.put("phenomenonSub",  vc.getPhenomenonSub());
                    item.put("rootCauseMain",  vc.getRootCauseMain());
                    item.put("rootCauseSub",   vc.getRootCauseSub());
                    item.put("rootCausePending", vc.getRootCausePending());
                    item.put("vocId", vc.getVocId());
                }
                rows.add(item);
            }
            return ResponseEntity.ok(Map.of("sinceLabel", sinceLabel, "rows", rows));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().build();
        }
    }

    // ── Phase 1: Explore ──────────────────────────────────────────────────

    @PostMapping("/explore")
    public ResponseEntity<Map<String, Object>> triggerExplore() {
        if (vocService.isRunning("voc_explore"))
            return ResponseEntity.ok(Map.of("taskId", "voc_explore", "message", "已在运行中"));
        String taskId = vocService.triggerExplore(false);
        return ResponseEntity.ok(Map.of("taskId", taskId));
    }

    @PostMapping("/explore/full")
    public ResponseEntity<Map<String, Object>> triggerExploreFull() {
        if (vocService.isRunning("voc_explore"))
            return ResponseEntity.ok(Map.of("taskId", "voc_explore", "message", "已在运行中"));
        String taskId = vocService.triggerExplore(true);
        return ResponseEntity.ok(Map.of("taskId", taskId));
    }

    @GetMapping("/explore/status")
    public ResponseEntity<VocAnalysisService.AnalysisProgress> exploreStatus() {
        return ResponseEntity.ok(vocService.getProgress("voc_explore"));
    }

    @PostMapping("/explore/cancel")
    public ResponseEntity<Void> cancelExplore() {
        vocService.cancel("voc_explore");
        return ResponseEntity.ok().build();
    }

    @GetMapping("/explore/summary")
    public ResponseEntity<Map<String, Object>> exploreSummary() {
        return ResponseEntity.ok(repo.getVocExploreSummary());
    }

    // ── Skill Draft ───────────────────────────────────────────────────────

    @GetMapping("/skill")
    public ResponseEntity<Map<String, Object>> getSkill() {
        return ResponseEntity.ok(Map.of("content", vocService.getSkillDraft()));
    }

    @PostMapping("/skill")
    public ResponseEntity<Void> saveSkill(@RequestBody Map<String, String> body) {
        vocService.saveSkillDraft(body.getOrDefault("content", ""));
        return ResponseEntity.ok().build();
    }

    @PostMapping("/skill/merge")
    public ResponseEntity<Map<String, Object>> mergeSkill(@RequestBody Map<String, String> body) {
        String doc = body.getOrDefault("documentContent", "");
        if (doc.isBlank()) return ResponseEntity.badRequest().body(Map.of("error", "documentContent 不能为空"));
        try {
            String merged = vocService.mergeSkillFromDocument(doc);
            return ResponseEntity.ok(Map.of("mergedContent", merged));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/skill/sync-subcategory")
    public ResponseEntity<Map<String, Object>> syncSubcategoryToSkill(@RequestBody Map<String, String> body) {
        String main = body.getOrDefault("phenomenonMain", "").strip();
        String sub  = body.getOrDefault("phenomenonSub",  "").strip();
        if (main.isBlank() || sub.isBlank())
            return ResponseEntity.badRequest().body(Map.of("error", "missing fields"));
        try {
            String desc = vocService.syncNewSubcategoryToSkillVoc(main, sub);
            return ResponseEntity.ok(Map.of("ok", true, "description", desc));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    // ── Fault Tree Skill ──────────────────────────────────────────────────

    @GetMapping("/fault-skill")
    public ResponseEntity<Map<String, Object>> getFaultSkill() {
        return ResponseEntity.ok(Map.of("content", vocService.getFaultTreeSkill()));
    }

    @PostMapping("/fault-skill")
    public ResponseEntity<Void> saveFaultSkill(@RequestBody Map<String, String> body) {
        vocService.saveFaultTreeSkill(body.getOrDefault("content", ""));
        return ResponseEntity.ok().build();
    }

    @PostMapping("/fault-skill/merge")
    public ResponseEntity<Map<String, Object>> mergeFaultSkill(@RequestBody Map<String, String> body) {
        String doc = body.getOrDefault("documentContent", "");
        if (doc.isBlank()) return ResponseEntity.badRequest().body(Map.of("error", "documentContent 不能为空"));
        try {
            String merged = vocService.mergeFaultTreeSkill(doc);
            return ResponseEntity.ok(Map.of("mergedContent", merged));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/skill/generate")
    public ResponseEntity<Map<String, Object>> generateSkill() {
        if (vocService.isRunning("voc_skill_gen"))
            return ResponseEntity.ok(Map.of("status", "running", "message", "生成中，请稍候"));

        vocService.triggerSkillGenerate();
        return ResponseEntity.ok(Map.of("status", "started"));
    }

    @GetMapping("/skill/generate/status")
    public ResponseEntity<VocAnalysisService.AnalysisProgress> skillGenStatus() {
        return ResponseEntity.ok(vocService.getProgress("voc_skill_gen"));
    }

    // ── Phase 2: Classify ─────────────────────────────────────────────────

    @PostMapping("/classify")
    public ResponseEntity<Map<String, Object>> triggerClassify() {
        if (vocService.isRunning("voc_classify"))
            return ResponseEntity.ok(Map.of("taskId", "voc_classify", "message", "已在运行中"));
        String taskId = vocService.triggerClassify(false);
        return ResponseEntity.ok(Map.of("taskId", taskId));
    }

    @PostMapping("/classify/full")
    public ResponseEntity<Map<String, Object>> triggerClassifyFull() {
        if (vocService.isRunning("voc_classify"))
            return ResponseEntity.ok(Map.of("taskId", "voc_classify", "message", "已在运行中"));
        String taskId = vocService.triggerClassify(true);
        return ResponseEntity.ok(Map.of("taskId", taskId));
    }

    @PostMapping("/classify/cancel")
    public ResponseEntity<Void> cancelClassify() {
        vocService.cancel("voc_classify");
        return ResponseEntity.ok().build();
    }

    @GetMapping("/analyze/status")
    public ResponseEntity<VocAnalysisService.AnalysisProgress> classifyStatus() {
        return ResponseEntity.ok(vocService.getProgress("voc_classify"));
    }

    // ── Dashboard Data ────────────────────────────────────────────────────

    @GetMapping("/stats")
    public ResponseEntity<Map<String, Object>> stats() {
        return ResponseEntity.ok(repo.getVocStats());
    }

    @GetMapping("/list")
    public ResponseEntity<List<VocClassification>> list(
            @RequestParam(required = false) String mon,
            @RequestParam(required = false) String phenomenonMain,
            @RequestParam(required = false) String rootCauseMain) {
        return ResponseEntity.ok(repo.getVocClassifications(mon, phenomenonMain, rootCauseMain));
    }

    // ── Per-VOC AI Troubleshoot ───────────────────────────────────────────

    @GetMapping("/troubleshoot/{no}")
    public ResponseEntity<Map<String, Object>> troubleshoot(
            @PathVariable String no,
            @RequestParam(defaultValue = "false") boolean force) {
        try {
            if (!force) {
                Optional<String> cached = repo.getTroubleshootCache(no);
                if (cached.isPresent()) {
                    return ResponseEntity.ok(Map.of("no", no, "content", cached.get(), "cached", true));
                }
            }
            String result = vocService.troubleshootVoc(no);
            repo.saveTroubleshootCache(no, result);
            return ResponseEntity.ok(Map.of("no", no, "content", result, "cached", false));
        } catch (IllegalArgumentException e) {
            log.warn("troubleshootVoc [{}] bad request: {}", no, e.getMessage());
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            log.error("troubleshootVoc [{}] failed: {}", no, e.getMessage(), e);
            return ResponseEntity.internalServerError().body(Map.of("error", "AI 分析失败：" + e.getMessage()));
        }
    }

    // ── Troubleshoot Trees ────────────────────────────────────────────────

    @GetMapping("/tree")
    public ResponseEntity<List<Map<String, Object>>> getAllTrees() {
        return ResponseEntity.ok(vocService.getAllTreesMeta());
    }

    @GetMapping("/tree/content")
    public ResponseEntity<Map<String, Object>> getTree(
            @RequestParam String phenomenonMain,
            @RequestParam String phenomenonSub) {
        return vocService.getTree(phenomenonMain, phenomenonSub)
            .map(t -> ResponseEntity.ok(t))
            .orElse(ResponseEntity.ok(Map.of()));
    }

    @PostMapping("/tree/generate")
    public ResponseEntity<Map<String, Object>> generateTree(
            @RequestBody Map<String, String> body) {
        String main = body.getOrDefault("phenomenonMain", "");
        String sub  = body.getOrDefault("phenomenonSub",  "");
        if (main.isBlank() || sub.isBlank())
            return ResponseEntity.badRequest().body(Map.of("error", "phenomenonMain 和 phenomenonSub 不能为空"));
        try {
            String content = vocService.generateTree(main, sub);
            return ResponseEntity.ok(Map.of("phenomenonMain", main, "phenomenonSub", sub, "content", content));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", "生成失败：" + e.getMessage()));
        }
    }

    // ── Manual Classification Update ──────────────────────────────────────────

    @PutMapping("/classify/{no}")
    public ResponseEntity<Map<String, Object>> updateVocClassify(
            @PathVariable String no,
            @RequestBody Map<String, String> body) {
        int updated = repo.updateVocClassification(no,
            body.getOrDefault("phenomenonMain", ""),
            body.getOrDefault("phenomenonSub",  ""),
            body.getOrDefault("rootCauseMain",  ""),
            body.getOrDefault("rootCauseSub",   ""));
        return updated > 0
            ? ResponseEntity.ok(Map.of("ok", true))
            : ResponseEntity.badRequest().body(Map.of("error", "VOC记录不存在"));
    }

    @PutMapping("/tree/content")
    public ResponseEntity<Map<String, Object>> updateTree(@RequestBody Map<String, String> body) {
        String main    = body.getOrDefault("phenomenonMain", "");
        String sub     = body.getOrDefault("phenomenonSub",  "");
        String content = body.getOrDefault("content", "");
        if (main.isBlank() || sub.isBlank() || content.isBlank())
            return ResponseEntity.badRequest().body(Map.of("error", "missing fields"));
        repo.updateVocTreeContent(main, sub, content);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @DeleteMapping("/tree")
    public ResponseEntity<Map<String, Object>> deleteTree(
            @RequestParam String phenomenonMain,
            @RequestParam String phenomenonSub) {
        if (phenomenonMain.isBlank() || phenomenonSub.isBlank())
            return ResponseEntity.badRequest().body(Map.of("error", "missing fields"));
        repo.deleteVocTree(phenomenonMain, phenomenonSub);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @PostMapping("/tree/from-document/batch")
    public ResponseEntity<List<Map<String, String>>> treeFromDocumentBatch(@RequestBody Map<String, String> body) {
        String doc = body.getOrDefault("documentContent", "");
        if (doc.isBlank())
            return ResponseEntity.badRequest().body(List.of(Map.of("error", "文档内容不能为空")));
        try {
            return ResponseEntity.ok(vocService.treeFromDocumentBatch(doc));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(List.of(Map.of("error", e.getMessage())));
        }
    }

    @PostMapping("/tree/from-document")
    public ResponseEntity<Map<String, Object>> treeFromDocument(@RequestBody Map<String, String> body) {
        String main = body.getOrDefault("phenomenonMain", "").strip();
        String sub  = body.getOrDefault("phenomenonSub",  "").strip();
        String doc  = body.getOrDefault("documentContent", "");
        if (doc.isBlank())
            return ResponseEntity.badRequest().body(Map.of("error", "文档内容不能为空"));
        try {
            Map<String, String> result = vocService.treeFromDocument(main, sub, doc);
            return ResponseEntity.ok(Map.of(
                "content",         result.get("content"),
                "phenomenonMain",  result.get("phenomenonMain"),
                "phenomenonSub",   result.get("phenomenonSub")
            ));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/diagnose")
    public ResponseEntity<Map<String, Object>> diagnose(@RequestBody Map<String, String> body,
                                                        Principal principal) {
        String problem = body.getOrDefault("problem", "").strip();
        if (problem.isBlank())
            return ResponseEntity.badRequest().body(Map.of("error", "问题描述不能为空"));
        try {
            Map<String, String> result = vocService.diagnoseIssue(
                body.getOrDefault("project",   ""),
                body.getOrDefault("warehouse", ""),
                body.getOrDefault("device",    ""),
                body.getOrDefault("system",    ""),
                problem);
            String content     = result.getOrDefault("content", "");
            String matchedMain = result.getOrDefault("matchedMain", "");
            String matchedSub  = result.getOrDefault("matchedSub", "");
            int histId = 0;
            User user = findUser(principal);
            if (user != null) {
                histId = repo.saveDiagnoseHistory(user.getId(), problem, content, matchedMain, matchedSub);
            }
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("content",     content);
            resp.put("matchedMain", matchedMain);
            resp.put("matchedSub",  matchedSub);
            resp.put("id",          histId);
            return ResponseEntity.ok(resp);
        } catch (Exception e) {
            log.error("diagnoseIssue failed: {}", e.getMessage(), e);
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/diagnose/history")
    public ResponseEntity<?> getDiagnoseHistory(Principal principal) {
        User user = findUser(principal);
        if (user == null) return ResponseEntity.status(401).body(Map.of("error", "未登录"));
        return ResponseEntity.ok(repo.getDiagnoseHistoryByUser(user.getId()));
    }

    @DeleteMapping("/diagnose/history/{id}")
    public ResponseEntity<Void> deleteDiagnoseHistory(@PathVariable int id, Principal principal) {
        User user = findUser(principal);
        if (user == null) return ResponseEntity.status(401).build();
        repo.deleteDiagnoseHistory(id, user.getId());
        return ResponseEntity.ok().build();
    }

    private User findUser(Principal principal) {
        if (principal == null) return null;
        return repo.findUserByEmail(principal.getName()).orElse(null);
    }
}
