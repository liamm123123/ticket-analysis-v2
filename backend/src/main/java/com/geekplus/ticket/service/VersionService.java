package com.geekplus.ticket.service;

import com.geekplus.ticket.repository.MySQLRepository;
import com.geekplus.ticket.repository.SQLiteRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import org.springframework.scheduling.annotation.Scheduled;

import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

@Slf4j
@Service
@RequiredArgsConstructor
public class VersionService {

    private final MySQLRepository mysqlRepo;
    private final SQLiteRepository pgRepo;

    private final AtomicBoolean syncing = new AtomicBoolean(false);
    private final AtomicInteger syncProgress = new AtomicInteger(0);
    private final AtomicReference<String> syncMessage = new AtomicReference<>("idle");

    public Map<String, Object> getSyncStatus() {
        return Map.of(
            "syncing",  syncing.get(),
            "progress", syncProgress.get(),
            "message",  syncMessage.get()
        );
    }

    @Scheduled(cron = "0 0 3 * * *", zone = "Asia/Shanghai")
    public void scheduledSync() {
        log.info("定时任务：开始版本数据同步");
        startSync();
    }

    public void startSync() {
        if (!syncing.compareAndSet(false, true)) return;
        syncProgress.set(0);
        syncMessage.set("starting");
        new Thread(() -> {
            try {
                doSync();
            } catch (Exception e) {
                log.error("Version sync failed", e);
                syncMessage.set("error: " + e.getMessage());
            } finally {
                syncing.set(false);
            }
        }).start();
    }

    private void doSync() {
        syncMessage.set("正在同步项目版本数据…");
        syncProgress.set(10);
        List<Map<String, Object>> projectVersions = mysqlRepo.fetchVmProjectVersions();
        log.info("Version sync: fetched {} project records", projectVersions.size());

        syncProgress.set(25);
        pgRepo.replaceVmProjectVersions(projectVersions);

        syncMessage.set("正在同步机器人版本数据…");
        syncProgress.set(40);
        List<Map<String, Object>> robotVersions = mysqlRepo.fetchVmRobotVersions();
        log.info("Version sync: fetched {} robot records", robotVersions.size());
        pgRepo.replaceVmRobotVersions(robotVersions);

        syncMessage.set("正在同步升级历史数据…");
        syncProgress.set(60);
        List<Map<String, Object>> upgradeHistory = mysqlRepo.fetchVmUpgradeHistory();
        log.info("Version sync: fetched {} upgrade history records", upgradeHistory.size());
        pgRepo.replaceVmUpgradeHistory(upgradeHistory);

        syncMessage.set("正在同步版本知识库（Release Notes）…");
        syncProgress.set(80);
        List<Map<String, Object>> versionNotes = mysqlRepo.fetchVmVersionNotes();
        log.info("Version sync: fetched {} version note records", versionNotes.size());
        pgRepo.replaceVmVersionNotes(versionNotes);

        syncProgress.set(100);
        syncMessage.set("同步完成：" + projectVersions.size() + " 个项目，"
            + upgradeHistory.size() + " 条升级历史，"
            + versionNotes.size() + " 条版本说明");
        log.info("Version sync done");
    }
}
