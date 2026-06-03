package com.geekplus.ticket.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
public class InfraLogParser {

    private static final String SECTION_SEP = "========================================";
    // strips ESC[ sequences and ESC( charset sequences
    private static final Pattern ANSI = Pattern.compile("(?:\\[[0-9;]*[A-Za-z]|\\([A-Za-z]|[^\\[\\(])");

    // ── Public DTOs ────────────────────────────────────────────────────────

    public record ParsedLog(
            ServerInfo server,
            SnapshotInfo snapshot,
            List<SoftwareVersion> softwareVersions,
            List<ServiceVersion> serviceVersions,
            List<ProcessMetric> processMetrics,
            List<LargeFile> largeFiles,
            MysqlConfig mysqlConfig,
            MysqlReplication mysqlReplication,
            RedisStatus redisStatus,
            List<CheckWarning> warnings
    ) {}

    public record ServerInfo(
            String projectCode, String hostname, String role,
            String serverBrand, String serverModel, String serialNumber,
            String osVersion, String kernelVersion, String cpuModel,
            Integer logicalCpuCount, Double totalMemoryGb, String ipAddresses
    ) {}

    public record SnapshotInfo(
            String logFilename, String snapshotTime, Integer diskUsagePct,
            Double memoryUsagePct, Double cpuIdlePct,
            Double load1m, Double load5m, Double load15m,
            Integer uptimeDays, String lastBoot,
            Double swapUsedGb, Double swapTotalGb
    ) {}

    public record SoftwareVersion(String softwareType, String versionString) {}
    public record ServiceVersion(String serviceName, String serviceType, String gitBranch, String gitTag) {}
    public record ProcessMetric(String processName, Double xmsGb, Double xmxGb, Double actualRssGb, boolean hasWarning) {}
    public record LargeFile(String filePath, Double sizeGb) {}

    public record MysqlConfig(
            Double actualRssGb, Double bufferPoolRuntimeGb, Double bufferPoolConfigGb,
            Double totalMemoryGb, Double bufferPoolPct, Boolean configMatch, boolean hasWarning
    ) {}

    public record MysqlReplication(Integer relayBinCount, String status, String statusDetail) {}
    public record RedisStatus(Boolean passwordSet, String masterSlaveStatus, String statusDetail) {}
    public record CheckWarning(String checkType, String warningLevel, String message) {}

    // ── Entry point ────────────────────────────────────────────────────────

    public ParsedLog parse(String filename, String rawContent) {
        // strip ANSI escape sequences before any parsing
        String content = ANSI.matcher(rawContent).replaceAll("");

        String projectCode = extractProjectCode(filename);
        String role = extractRole(content);
        String[] sections = content.split(SECTION_SEP);

        ServerInfo server = null;
        SnapshotInfo snapshot = null;
        List<SoftwareVersion> softwareVersions = new ArrayList<>();
        List<ServiceVersion> serviceVersions = new ArrayList<>();
        List<ProcessMetric> processMetrics = new ArrayList<>();
        List<LargeFile> largeFiles = new ArrayList<>();
        MysqlConfig mysqlConfig = null;
        Integer relayBinCount = null;
        String masterSlaveStatus = null;
        String masterSlaveDetail = null;
        RedisStatus redisStatus = null;
        List<CheckWarning> warnings = new ArrayList<>();
        Double totalMemGb = null;

        for (String section : sections) {
            if (section.contains("主机名：")) {
                totalMemGb = parseTotalMemory(section);
                server = parseServerInfo(section, projectCode, role);
                snapshot = parseSnapshotInfo(section, filename);
                if (section.contains("100% packet loss")) {
                    warnings.add(new CheckWarning("connectivity", "error",
                            "IOP告警服务器无法访问 alert.geekplus.com (100% packet loss)"));
                }
            } else if (section.contains("JDK版本：")) {
                softwareVersions.addAll(parseSoftwareVersions(section));
            } else if (section.contains("服务版本列表：")) {
                serviceVersions = parseServiceVersions(section);
            } else if (section.contains("当前启动的tomcat程序列表") || section.contains("当前启动的jar程序列表")) {
                processMetrics.addAll(parseProcessMetrics(section));
            } else if (section.contains("超过3G的数据库表：")) {
                largeFiles.addAll(parseLargeFiles(section));
            } else if (section.contains("geekplus产生的超过3G的大文件")) {
                largeFiles.addAll(parseLargeFiles(section));
            } else if (section.contains("mysql的relay-bin数量")) {
                relayBinCount = parseRelayBinCount(section);
                if (relayBinCount != null && relayBinCount > 10) {
                    warnings.add(new CheckWarning("mysql_replication", "warning",
                            "relay-bin数量 " + relayBinCount + " 超过10个，请检查主从同步"));
                }
            } else if (section.contains("mysql内存占用与内存配置检查")) {
                mysqlConfig = parseMysqlConfig(section, totalMemGb);
                if (mysqlConfig != null && mysqlConfig.hasWarning()) {
                    warnings.add(new CheckWarning("mysql_config", "warning",
                            "innodb_buffer_pool_size (" + mysqlConfig.bufferPoolConfigGb() +
                                    "G) 未达到总内存 " + totalMemGb + "G 的25%，DB服务器建议调整"));
                }
            } else if (section.contains("接口超时的配置检查")) {
                parseTimeoutWarnings(section, warnings);
            } else if (section.contains("主从状态检查：")) {
                masterSlaveStatus = parseMasterSlaveStatus(section);
                masterSlaveDetail = section.trim();
                if ("abnormal".equals(masterSlaveStatus)) {
                    warnings.add(new CheckWarning("mysql_replication", "error", "MySQL主从状态异常"));
                }
            } else if (section.contains("Redis")) {
                redisStatus = parseRedisStatus(section);
                if (redisStatus != null && "abnormal".equals(redisStatus.masterSlaveStatus())) {
                    warnings.add(new CheckWarning("redis", "error", "Redis主从状态异常"));
                }
            } else if (section.contains("所有crontab定时任务检查")) {
                if (section.contains("未发现清理") && section.contains("catalina.out")) {
                    warnings.add(new CheckWarning("crontab", "warning",
                            "未发现清理 catalina.out 日志的定时任务，长期运行可能撑满磁盘"));
                }
            }
        }

        MysqlReplication replication = new MysqlReplication(relayBinCount, masterSlaveStatus, masterSlaveDetail);

        if (server == null) {
            log.warn("无法解析服务器基本信息：{}", filename);
            server = new ServerInfo(projectCode, filename, role, null, null, null, null, null, null, null, null, null);
        }
        if (snapshot == null) {
            snapshot = new SnapshotInfo(filename, null, null, null, null, null, null, null, null, null, null, null);
        }

        return new ParsedLog(server, snapshot, softwareVersions, serviceVersions,
                processMetrics, largeFiles, mysqlConfig, replication, redisStatus, warnings);
    }

    // ── Section parsers ────────────────────────────────────────────────────

    private ServerInfo parseServerInfo(String section, String projectCode, String role) {
        return new ServerInfo(
                projectCode,
                extract(section, "主机名：(.+)"),
                role,
                extract(section, "服务器厂商为：(.+)"),
                extract(section, "服务器型号为：(.+)"),
                extract(section, "Serial Number:\\s*(.+)"),
                extract(section, "发行版本：(.+)"),
                extract(section, "内核：(.+)"),
                extract(section, "CPU型号: (.+)"),
                extractInt(section, "逻辑CPU个数: (\\d+)"),
                parseTotalMemory(section),
                extract(section, "IP信息:\\s*(.+)")
        );
    }

    private SnapshotInfo parseSnapshotInfo(String section, String filename) {
        Double load1m = null, load5m = null, load15m = null;
        Matcher loadM = Pattern.compile("服务器负载情况.*?:\\s*([\\d.]+),\\s*([\\d.]+),\\s*([\\d.]+)").matcher(section);
        if (loadM.find()) {
            load1m  = parseDouble(loadM.group(1));
            load5m  = parseDouble(loadM.group(2));
            load15m = parseDouble(loadM.group(3));
        }

        // After ANSI stripping the line looks like: "空闲CPU百分比(%):  92.4 "
        Double cpuIdle = extractDouble(section, "空闲CPU百分比\\(%\\):\\s*([\\d.]+)");

        // Swap: 127G  6.4G  121G  →  total=127G  used=6.4G
        Double swapTotal = null, swapUsed = null;
        Matcher swapM = Pattern.compile("Swap:\\s+(\\S+)\\s+(\\S+)").matcher(section);
        if (swapM.find()) {
            swapTotal = parseMemoryGb(swapM.group(1));
            swapUsed  = parseMemoryGb(swapM.group(2));
        }

        return new SnapshotInfo(
                filename,
                extract(section, "当前时间：(.+)"),
                extractInt(section, "硬盘使用率\\(%\\):.*?Usage: (\\d+)%"),
                extractDouble(section, "内存使用率\\(%\\): ([\\d.]+)%"),
                cpuIdle,
                load1m, load5m, load15m,
                extractInt(section, "运行时间：(\\d+) days"),
                extract(section, "最后启动：(.+)"),
                swapUsed, swapTotal
        );
    }

    private Double parseTotalMemory(String section) {
        Matcher m = Pattern.compile("Mem:\\s+(\\S+)").matcher(section);
        if (m.find()) return parseMemoryGb(m.group(1));
        return null;
    }

    private List<SoftwareVersion> parseSoftwareVersions(String section) {
        List<SoftwareVersion> list = new ArrayList<>();

        String jdk = extract(section, "JDK版本：(.+)");
        if (jdk != null) list.add(new SoftwareVersion("jdk", jdk.trim()));

        // nginx: extract "nginx/X.Y.Z" from "nginx version: nginx/X.Y.Z"
        String nginxRaw = extract(section, "nginx版本：nginx version: (.+)");
        if (nginxRaw != null) {
            Matcher m = Pattern.compile("nginx/([\\d.]+)").matcher(nginxRaw);
            list.add(new SoftwareVersion("nginx", m.find() ? m.group(1) : nginxRaw.trim()));
        }

        // mysql: store full version string
        String mysqlRaw = extract(section, "mysql版本：(.+)");
        if (mysqlRaw != null) list.add(new SoftwareVersion("mysql", mysqlRaw.trim()));

        // redis: store full version string
        String redisRaw = extract(section, "redis版本：(.+)");
        if (redisRaw != null) list.add(new SoftwareVersion("redis", redisRaw.trim()));

        // tomcat instance versions: "tomcat-api: Apache Tomcat/8.5.91"
        Pattern tomcatVer = Pattern.compile("(tomcat-\\w+): Apache Tomcat/([\\d.]+)");
        Matcher tv = tomcatVer.matcher(section);
        while (tv.find()) {
            list.add(new SoftwareVersion("tomcat-" + tv.group(1).replace("tomcat-", ""), tv.group(2)));
        }

        return list;
    }

    private List<ServiceVersion> parseServiceVersions(String section) {
        List<ServiceVersion> list = new ArrayList<>();
        for (String line : section.split("\n")) {
            line = line.trim();
            if (line.isEmpty()) continue;
            Matcher nameMatcher = Pattern.compile("^(tomcat-\\w+|jar-[\\w-]+):").matcher(line);
            if (!nameMatcher.find()) continue;
            String name = nameMatcher.group(1);
            String type = name.startsWith("tomcat") ? "tomcat" : "jar";

            Matcher m1 = Pattern.compile("git\\.branch=(\\S+)\\s+git\\.tags=(\\S+)").matcher(line);
            if (m1.find()) { list.add(new ServiceVersion(name, type, m1.group(1), m1.group(2))); continue; }

            Matcher m2 = Pattern.compile("\"git\\.branch\"=\"(\\S+)\",.*?\"git\\.tags\"=\"(\\S+)\"").matcher(line);
            if (m2.find()) { list.add(new ServiceVersion(name, type, m2.group(1), m2.group(2))); continue; }

            Matcher m3 = Pattern.compile("branch/tag=(\\S+)").matcher(line);
            if (m3.find()) { list.add(new ServiceVersion(name, type, null, m3.group(1))); continue; }

            list.add(new ServiceVersion(name, type, null, null));
        }
        return list;
    }

    private List<ProcessMetric> parseProcessMetrics(String section) {
        List<ProcessMetric> list = new ArrayList<>();
        Pattern p = Pattern.compile("(tomcat-\\w+|jar-[\\w-]+)\\s+-Xms(\\S+)\\s+-Xmx(\\S+)\\s+实际占用物理内存:\\s*([\\d.]+)G");
        Matcher m = p.matcher(section);
        while (m.find()) {
            double xms = parseMemoryGb(m.group(2));
            double xmx = parseMemoryGb(m.group(3));
            double rss = parseDouble(m.group(4));
            list.add(new ProcessMetric(m.group(1), xms, xmx, rss, rss > xmx * 1.5));
        }
        return list;
    }

    private List<LargeFile> parseLargeFiles(String section) {
        List<LargeFile> list = new ArrayList<>();
        Pattern p = Pattern.compile("([\\d.]+G)\\s+(/[^\\s]+)");
        Matcher m = p.matcher(section);
        while (m.find()) list.add(new LargeFile(m.group(2).trim(), parseMemoryGb(m.group(1))));
        return list;
    }

    private Integer parseRelayBinCount(String section) {
        for (String line : section.split("\n")) {
            line = line.trim();
            if (line.matches("\\d+")) return Integer.parseInt(line);
        }
        return null;
    }

    private MysqlConfig parseMysqlConfig(String section, Double totalMemGb) {
        Double rss     = extractDouble(section, "MySQL 实际占用内存.*?：([\\d.]+)G");
        Double runtime = extractDouble(section, "生效的 innodb_buffer_pool_size：([\\d.]+)G");
        Double config  = extractDouble(section, "/etc/my\\.cnf 中配置值：([\\d.]+)G");
        if (rss == null && runtime == null && config == null) return null;

        boolean configMatch = section.contains("配置文件与生效值一致");
        boolean hasWarning  = section.contains("⚠️");
        Double pct = (runtime != null && totalMemGb != null && totalMemGb > 0)
                ? (runtime / totalMemGb * 100) : null;

        return new MysqlConfig(rss, runtime, config, totalMemGb, pct, configMatch, hasWarning);
    }

    private void parseTimeoutWarnings(String section, List<CheckWarning> warnings) {
        // add warning for any ❌ timeout config line
        for (String line : section.split("\n")) {
            if (line.contains("❌") && line.contains("未配置")) {
                warnings.add(new CheckWarning("timeout_config", "warning",
                        "接口超时未配置：" + line.trim().replaceFirst("^❌\\s*结论：", "")));
            }
        }
    }

    private String parseMasterSlaveStatus(String section) {
        if (section.contains("非 APP") || section.contains("无需检查")) return "not_applicable";
        if (section.contains("MySQL主从状态正常")) return "normal";
        if (section.contains("MySQL主从状态异常")) return "abnormal";
        return "unknown";
    }

    private RedisStatus parseRedisStatus(String section) {
        Boolean passwordSet = null;
        String status = null, detail = null;

        if (section.contains("Redis未设置密码")) passwordSet = false;
        else if (section.contains("Redis已设置密码")) passwordSet = true;

        if (section.contains("Redis主从状态正常")) status = "normal";
        else if (section.contains("Redis主从状态异常")) {
            status = "abnormal";
            detail = "Redis主从状态异常，请手动检查";
        }

        if (passwordSet == null && status == null) return null;
        return new RedisStatus(passwordSet, status, detail);
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    private String extractProjectCode(String filename) {
        int idx = filename.indexOf('-');
        return idx > 0 ? filename.substring(0, idx) : filename.replace(".log", "");
    }

    private String extractRole(String content) {
        Matcher m = Pattern.compile("确认本机为[【「](app|db)[」】]").matcher(content);
        return m.find() ? m.group(1) : "unknown";
    }

    private String extract(String text, String pattern) {
        Matcher m = Pattern.compile(pattern).matcher(text);
        return m.find() ? m.group(1).trim() : null;
    }

    private Integer extractInt(String text, String pattern) {
        Matcher m = Pattern.compile(pattern).matcher(text);
        if (!m.find()) return null;
        try { return Integer.parseInt(m.group(1).trim()); } catch (NumberFormatException e) { return null; }
    }

    private Double extractDouble(String text, String pattern) {
        Matcher m = Pattern.compile(pattern).matcher(text);
        if (!m.find()) return null;
        return parseDouble(m.group(1).trim());
    }

    private Double parseDouble(String s) {
        if (s == null || s.isBlank()) return null;
        try { return Double.parseDouble(s.trim()); } catch (NumberFormatException e) { return null; }
    }

    private double parseMemoryGb(String s) {
        if (s == null || s.isBlank()) return 0;
        s = s.trim();
        if (s.endsWith("Gi") || s.endsWith("G") || s.endsWith("g")) {
            try { return Double.parseDouble(s.replaceAll("[Gg]i?$", "")); } catch (NumberFormatException e) { return 0; }
        }
        if (s.endsWith("Mi") || s.endsWith("M") || s.endsWith("m")) {
            try { return Double.parseDouble(s.replaceAll("[Mm]i?$", "")) / 1024.0; } catch (NumberFormatException e) { return 0; }
        }
        try { return Double.parseDouble(s); } catch (NumberFormatException e) { return 0; }
    }
}
