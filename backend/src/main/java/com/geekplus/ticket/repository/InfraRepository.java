package com.geekplus.ticket.repository;

import com.geekplus.ticket.service.InfraLogParser.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Map;

@Slf4j
@Repository
@RequiredArgsConstructor
public class InfraRepository {

    @Qualifier("jdbcTemplate")
    private final JdbcTemplate jdbc;

    public int upsertServer(ServerInfo s) {
        jdbc.update("""
            INSERT INTO server_health.servers
              (project_code, hostname, role, server_brand, server_model, serial_number,
               os_version, kernel_version, cpu_model, logical_cpu_count, total_memory_gb,
               ip_addresses, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,
              to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'))
            ON CONFLICT (hostname) DO UPDATE SET
              project_code      = EXCLUDED.project_code,
              role              = EXCLUDED.role,
              server_brand      = EXCLUDED.server_brand,
              server_model      = EXCLUDED.server_model,
              serial_number     = EXCLUDED.serial_number,
              os_version        = EXCLUDED.os_version,
              kernel_version    = EXCLUDED.kernel_version,
              cpu_model         = EXCLUDED.cpu_model,
              logical_cpu_count = EXCLUDED.logical_cpu_count,
              total_memory_gb   = EXCLUDED.total_memory_gb,
              ip_addresses      = EXCLUDED.ip_addresses,
              updated_at        = EXCLUDED.updated_at
            """,
                s.projectCode(), s.hostname(), s.role(),
                s.serverBrand(), s.serverModel(), s.serialNumber(),
                s.osVersion(), s.kernelVersion(), s.cpuModel(),
                s.logicalCpuCount(), s.totalMemoryGb(), s.ipAddresses());
        return jdbc.queryForObject(
                "SELECT id FROM server_health.servers WHERE hostname = ?",
                Integer.class, s.hostname());
    }

    public int insertSnapshot(int serverId, SnapshotInfo snap) {
        return jdbc.queryForObject("""
            INSERT INTO server_health.snapshots
              (server_id, log_filename, snapshot_time, disk_usage_pct, memory_usage_pct,
               cpu_idle_pct, load_1m, load_5m, load_15m, uptime_days, last_boot,
               swap_used_gb, swap_total_gb)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
            """,
                Integer.class,
                serverId, snap.logFilename(), snap.snapshotTime(),
                snap.diskUsagePct(), snap.memoryUsagePct(), snap.cpuIdlePct(),
                snap.load1m(), snap.load5m(), snap.load15m(),
                snap.uptimeDays(), snap.lastBoot(),
                snap.swapUsedGb(), snap.swapTotalGb());
    }

    public void insertSoftwareVersions(int snapshotId, List<SoftwareVersion> list) {
        if (list.isEmpty()) return;
        jdbc.batchUpdate(
                "INSERT INTO server_health.software_versions (snapshot_id, software_type, version_string) VALUES (?,?,?)",
                list, list.size(),
                (ps, sv) -> {
                    ps.setInt(1, snapshotId);
                    ps.setString(2, sv.softwareType());
                    ps.setString(3, sv.versionString());
                });
    }

    public void insertServiceVersions(int snapshotId, List<ServiceVersion> list) {
        if (list.isEmpty()) return;
        jdbc.batchUpdate(
                "INSERT INTO server_health.service_versions (snapshot_id, service_name, service_type, git_branch, git_tag) VALUES (?,?,?,?,?)",
                list, list.size(),
                (ps, sv) -> {
                    ps.setInt(1, snapshotId);
                    ps.setString(2, sv.serviceName());
                    ps.setString(3, sv.serviceType());
                    ps.setString(4, sv.gitBranch());
                    ps.setString(5, sv.gitTag());
                });
    }

    public void insertProcessMetrics(int snapshotId, List<ProcessMetric> list) {
        if (list.isEmpty()) return;
        jdbc.batchUpdate(
                "INSERT INTO server_health.process_metrics (snapshot_id, process_name, xms_gb, xmx_gb, actual_rss_gb, has_warning) VALUES (?,?,?,?,?,?)",
                list, list.size(),
                (ps, pm) -> {
                    ps.setInt(1, snapshotId);
                    ps.setString(2, pm.processName());
                    setDouble(ps, 3, pm.xmsGb());
                    setDouble(ps, 4, pm.xmxGb());
                    setDouble(ps, 5, pm.actualRssGb());
                    ps.setBoolean(6, pm.hasWarning());
                });
    }

    public void insertLargeFiles(int snapshotId, List<LargeFile> list) {
        if (list.isEmpty()) return;
        jdbc.batchUpdate(
                "INSERT INTO server_health.large_files (snapshot_id, file_path, size_gb) VALUES (?,?,?)",
                list, list.size(),
                (ps, lf) -> {
                    ps.setInt(1, snapshotId);
                    ps.setString(2, lf.filePath());
                    setDouble(ps, 3, lf.sizeGb());
                });
    }

    public void insertMysqlConfig(int snapshotId, MysqlConfig c) {
        if (c == null) return;
        jdbc.update("""
            INSERT INTO server_health.mysql_config
              (snapshot_id, actual_rss_gb, buffer_pool_runtime_gb, buffer_pool_config_gb,
               total_memory_gb, buffer_pool_pct, config_match, has_warning)
            VALUES (?,?,?,?,?,?,?,?)
            """,
                snapshotId, c.actualRssGb(), c.bufferPoolRuntimeGb(), c.bufferPoolConfigGb(),
                c.totalMemoryGb(), c.bufferPoolPct(), c.configMatch(), c.hasWarning());
    }

    public void insertMysqlReplication(int snapshotId, MysqlReplication r) {
        if (r == null) return;
        jdbc.update("""
            INSERT INTO server_health.mysql_replication (snapshot_id, relay_bin_count, status, status_detail)
            VALUES (?,?,?,?)
            """,
                snapshotId, r.relayBinCount(), r.status(), r.statusDetail());
    }

    public void insertRedisStatus(int snapshotId, RedisStatus rs) {
        if (rs == null) return;
        jdbc.update("""
            INSERT INTO server_health.redis_status (snapshot_id, password_set, master_slave_status, status_detail)
            VALUES (?,?,?,?)
            """,
                snapshotId, rs.passwordSet(), rs.masterSlaveStatus(), rs.statusDetail());
    }

    public void insertWarnings(int snapshotId, List<CheckWarning> list) {
        if (list.isEmpty()) return;
        jdbc.batchUpdate(
                "INSERT INTO server_health.check_warnings (snapshot_id, check_type, warning_level, message) VALUES (?,?,?,?)",
                list, list.size(),
                (ps, w) -> {
                    ps.setInt(1, snapshotId);
                    ps.setString(2, w.checkType());
                    ps.setString(3, w.warningLevel());
                    ps.setString(4, w.message());
                });
    }

    // ── Queries ────────────────────────────────────────────────────────────

    public List<Map<String, Object>> getSnapshots() {
        return jdbc.queryForList("""
            SELECT s.id as snapshot_id, s.log_filename, s.snapshot_time,
                   s.disk_usage_pct, s.memory_usage_pct, s.cpu_idle_pct,
                   s.load_1m, s.load_5m, s.load_15m, s.uptime_days, s.last_boot,
                   s.created_at,
                   srv.id as server_id, srv.project_code, srv.hostname, srv.role,
                   srv.server_brand, srv.server_model, srv.total_memory_gb,
                   (SELECT COUNT(*) FROM server_health.check_warnings w WHERE w.snapshot_id = s.id) as warning_count
            FROM server_health.snapshots s
            JOIN server_health.servers srv ON srv.id = s.server_id
            ORDER BY s.snapshot_time DESC, srv.hostname
            """);
    }

    public Map<String, Object> findByFilename(String filename) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            SELECT s.id, s.snapshot_time, srv.hostname
            FROM server_health.snapshots s
            JOIN server_health.servers srv ON srv.id = s.server_id
            WHERE s.log_filename = ?
            ORDER BY s.id DESC LIMIT 1
            """, filename);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public void deleteSnapshot(int snapshotId) {
        jdbc.update("DELETE FROM server_health.check_warnings   WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.redis_status      WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.mysql_replication WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.mysql_config      WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.large_files       WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.process_metrics   WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.service_versions  WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.software_versions WHERE snapshot_id = ?", snapshotId);
        jdbc.update("DELETE FROM server_health.snapshots         WHERE id = ?", snapshotId);
    }

    public Map<String, Object> getSnapshotDetail(int snapshotId) {
        List<Map<String, Object>> snapList = jdbc.queryForList("""
            SELECT s.*, srv.project_code, srv.hostname, srv.role, srv.server_brand,
                   srv.server_model, srv.serial_number, srv.os_version, srv.kernel_version,
                   srv.cpu_model, srv.logical_cpu_count, srv.total_memory_gb, srv.ip_addresses
            FROM server_health.snapshots s
            JOIN server_health.servers srv ON srv.id = s.server_id
            WHERE s.id = ?
            """, snapshotId);
        if (snapList.isEmpty()) return null;

        Map<String, Object> result = snapList.get(0);
        result.put("softwareVersions", jdbc.queryForList(
                "SELECT * FROM server_health.software_versions WHERE snapshot_id = ?", snapshotId));
        result.put("serviceVersions", jdbc.queryForList(
                "SELECT * FROM server_health.service_versions WHERE snapshot_id = ?", snapshotId));
        result.put("processMetrics", jdbc.queryForList(
                "SELECT * FROM server_health.process_metrics WHERE snapshot_id = ?", snapshotId));
        result.put("largeFiles", jdbc.queryForList(
                "SELECT * FROM server_health.large_files WHERE snapshot_id = ? ORDER BY size_gb DESC", snapshotId));
        result.put("mysqlConfig", jdbc.queryForList(
                "SELECT * FROM server_health.mysql_config WHERE snapshot_id = ?", snapshotId));
        result.put("mysqlReplication", jdbc.queryForList(
                "SELECT * FROM server_health.mysql_replication WHERE snapshot_id = ?", snapshotId));
        result.put("redisStatus", jdbc.queryForList(
                "SELECT * FROM server_health.redis_status WHERE snapshot_id = ?", snapshotId));
        result.put("warnings", jdbc.queryForList(
                "SELECT * FROM server_health.check_warnings WHERE snapshot_id = ? ORDER BY warning_level DESC", snapshotId));
        return result;
    }

    // ── Utility ────────────────────────────────────────────────────────────

    private void setDouble(java.sql.PreparedStatement ps, int idx, Double val) throws java.sql.SQLException {
        if (val == null) ps.setNull(idx, java.sql.Types.NUMERIC);
        else ps.setDouble(idx, val);
    }
}
