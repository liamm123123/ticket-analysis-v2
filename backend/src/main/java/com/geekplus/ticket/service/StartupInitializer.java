package com.geekplus.ticket.service;

import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

import java.io.File;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Component
@RequiredArgsConstructor
public class StartupInitializer implements ApplicationRunner {

    private final SQLiteRepository sqliteRepo;
    private final RuleService ruleService;
    private final MySQLRepository mysqlRepo;

    @Value("${rules.excel.path:../ticket_analysis/rules/极智嘉工单分类规则.xlsx}")
    private String rulesExcelPath;

    @Override
    public void run(ApplicationArguments args) {
        // If rule table is empty, try to seed from existing Excel
        if (sqliteRepo.findAllRules().isEmpty()) {
            File rulesFile = Path.of(rulesExcelPath).toAbsolutePath().toFile();
            if (rulesFile.exists()) {
                try {
                    int count = ruleService.seedFromFile(rulesFile);
                    log.info("Auto-seeded {} rules from {}", count, rulesFile.getName());
                } catch (Exception e) {
                    log.warn("Could not auto-seed rules from {}: {}", rulesFile.getPath(), e.getMessage());
                }
            } else {
                log.info("No rules Excel found at {}, rule table is empty", rulesFile.getPath());
            }
        } else {
            log.info("Rules already loaded: {} rules", sqliteRepo.findAllRules().size());
        }

        backfillVocReceiveDates();
    }

    private void backfillVocReceiveDates() {
        try {
            List<String> nos = sqliteRepo.getVocNosWithoutReceiveDate();
            if (nos.isEmpty()) return;
            log.info("Backfilling receive_date for {} VOC records", nos.size());
            Map<String, String> noToDate = new HashMap<>();
            int batchSize = 200;
            for (int i = 0; i < nos.size(); i += batchSize) {
                List<String> batch = nos.subList(i, Math.min(i + batchSize, nos.size()));
                List<Map<String, Object>> rows = mysqlRepo.fetchVocByNos(batch);
                for (Map<String, Object> row : rows) {
                    String no = String.valueOf(row.get("no"));
                    Object rt = row.get("receive_time");
                    if (rt != null) {
                        long ms = ((Number) rt).longValue();
                        noToDate.put(no, VocAnalysisService.toDateLabel(ms));
                    }
                }
            }
            sqliteRepo.backfillVocReceiveDates(noToDate);
            log.info("Backfilled receive_date for {} VOC records", noToDate.size());
        } catch (Exception e) {
            log.warn("VOC receive_date backfill skipped: {}", e.getMessage());
        }
    }
}
