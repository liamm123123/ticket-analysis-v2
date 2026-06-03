package com.geekplus.ticket.controller;

import com.geekplus.ticket.model.ClassificationRule;
import com.geekplus.ticket.service.RuleService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/rules")
@RequiredArgsConstructor
public class RuleController {

    private final RuleService ruleService;

    @GetMapping
    public List<ClassificationRule> getAllRules() {
        return ruleService.getAllRules();
    }

    @PostMapping
    public ClassificationRule addRule(@RequestBody ClassificationRule rule) {
        return ruleService.addRule(rule);
    }

    @PutMapping("/{id}")
    public ResponseEntity<Void> updateRule(@PathVariable Long id, @RequestBody ClassificationRule rule) {
        ruleService.updateRule(id, rule);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteRule(@PathVariable Long id) {
        ruleService.deleteRule(id);
        return ResponseEntity.ok().build();
    }

    /**
     * 预览导入差异（不提交）
     */
    @PostMapping("/import/preview")
    public ResponseEntity<Map<String, Object>> previewImport(@RequestParam("file") MultipartFile file) {
        try {
            List<ClassificationRule> incoming = ruleService.parseExcel(file);
            Map<String, Object> diff = ruleService.diffRules(incoming);
            diff = new java.util.HashMap<>(diff);
            diff.put("total", incoming.size());
            return ResponseEntity.ok(diff);
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    /**
     * 确认导入（提交替换）
     */
    @PostMapping("/import")
    public ResponseEntity<Map<String, Object>> importRules(@RequestParam("file") MultipartFile file) {
        try {
            int count = ruleService.importExcel(file);
            return ResponseEntity.ok(Map.of("imported", count));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }
}
