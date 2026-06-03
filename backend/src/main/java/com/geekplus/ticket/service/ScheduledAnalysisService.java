package com.geekplus.ticket.service;

import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@RequiredArgsConstructor
public class ScheduledAnalysisService {

    private final AnalysisServiceV2 analysisServiceV2;
    private final DeepSeekAnalysisService deepSeekAnalysisService;
    private final SQLiteRepository sqliteRepo;

    @Scheduled(cron = "0 0 0 * * *", zone = "Asia/Shanghai")
    public void scheduledSaIncremental() {
        log.info("定时任务：开始 SA 增量分析");
        try {
            AnalysisServiceV2.AnalysisResult result = analysisServiceV2.runAnalysisBlocking(true);
            log.info("定时任务：SA 增量分析完成，新增 {} 条，重新分析 {} 条", result.newCount(), result.reanalyzedCount());
            if (result.total() > 0) {
                sqliteRepo.insertAutoUpdateLog("success", null, result.newCount(), result.reanalyzedCount(), "sa");
            }
        } catch (Exception e) {
            log.error("定时任务：SA 增量分析失败：{}", e.getMessage(), e);
            sqliteRepo.insertAutoUpdateLog("failed", e.getMessage(), 0, 0, "sa");
        }
    }

    @Scheduled(cron = "0 0 1 * * *", zone = "Asia/Shanghai")
    public void scheduledNsaIncremental() {
        log.info("定时任务：开始 NSA 增量分析");
        try {
            AnalysisServiceV2.AnalysisResult result = analysisServiceV2.runAnalysisBlocking(false);
            log.info("定时任务：NSA 增量分析完成，新增 {} 条，重新分析 {} 条", result.newCount(), result.reanalyzedCount());
            if (result.total() > 0) {
                sqliteRepo.insertAutoUpdateLog("success", null, result.newCount(), result.reanalyzedCount(), "nsa");
            }
        } catch (Exception e) {
            log.error("定时任务：NSA 增量分析失败：{}", e.getMessage(), e);
            sqliteRepo.insertAutoUpdateLog("failed", e.getMessage(), 0, 0, "nsa");
        }
    }

    @Scheduled(cron = "${scheduled.deepseek.sa.cron:-}", zone = "Asia/Shanghai")
    public void scheduledDeepSeekSaIncremental() {
        log.info("定时任务：开始 DeepSeek SA 增量分析");
        try {
            DeepSeekAnalysisService.AnalysisResult result = deepSeekAnalysisService.runAnalysisBlocking(true);
            log.info("定时任务：DeepSeek SA 增量分析完成，新增 {} 条", result.newCount());
            if (result.newCount() > 0) {
                sqliteRepo.insertAutoUpdateLog("success", null, result.newCount(), 0, "sa_deepseek");
            }
        } catch (Exception e) {
            log.error("定时任务：DeepSeek SA 增量分析失败：{}", e.getMessage(), e);
            sqliteRepo.insertAutoUpdateLog("failed", e.getMessage(), 0, 0, "sa_deepseek");
        }
    }

    @Scheduled(cron = "${scheduled.deepseek.nsa.cron:-}", zone = "Asia/Shanghai")
    public void scheduledDeepSeekNsaIncremental() {
        log.info("定时任务：开始 DeepSeek 非SA 增量分析");
        try {
            DeepSeekAnalysisService.AnalysisResult result = deepSeekAnalysisService.runAnalysisBlocking(false);
            log.info("定时任务：DeepSeek 非SA 增量分析完成，新增 {} 条", result.newCount());
            if (result.newCount() > 0) {
                sqliteRepo.insertAutoUpdateLog("success", null, result.newCount(), 0, "nsa_deepseek");
            }
        } catch (Exception e) {
            log.error("定时任务：DeepSeek 非SA 增量分析失败：{}", e.getMessage(), e);
            sqliteRepo.insertAutoUpdateLog("failed", e.getMessage(), 0, 0, "nsa_deepseek");
        }
    }
}
