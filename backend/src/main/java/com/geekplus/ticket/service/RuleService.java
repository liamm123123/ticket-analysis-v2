package com.geekplus.ticket.service;

import com.geekplus.ticket.model.ClassificationRule;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.util.*;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class RuleService {

    private final SQLiteRepository repo;

    public List<ClassificationRule> getAllRules() {
        return repo.findAllRules();
    }

    public ClassificationRule addRule(ClassificationRule rule) {
        rule.setSub(normalize(rule.getSub()));
        return repo.insertRule(rule);
    }

    public void updateRule(Long id, ClassificationRule rule) {
        rule.setSub(normalize(rule.getSub()));
        repo.updateRule(id, rule);
    }

    public void deleteRule(Long id) {
        repo.deleteRule(id);
    }

    /**
     * 从 Excel 文件解析规则（不写数据库）
     */
    public List<ClassificationRule> parseExcel(MultipartFile file) throws Exception {
        try (InputStream in = file.getInputStream();
             Workbook wb = new XSSFWorkbook(in)) {
            return parseWorkbook(wb);
        }
    }

    /**
     * 导入规则（写数据库，替换全部规则）
     */
    public int importExcel(MultipartFile file) throws Exception {
        List<ClassificationRule> rules = parseExcel(file);
        repo.replaceAllRules(rules);
        log.info("Imported {} rules from Excel", rules.size());
        return rules.size();
    }

    /**
     * 种子初始化：从本地 Excel 文件加载规则
     */
    public int seedFromFile(java.io.File file) throws Exception {
        try (Workbook wb = new XSSFWorkbook(file)) {
            List<ClassificationRule> rules = parseWorkbook(wb);
            repo.replaceAllRules(rules);
            log.info("Seeded {} rules from {}", rules.size(), file.getName());
            return rules.size();
        }
    }

    /**
     * 计算差异：新增/修改/删除
     */
    public Map<String, Object> diffRules(List<ClassificationRule> incoming) {
        List<ClassificationRule> existing = repo.findAllRules();
        Map<String, ClassificationRule> existingMap = new HashMap<>();
        for (ClassificationRule r : existing) {
            existingMap.put(r.getMain() + "|" + r.getSub(), r);
        }
        Map<String, ClassificationRule> incomingMap = new HashMap<>();
        for (ClassificationRule r : incoming) {
            incomingMap.put(r.getMain() + "|" + r.getSub(), r);
        }

        List<ClassificationRule> added = new ArrayList<>();
        List<ClassificationRule> modified = new ArrayList<>();
        List<ClassificationRule> removed = new ArrayList<>();

        for (Map.Entry<String, ClassificationRule> e : incomingMap.entrySet()) {
            if (!existingMap.containsKey(e.getKey())) {
                added.add(e.getValue());
            } else {
                ClassificationRule old = existingMap.get(e.getKey());
                if (!Objects.equals(old.getKeywords(), e.getValue().getKeywords())
                        || !Objects.equals(old.getDesc(), e.getValue().getDesc())) {
                    modified.add(e.getValue());
                }
            }
        }
        for (String key : existingMap.keySet()) {
            if (!incomingMap.containsKey(key)) {
                removed.add(existingMap.get(key));
            }
        }

        return Map.of("added", added, "modified", modified, "removed", removed);
    }

    // ── Private ───────────────────────────────────────────────────────────

    private List<ClassificationRule> parseWorkbook(Workbook wb) {
        Sheet sheet = wb.getSheetAt(0);
        List<ClassificationRule> rules = new ArrayList<>();
        String currentMain = null;
        Pattern leadingDash = Pattern.compile("^[-\\s*]+");

        // Skip header rows (row 0 and 1), start from row 2 (0-indexed)
        for (int rowIdx = 2; rowIdx <= sheet.getLastRowNum(); rowIdx++) {
            Row row = sheet.getRow(rowIdx);
            if (row == null) continue;

            String main = cellStr(row, 1);
            String sub = cellStr(row, 2);
            String desc = cellStr(row, 3);
            String kwZh = cellStr(row, 4);
            String kwEn = cellStr(row, 5);

            if (main != null && !main.isBlank()) {
                currentMain = main.strip();
            }
            if (sub == null || sub.isBlank()) continue;

            List<String> keywords = new ArrayList<>();
            for (String raw : List.of(kwZh != null ? kwZh : "", kwEn != null ? kwEn : "")) {
                for (String line : raw.split("\n")) {
                    String kw = leadingDash.matcher(line).replaceAll("").strip();
                    if (!kw.isBlank()) keywords.add(kw);
                }
            }

            if (!keywords.isEmpty() || (desc != null && !desc.isBlank())) {
                rules.add(ClassificationRule.builder()
                    .main(currentMain)
                    .sub(normalize(sub.strip()))
                    .desc(desc != null ? desc.strip() : "")
                    .keywords(keywords)
                    .build());
            }
        }
        return rules;
    }

    private String cellStr(Row row, int col) {
        Cell cell = row.getCell(col);
        if (cell == null) return null;
        return switch (cell.getCellType()) {
            case STRING -> cell.getStringCellValue();
            case NUMERIC -> String.valueOf((long) cell.getNumericCellValue());
            default -> null;
        };
    }

    private String normalize(String sub) {
        if (sub == null) return "";
        return sub.strip().replaceAll("\\s+", "/");
    }
}
