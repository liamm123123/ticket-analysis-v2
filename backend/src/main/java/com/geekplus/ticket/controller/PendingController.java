package com.geekplus.ticket.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.model.ClassificationRule;
import com.geekplus.ticket.model.PendingNew;
import com.geekplus.ticket.model.TicketClassification;
import com.geekplus.ticket.repository.SQLiteRepository;
import com.geekplus.ticket.service.RuleService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Slf4j
@RestController
@RequestMapping("/api/pending")
@RequiredArgsConstructor
public class PendingController {

    private final SQLiteRepository repo;
    private final RuleService ruleService;
    private final ObjectMapper mapper = new ObjectMapper();

    @GetMapping
    public List<PendingNew> getPending(@RequestParam(required = false) String source) {
        if (source != null && !source.isBlank()) {
            return repo.findPendingBySource(source);
        }
        return repo.findAllPending();
    }

    /**
     * 确认归类。
     * Body 字段：
     *   main         - 目标主类别
     *   sub          - 目标子类别
     *   addKeywords  - "true" | "false"：是否把 AI 建议关键词写入规则
     *   newSubDesc   - 非空时，新建子类别（main+sub 可能是新的），并以 suggestedKws 作为关键词
     */
    @PostMapping("/{id}/resolve")
    public ResponseEntity<Map<String, Object>> resolve(
            @PathVariable Integer id,
            @RequestBody Map<String, Object> body) {

        List<PendingNew> allPending = repo.findAllPending();
        PendingNew target = allPending.stream()
            .filter(p -> p.getId().equals(id))
            .findFirst().orElse(null);

        if (target == null) {
            return ResponseEntity.notFound().build();
        }

        String main = (String) body.get("main");
        String sub  = (String) body.get("sub");
        boolean addKeywords = "true".equals(String.valueOf(body.getOrDefault("addKeywords", "false")));
        boolean sa = "sa".equals(target.getSource());

        // 1. 更新工单分类
        List<TicketClassification> tickets = repo.findAllTickets(sa);
        tickets.stream()
            .filter(t -> target.getNo().equals(t.getNo()))
            .findFirst()
            .ifPresent(t -> {
                t.setMain(main);
                t.setSub(sub);
                t.setMethod("manual");
                repo.upsertTickets(List.of(t), sa);
            });

        // 2. 动态更新规则关键词
        boolean ruleUpdated = false;
        if (addKeywords && target.getSuggestedKws() != null && !target.getSuggestedKws().isEmpty()) {
            List<ClassificationRule> rules = repo.findAllRules();
            ClassificationRule matched = rules.stream()
                .filter(r -> r.getMain().equals(main) && r.getSub().equals(sub))
                .findFirst().orElse(null);

            if (matched != null) {
                // 追加不重复的关键词
                List<String> kws = new ArrayList<>(matched.getKeywords() != null ? matched.getKeywords() : List.of());
                for (String kw : target.getSuggestedKws()) {
                    if (!kws.contains(kw)) kws.add(kw);
                }
                matched.setKeywords(kws);
                ruleService.updateRule(matched.getId(), matched);
                log.info("Appended {} keywords to rule [{} > {}]",
                    target.getSuggestedKws().size(), main, sub);
                ruleUpdated = true;
            } else {
                // 规则不存在 → 新建子类别
                ClassificationRule newRule = ClassificationRule.builder()
                    .main(main).sub(sub)
                    .desc(target.getSub())  // 用 AI 的描述作为 desc
                    .keywords(new ArrayList<>(target.getSuggestedKws()))
                    .build();
                ruleService.addRule(newRule);
                log.info("Created new rule [{} > {}] with {} keywords", main, sub, target.getSuggestedKws().size());
                ruleUpdated = true;
            }
        }

        repo.deletePending(id);
        return ResponseEntity.ok(Map.of("ruleUpdated", ruleUpdated));
    }

    /**
     * 从待分类问题直接新建子类别规则
     * Body: { main, sub, desc, keywords: ["kw1","kw2",...] }
     */
    @PostMapping("/{id}/create-rule")
    public ResponseEntity<Map<String, Object>> createRule(
            @PathVariable Integer id,
            @RequestBody Map<String, Object> body) {

        List<PendingNew> allPending = repo.findAllPending();
        PendingNew target = allPending.stream()
            .filter(p -> p.getId().equals(id))
            .findFirst().orElse(null);
        if (target == null) return ResponseEntity.notFound().build();

        String main = (String) body.get("main");
        String sub  = (String) body.get("sub");
        String desc = (String) body.getOrDefault("desc", "");
        List<String> keywords;
        try {
            Object kwObj = body.get("keywords");
            keywords = mapper.convertValue(kwObj, new TypeReference<List<String>>() {});
        } catch (Exception e) {
            keywords = new ArrayList<>();
        }

        // 新建规则
        ClassificationRule rule = ClassificationRule.builder()
            .main(main).sub(sub).desc(desc).keywords(keywords).build();
        ruleService.addRule(rule);

        // 同时把这个 pending 工单也归入新类别
        boolean sa = "sa".equals(target.getSource());
        repo.findAllTickets(sa).stream()
            .filter(t -> target.getNo().equals(t.getNo()))
            .findFirst()
            .ifPresent(t -> {
                t.setMain(main); t.setSub(sub); t.setMethod("manual");
                repo.upsertTickets(List.of(t), sa);
            });

        repo.deletePending(id);
        log.info("Created rule [{} > {}] and resolved pending {}", main, sub, target.getNo());
        return ResponseEntity.ok(Map.of("created", true));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deletePending(@PathVariable Integer id) {
        repo.deletePending(id);
        return ResponseEntity.ok().build();
    }
}
