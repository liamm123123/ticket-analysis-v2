package com.geekplus.ticket.repository;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.geekplus.ticket.model.ClassificationRule;
import com.geekplus.ticket.model.PendingNew;
import com.geekplus.ticket.model.TicketClassification;
import com.geekplus.ticket.model.User;
import com.geekplus.ticket.model.VocClassification;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import jakarta.annotation.PostConstruct;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

@Slf4j
@Repository
public class SQLiteRepository {

    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public SQLiteRepository(@Qualifier("jdbcTemplate") JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @PostConstruct
    public void initSchema() {
        // users 必须最先建，因为后面的角色迁移逻辑会查这张表
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id         SERIAL PRIMARY KEY,
                email      TEXT UNIQUE NOT NULL,
                password   TEXT NOT NULL,
                name       TEXT,
                role       TEXT DEFAULT 'user',
                notification TEXT,
                created_at TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS classification_rules (
                id       SERIAL PRIMARY KEY,
                main     TEXT NOT NULL,
                sub      TEXT NOT NULL,
                "desc"   TEXT,
                keywords TEXT,
                UNIQUE(main, sub)
            )
            """);

        for (String table : List.of(
                "ticket_classifications", "ticket_classifications_non_sa",
                "ticket_classifications_v2", "ticket_classifications_non_sa_v2")) {
            jdbc.execute("""
                CREATE TABLE IF NOT EXISTS %s (
                    NO           TEXT PRIMARY KEY,
                    project_name TEXT, region TEXT, product_line TEXT, mon TEXT,
                    title        TEXT, created_date TEXT, status TEXT,
                    main TEXT, sub TEXT, method TEXT, hit_kw TEXT,
                    case_analysis TEXT, resolve_method TEXT, ticket_id TEXT,
                    created_by TEXT, pic_name TEXT, problem_no TEXT
                )
                """.formatted(table));
        }

        for (String table : List.of("ticket_classifications_v2", "ticket_classifications_non_sa_v2")) {
            jdbc.execute("ALTER TABLE " + table + " ADD COLUMN IF NOT EXISTS completeness_score INTEGER");
            jdbc.execute("ALTER TABLE " + table + " ADD COLUMN IF NOT EXISTS confidence TEXT");
            jdbc.execute("ALTER TABLE " + table + " ADD COLUMN IF NOT EXISTS affected_systems TEXT");
        }

        for (String table : List.of("ticket_classifications_deepseek_sa", "ticket_classifications_deepseek_nsa")) {
            jdbc.execute("""
                CREATE TABLE IF NOT EXISTS %s (
                    NO           TEXT PRIMARY KEY,
                    project_name TEXT, region TEXT, product_line TEXT, mon TEXT,
                    title        TEXT, created_date TEXT, status TEXT,
                    main TEXT, sub TEXT, method TEXT, hit_kw TEXT,
                    case_analysis TEXT, resolve_method TEXT, ticket_id TEXT,
                    created_by TEXT, pic_name TEXT, problem_no TEXT,
                    completeness_score INTEGER, confidence TEXT, affected_systems TEXT,
                    needs_review BOOLEAN DEFAULT FALSE, review_reason TEXT
                )
                """.formatted(table));
        }

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS app_state (
                key TEXT PRIMARY KEY,
                value TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS pending_new (
                id           SERIAL PRIMARY KEY,
                NO           TEXT UNIQUE,
                ticket_id    TEXT,
                title        TEXT,
                sub          TEXT,
                text         TEXT,
                project_name TEXT,
                suggested_kws TEXT,
                source       TEXT DEFAULT 'sa',
                created_at   TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        // One-time role migration: assign super_admin / admin by email
        Integer superCount = jdbc.queryForObject(
            "SELECT COUNT(*) FROM users WHERE role='super_admin'", Integer.class);
        if (superCount != null && superCount == 0) {
            for (String email : List.of("shenghao.chen@geekplus.com", "guangna.yue@geekplus.com"))
                jdbc.update("UPDATE users SET role='super_admin' WHERE email=?", email);
            for (String email : List.of(
                    "lichun.cao@geekplus.com", "ricky.zou@geekplus.com", "shanshan.tao@geekplus.com",
                    "fang.liu@geekplus.com", "yunhua.he@geekplus.com", "bo.zhang2@geekplus.com",
                    "xianyan.wu@geekplus.com", "jaron.liu@geekplus.com", "aengus.chen@geekplus.com",
                    "yongkang.su@geekplus.com"))
                jdbc.update("UPDATE users SET role='admin' WHERE email=?", email);
        }

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS project_skill_delta (
                project_name TEXT PRIMARY KEY,
                delta_json   TEXT NOT NULL DEFAULT '{}',
                updated_at   TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS test_analysis_results (
                id                SERIAL PRIMARY KEY,
                project_key       TEXT NOT NULL,
                run_at            TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'),
                results_json      TEXT,
                skill_delta_json  TEXT,
                parse_errors_json TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS test_analysis_report (
                id           SERIAL PRIMARY KEY,
                project_key  TEXT NOT NULL,
                report_json  TEXT,
                generated_at TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS project_skills (
                id           SERIAL PRIMARY KEY,
                project_key  TEXT NOT NULL UNIQUE,
                project_name TEXT,
                product_line TEXT,
                skill_content TEXT,
                created_at   TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'),
                updated_at   TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS auto_update_log (
                id               SERIAL PRIMARY KEY,
                status           TEXT NOT NULL,
                message          TEXT,
                new_count        INTEGER DEFAULT 0,
                reanalyzed_count INTEGER DEFAULT 0,
                type             TEXT DEFAULT 'sa',
                is_read          INTEGER DEFAULT 0,
                created_at       TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        // VOC 探索标注表（阶段一）
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS voc_explore_tags (
                no                   TEXT PRIMARY KEY,
                phenomenon_tags      TEXT,
                root_cause_tags      TEXT,
                root_cause_fields    TEXT,
                root_cause_pending   INTEGER DEFAULT 0,
                created_at           TEXT
            )
            """);

        // VOC 正式分类表（阶段二）
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS voc_classifications (
                no                        TEXT PRIMARY KEY,
                voc_id                    INTEGER,
                type                      TEXT,
                voc_type                  TEXT,
                level                     TEXT,
                title                     TEXT,
                region                    TEXT,
                project_name              TEXT,
                product_line              TEXT,
                receive_mon               TEXT,
                receive_week              TEXT,
                receive_date              TEXT,
                status                    TEXT,
                phenomenon_main           TEXT,
                phenomenon_sub            TEXT,
                phenomenon_fields         TEXT,
                phenomenon_completeness   INTEGER,
                root_cause_main           TEXT,
                root_cause_sub            TEXT,
                root_cause_fields         TEXT,
                root_cause_completeness   INTEGER,
                root_cause_pending        INTEGER DEFAULT 0,
                method                    TEXT,
                created_at                TEXT
            )
            """);
        jdbc.execute("ALTER TABLE voc_classifications ADD COLUMN IF NOT EXISTS voc_id INTEGER");
        jdbc.execute("ALTER TABLE voc_classifications ADD COLUMN IF NOT EXISTS receive_date TEXT");

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS voc_trees (
                id                SERIAL PRIMARY KEY,
                phenomenon_main   TEXT NOT NULL,
                phenomenon_sub    TEXT NOT NULL,
                content           TEXT,
                record_count      INTEGER DEFAULT 0,
                generated_at      TEXT,
                UNIQUE(phenomenon_main, phenomenon_sub)
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS voc_troubleshoot_cache (
                no          TEXT PRIMARY KEY,
                content     TEXT NOT NULL,
                created_at  TEXT NOT NULL
            )
            """);

        // 周报相关表
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS weekly_reports (
                id             SERIAL PRIMARY KEY,
                user_id        INTEGER NOT NULL,
                year_week      TEXT NOT NULL,
                next_week_plan TEXT,
                updated_at     TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'),
                UNIQUE(user_id, year_week)
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS weekly_report_items (
                id               SERIAL PRIMARY KEY,
                report_id        INTEGER NOT NULL,
                category         TEXT NOT NULL,
                key_goal         TEXT,
                content          TEXT,
                current_progress TEXT,
                completion_time  TEXT,
                status           TEXT,
                sort_order       INTEGER DEFAULT 0
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS weekly_report_summaries (
                id           SERIAL PRIMARY KEY,
                year_week    TEXT NOT NULL UNIQUE,
                summary      TEXT NOT NULL,
                generated_at TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id          SERIAL PRIMARY KEY,
                ts          BIGINT NOT NULL,
                actor       TEXT NOT NULL,
                method      TEXT NOT NULL,
                path        TEXT NOT NULL,
                params      TEXT,
                status      INTEGER,
                duration_ms INTEGER,
                llm_called  INTEGER NOT NULL DEFAULT 0,
                llm_tokens  INTEGER NOT NULL DEFAULT 0
            )
            """);
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_audit_logs_ts ON audit_logs (ts DESC)");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor)");

        // ── 版本管理平台 ──
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS vm_project_versions (
                project_code      TEXT PRIMARY KEY,
                gpm_code          TEXT,
                project_name      TEXT,
                region            TEXT,
                product_line      TEXT,
                rms               TEXT,
                wes               TEXT,
                skycube           TEXT,
                dmp               TEXT,
                ips               TEXT,
                iop               TEXT,
                gms               TEXT,
                ark               TEXT,
                gss               TEXT,
                ems               TEXT,
                last_upgrade_date TEXT,
                synced_at         TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS vm_robot_versions (
                id             SERIAL PRIMARY KEY,
                project_code   TEXT NOT NULL,
                product_series TEXT,
                ver_robot      TEXT,
                ver_upper      TEXT,
                robot_count    INTEGER,
                UNIQUE(project_code, product_series, ver_robot, ver_upper)
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS vm_upgrade_history (
                id             SERIAL PRIMARY KEY,
                project_code   TEXT,
                project_name   TEXT,
                app_code       TEXT,
                from_ver       TEXT,
                to_ver         TEXT,
                compatible_apps TEXT,
                upgrade_reason TEXT,
                upgraded_at    TEXT,
                synced_at      TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS vm_version_notes (
                id          SERIAL PRIMARY KEY,
                app_code    TEXT,
                version     TEXT,
                type        TEXT,
                content     TEXT,
                update_desc TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS ai_diagnose_history (
                id             SERIAL PRIMARY KEY,
                user_id        INTEGER NOT NULL,
                problem        TEXT NOT NULL,
                result_content TEXT,
                matched_main   TEXT DEFAULT '',
                matched_sub    TEXT DEFAULT '',
                created_at     TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_diag_hist_user ON ai_diagnose_history(user_id)");

        // 版本管理 AI 问答会话(后端持久化,跨设备同步)
        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS vm_chat_sessions (
                id          SERIAL PRIMARY KEY,
                user_id     INTEGER NOT NULL,
                title       TEXT    NOT NULL DEFAULT '新会话',
                messages    TEXT    NOT NULL DEFAULT '[]',
                created_at  TEXT    DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'),
                updated_at  TEXT    DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_vm_chat_user ON vm_chat_sessions(user_id, updated_at DESC)");

        // ── server_health schema ────────────────────────────────────────────
        jdbc.execute("CREATE SCHEMA IF NOT EXISTS server_health");

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.servers (
                id               SERIAL PRIMARY KEY,
                project_code     TEXT NOT NULL,
                hostname         TEXT NOT NULL,
                role             TEXT NOT NULL,
                server_brand     TEXT,
                server_model     TEXT,
                serial_number    TEXT,
                os_version       TEXT,
                kernel_version   TEXT,
                cpu_model        TEXT,
                logical_cpu_count INTEGER,
                total_memory_gb  NUMERIC(8,2),
                ip_addresses     TEXT,
                created_at       TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'),
                updated_at       TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'),
                UNIQUE(hostname)
            )
            """);
        jdbc.execute("ALTER TABLE server_health.servers ADD COLUMN IF NOT EXISTS kernel_version TEXT");
        jdbc.execute("ALTER TABLE server_health.servers ADD COLUMN IF NOT EXISTS ip_addresses TEXT");

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.snapshots (
                id               SERIAL PRIMARY KEY,
                server_id        INTEGER NOT NULL REFERENCES server_health.servers(id),
                log_filename     TEXT,
                snapshot_time    TEXT,
                disk_usage_pct   INTEGER,
                memory_usage_pct NUMERIC(5,2),
                cpu_idle_pct     NUMERIC(5,2),
                load_1m          NUMERIC(6,2),
                load_5m          NUMERIC(6,2),
                load_15m         NUMERIC(6,2),
                uptime_days      INTEGER,
                last_boot        TEXT,
                swap_used_gb     NUMERIC(6,2),
                swap_total_gb    NUMERIC(6,2),
                created_at       TEXT DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')
            )
            """);
        jdbc.execute("ALTER TABLE server_health.snapshots ADD COLUMN IF NOT EXISTS swap_used_gb NUMERIC(6,2)");
        jdbc.execute("ALTER TABLE server_health.snapshots ADD COLUMN IF NOT EXISTS swap_total_gb NUMERIC(6,2)");
        jdbc.execute("CREATE INDEX IF NOT EXISTS idx_sh_snap_server ON server_health.snapshots(server_id, snapshot_time DESC)");

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.software_versions (
                id            SERIAL PRIMARY KEY,
                snapshot_id   INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                software_type TEXT NOT NULL,
                version_string TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.service_versions (
                id           SERIAL PRIMARY KEY,
                snapshot_id  INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                service_name TEXT NOT NULL,
                service_type TEXT NOT NULL,
                git_branch   TEXT,
                git_tag      TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.process_metrics (
                id            SERIAL PRIMARY KEY,
                snapshot_id   INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                process_name  TEXT NOT NULL,
                xms_gb        NUMERIC(6,2),
                xmx_gb        NUMERIC(6,2),
                actual_rss_gb NUMERIC(6,2),
                has_warning   BOOLEAN DEFAULT FALSE
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.large_files (
                id          SERIAL PRIMARY KEY,
                snapshot_id INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                file_path   TEXT NOT NULL,
                size_gb     NUMERIC(8,2)
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.mysql_config (
                id                      SERIAL PRIMARY KEY,
                snapshot_id             INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                actual_rss_gb           NUMERIC(6,2),
                buffer_pool_runtime_gb  NUMERIC(6,2),
                buffer_pool_config_gb   NUMERIC(6,2),
                total_memory_gb         NUMERIC(6,2),
                buffer_pool_pct         NUMERIC(5,2),
                config_match            BOOLEAN,
                has_warning             BOOLEAN DEFAULT FALSE
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.mysql_replication (
                id             SERIAL PRIMARY KEY,
                snapshot_id    INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                relay_bin_count INTEGER,
                status         TEXT,
                status_detail  TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.redis_status (
                id                  SERIAL PRIMARY KEY,
                snapshot_id         INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                password_set        BOOLEAN,
                master_slave_status TEXT,
                status_detail       TEXT
            )
            """);

        jdbc.execute("""
            CREATE TABLE IF NOT EXISTS server_health.check_warnings (
                id            SERIAL PRIMARY KEY,
                snapshot_id   INTEGER NOT NULL REFERENCES server_health.snapshots(id),
                check_type    TEXT NOT NULL,
                warning_level TEXT NOT NULL,
                message       TEXT
            )
            """);

        log.info("PostgreSQL schema initialized");
    }

    // ── Diagnose History ───────────────────────────────────────────────────

    public int saveDiagnoseHistory(long userId, String problem, String content,
                                    String matchedMain, String matchedSub) {
        return jdbc.queryForObject(
            "INSERT INTO ai_diagnose_history (user_id, problem, result_content, matched_main, matched_sub) " +
            "VALUES (?,?,?,?,?) RETURNING id",
            Integer.class, userId, problem, content,
            matchedMain != null ? matchedMain : "",
            matchedSub  != null ? matchedSub  : "");
    }

    public List<Map<String, Object>> getDiagnoseHistoryByUser(long userId) {
        return jdbc.queryForList(
            "SELECT id, problem, matched_main, matched_sub, result_content, created_at " +
            "FROM ai_diagnose_history WHERE user_id = ? ORDER BY created_at DESC",
            userId);
    }

    public void deleteDiagnoseHistory(int id, long userId) {
        jdbc.update("DELETE FROM ai_diagnose_history WHERE id = ? AND user_id = ?", id, userId);
    }

    // ── Rules ──────────────────────────────────────────────────────────────

    public List<ClassificationRule> findAllRules() {
        return jdbc.query(
            "SELECT id, main, sub, \"desc\", keywords FROM classification_rules ORDER BY id",
            ruleRowMapper());
    }

    public void replaceAllRules(List<ClassificationRule> rules) {
        jdbc.execute("DELETE FROM classification_rules");
        for (ClassificationRule r : rules) {
            jdbc.update(
                "INSERT INTO classification_rules (main, sub, \"desc\", keywords) VALUES (?,?,?,?) ON CONFLICT (main, sub) DO NOTHING",
                r.getMain(), r.getSub(), r.getDesc(), toJson(r.getKeywords()));
        }
    }

    public ClassificationRule insertRule(ClassificationRule rule) {
        jdbc.update(
            "INSERT INTO classification_rules (main, sub, \"desc\", keywords) VALUES (?,?,?,?) ON CONFLICT (main, sub) DO UPDATE SET \"desc\"=EXCLUDED.\"desc\", keywords=EXCLUDED.keywords",
            rule.getMain(), rule.getSub(), rule.getDesc(), toJson(rule.getKeywords()));
        Long id = jdbc.queryForObject(
            "SELECT id FROM classification_rules WHERE main=? AND sub=?",
            Long.class, rule.getMain(), rule.getSub());
        rule.setId(id);
        return rule;
    }

    public void updateRule(Long id, ClassificationRule rule) {
        jdbc.update(
            "UPDATE classification_rules SET main=?, sub=?, \"desc\"=?, keywords=? WHERE id=?",
            rule.getMain(), rule.getSub(), rule.getDesc(), toJson(rule.getKeywords()), id);
    }

    public void deleteRule(Long id) {
        jdbc.update("DELETE FROM classification_rules WHERE id=?", id);
    }

    // ── Ticket Classifications ─────────────────────────────────────────────

    private static final String TICKET_COLS =
        "NO, project_name, region, product_line, mon, title, created_date, status, " +
        "main, sub, method, hit_kw, case_analysis, resolve_method, ticket_id, " +
        "created_by, pic_name, problem_no";

    private static final String V2_TICKET_COLS = TICKET_COLS + ", completeness_score, confidence, affected_systems";

    private static final String DEEPSEEK_TICKET_COLS = V2_TICKET_COLS + ", needs_review, review_reason";

    public List<TicketClassification> findAllTickets(boolean sa) {
        String table = sa ? "ticket_classifications" : "ticket_classifications_non_sa";
        return jdbc.query("SELECT " + TICKET_COLS + " FROM " + table + " ORDER BY created_date",
            ticketRowMapper());
    }

    public void upsertTickets(List<TicketClassification> tickets, boolean sa) {
        if (tickets.isEmpty()) return;
        String table = sa ? "ticket_classifications" : "ticket_classifications_non_sa";
        String sql = "INSERT INTO " + table + " (" + TICKET_COLS + ") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (NO) DO UPDATE SET project_name=EXCLUDED.project_name, region=EXCLUDED.region, product_line=EXCLUDED.product_line, mon=EXCLUDED.mon, title=EXCLUDED.title, created_date=EXCLUDED.created_date, status=EXCLUDED.status, main=EXCLUDED.main, sub=EXCLUDED.sub, method=EXCLUDED.method, hit_kw=EXCLUDED.hit_kw, case_analysis=EXCLUDED.case_analysis, resolve_method=EXCLUDED.resolve_method, ticket_id=EXCLUDED.ticket_id, created_by=EXCLUDED.created_by, pic_name=EXCLUDED.pic_name, problem_no=EXCLUDED.problem_no";
        jdbc.batchUpdate(sql, tickets, tickets.size(), (ps, t) -> {
            ps.setString(1, t.getNo());
            ps.setString(2, t.getProjectName());
            ps.setString(3, t.getRegion());
            ps.setString(4, t.getProductLine());
            ps.setString(5, t.getMon());
            ps.setString(6, t.getTitle());
            ps.setString(7, t.getCreatedDate());
            ps.setString(8, t.getStatus());
            ps.setString(9, t.getMain());
            ps.setString(10, t.getSub());
            ps.setString(11, t.getMethod());
            ps.setString(12, t.getHitKw());
            ps.setString(13, t.getCaseAnalysis());
            ps.setString(14, t.getResolveMethod());
            ps.setString(15, t.getTicketId());
            ps.setString(16, t.getCreatedBy());
            ps.setString(17, t.getPicName());
            ps.setString(18, t.getProblemNo());
        });
    }

    public void clearTickets(boolean sa) {
        String table = sa ? "ticket_classifications" : "ticket_classifications_non_sa";
        String stateKey = sa ? "last_fetch_end" : "last_fetch_end_non_sa";
        jdbc.execute("DELETE FROM " + table);
        jdbc.update("DELETE FROM app_state WHERE key=?", stateKey);
        jdbc.update("DELETE FROM app_state WHERE key=?", stateKey + "_ts");
        if (sa) {
            jdbc.execute("DELETE FROM pending_new");
        }
    }

    // ── V2 Ticket Classifications ──────────────────────────────────────────

    private static String v2Table(String type) {
        return switch (type) {
            case "sa_v2"        -> "ticket_classifications_v2";
            case "nsa_v2"       -> "ticket_classifications_non_sa_v2";
            case "sa_deepseek"  -> "ticket_classifications_deepseek_sa";
            case "nsa_deepseek" -> "ticket_classifications_deepseek_nsa";
            default -> throw new IllegalArgumentException("Unknown v2 type: " + type);
        };
    }

    public List<TicketClassification> findAllTicketsByType(String type) {
        if (type.contains("deepseek")) {
            return jdbc.query("SELECT " + DEEPSEEK_TICKET_COLS + " FROM " + v2Table(type) + " ORDER BY created_date",
                deepseekTicketRowMapper());
        }
        return jdbc.query("SELECT " + V2_TICKET_COLS + " FROM " + v2Table(type) + " ORDER BY created_date",
            v2TicketRowMapper());
    }

    public Set<String> getExistingNos(Collection<String> nos, String type) {
        if (nos.isEmpty()) return new HashSet<>();
        String placeholders = String.join(",", nos.stream().map(n -> "?").toList());
        List<String> found = jdbc.queryForList(
            "SELECT NO FROM " + v2Table(type) + " WHERE NO IN (" + placeholders + ")",
            String.class, nos.toArray());
        return new HashSet<>(found);
    }

    public void upsertTicketsByType(List<TicketClassification> tickets, String type) {
        if (tickets.isEmpty()) return;
        if (type.contains("deepseek")) {
            String sql = "INSERT INTO " + v2Table(type) + " (" + DEEPSEEK_TICKET_COLS + ") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (NO) DO UPDATE SET project_name=EXCLUDED.project_name, region=EXCLUDED.region, product_line=EXCLUDED.product_line, mon=EXCLUDED.mon, title=EXCLUDED.title, created_date=EXCLUDED.created_date, status=EXCLUDED.status, main=EXCLUDED.main, sub=EXCLUDED.sub, method=EXCLUDED.method, hit_kw=EXCLUDED.hit_kw, case_analysis=EXCLUDED.case_analysis, resolve_method=EXCLUDED.resolve_method, ticket_id=EXCLUDED.ticket_id, created_by=EXCLUDED.created_by, pic_name=EXCLUDED.pic_name, problem_no=EXCLUDED.problem_no, completeness_score=EXCLUDED.completeness_score, confidence=EXCLUDED.confidence, affected_systems=EXCLUDED.affected_systems, needs_review=EXCLUDED.needs_review, review_reason=EXCLUDED.review_reason";
            jdbc.batchUpdate(sql, tickets, tickets.size(), (ps, t) -> {
                ps.setString(1, t.getNo());
                ps.setString(2, t.getProjectName());
                ps.setString(3, t.getRegion());
                ps.setString(4, t.getProductLine());
                ps.setString(5, t.getMon());
                ps.setString(6, t.getTitle());
                ps.setString(7, t.getCreatedDate());
                ps.setString(8, t.getStatus());
                ps.setString(9, t.getMain());
                ps.setString(10, t.getSub());
                ps.setString(11, t.getMethod());
                ps.setString(12, t.getHitKw());
                ps.setString(13, t.getCaseAnalysis());
                ps.setString(14, t.getResolveMethod());
                ps.setString(15, t.getTicketId());
                ps.setString(16, t.getCreatedBy());
                ps.setString(17, t.getPicName());
                ps.setString(18, t.getProblemNo());
                if (t.getCompletenessScore() != null) ps.setInt(19, t.getCompletenessScore());
                else ps.setNull(19, java.sql.Types.INTEGER);
                ps.setString(20, t.getConfidence());
                ps.setString(21, t.getAffectedSystems());
                ps.setBoolean(22, Boolean.TRUE.equals(t.getNeedsReview()));
                ps.setString(23, t.getReviewReason());
            });
            return;
        }
        String sql = "INSERT INTO " + v2Table(type) + " (" + V2_TICKET_COLS + ") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (NO) DO UPDATE SET project_name=EXCLUDED.project_name, region=EXCLUDED.region, product_line=EXCLUDED.product_line, mon=EXCLUDED.mon, title=EXCLUDED.title, created_date=EXCLUDED.created_date, status=EXCLUDED.status, main=EXCLUDED.main, sub=EXCLUDED.sub, method=EXCLUDED.method, hit_kw=EXCLUDED.hit_kw, case_analysis=EXCLUDED.case_analysis, resolve_method=EXCLUDED.resolve_method, ticket_id=EXCLUDED.ticket_id, created_by=EXCLUDED.created_by, pic_name=EXCLUDED.pic_name, problem_no=EXCLUDED.problem_no, completeness_score=EXCLUDED.completeness_score, confidence=EXCLUDED.confidence, affected_systems=EXCLUDED.affected_systems";
        jdbc.batchUpdate(sql, tickets, tickets.size(), (ps, t) -> {
            ps.setString(1, t.getNo());
            ps.setString(2, t.getProjectName());
            ps.setString(3, t.getRegion());
            ps.setString(4, t.getProductLine());
            ps.setString(5, t.getMon());
            ps.setString(6, t.getTitle());
            ps.setString(7, t.getCreatedDate());
            ps.setString(8, t.getStatus());
            ps.setString(9, t.getMain());
            ps.setString(10, t.getSub());
            ps.setString(11, t.getMethod());
            ps.setString(12, t.getHitKw());
            ps.setString(13, t.getCaseAnalysis());
            ps.setString(14, t.getResolveMethod());
            ps.setString(15, t.getTicketId());
            ps.setString(16, t.getCreatedBy());
            ps.setString(17, t.getPicName());
            ps.setString(18, t.getProblemNo());
            if (t.getCompletenessScore() != null) ps.setInt(19, t.getCompletenessScore());
            else ps.setNull(19, java.sql.Types.INTEGER);
            ps.setString(20, t.getConfidence());
            ps.setString(21, t.getAffectedSystems());
        });
    }

    public void clearTicketsByType(String type) {
        String stateKey = switch (type) {
            case "sa_v2"        -> "v2_last_fetch_end";
            case "nsa_v2"       -> "v2_last_fetch_end_non_sa";
            case "sa_deepseek"  -> "deepseek_last_fetch_end";
            case "nsa_deepseek" -> "deepseek_last_fetch_end_non_sa";
            default -> "v2_last_fetch_end";
        };
        jdbc.execute("DELETE FROM " + v2Table(type));
        jdbc.update("DELETE FROM app_state WHERE key=?", stateKey);
        jdbc.update("DELETE FROM app_state WHERE key=?", stateKey + "_ts");
    }

    // ── App State ─────────────────────────────────────────────────────────

    /** 返回 v2 分类表中最新一条工单的日期（yyyy-MM-dd），用于 state key 丢失时的安全兜底。 */
    public Optional<String> getLatestClassifiedDate(String type) {
        String table = v2Table(type);
        List<String> rows = jdbc.query(
            "SELECT substr(MAX(created_date), 1, 10) FROM " + table,
            (rs, i) -> rs.getString(1));
        String val = rows.isEmpty() ? null : rows.get(0);
        return (val == null || val.isBlank()) ? Optional.empty() : Optional.of(val);
    }

    public Optional<String> getState(String key) {
        List<String> rows = jdbc.query(
            "SELECT value FROM app_state WHERE key=?",
            (rs, i) -> rs.getString(1), key);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public void setState(String key, String value) {
        jdbc.update("INSERT INTO app_state (key,value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", key, value);
    }

    // ── Pending New ───────────────────────────────────────────────────────

    public List<PendingNew> findAllPending() {
        return jdbc.query(
            "SELECT id, NO, ticket_id, title, sub, text, project_name, suggested_kws, source, created_at FROM pending_new ORDER BY id",
            pendingRowMapper());
    }

    public List<PendingNew> findPendingBySource(String source) {
        String tcTable = "nsa".equals(source) ? "ticket_classifications_non_sa" : "ticket_classifications";
        return jdbc.query(
            "SELECT p.id, p.NO, COALESCE(p.ticket_id, t.ticket_id) AS ticket_id, " +
            "p.title, p.sub, p.text, p.project_name, p.suggested_kws, p.source, p.created_at " +
            "FROM pending_new p LEFT JOIN " + tcTable + " t ON p.NO = t.NO " +
            "WHERE p.source=? ORDER BY p.id",
            pendingRowMapper(), source);
    }

    public void upsertPending(PendingNew p) {
        jdbc.update(
            "INSERT INTO pending_new (NO, ticket_id, title, sub, text, project_name, suggested_kws, source) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (NO) DO NOTHING",
            p.getNo(), p.getTicketId(), p.getTitle(), p.getSub(), p.getText(),
            p.getProjectName(), toJson(p.getSuggestedKws()), p.getSource());
    }

    public void deletePending(Integer id) {
        jdbc.update("DELETE FROM pending_new WHERE id=?", id);
    }

    public void deletePendingByNo(String no) {
        jdbc.update("DELETE FROM pending_new WHERE NO=?", no);
    }

    // ── Users ─────────────────────────────────────────────────────────────

    public Optional<User> findUserByEmail(String email) {
        List<User> rows = jdbc.query(
            "SELECT id, email, password, name, role, created_at FROM users WHERE email=?",
            (rs, i) -> User.builder()
                .id(rs.getLong("id"))
                .email(rs.getString("email"))
                .password(rs.getString("password"))
                .name(rs.getString("name"))
                .role(rs.getString("role"))
                .createdAt(rs.getString("created_at"))
                .build(),
            email);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public void insertUser(User user) {
        jdbc.update(
            "INSERT INTO users (email, password, name, role) VALUES (?,?,?,?)",
            user.getEmail(), user.getPassword(), user.getName(),
            user.getRole() != null ? user.getRole() : "user");
    }

    public int countUsers() {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM users", Integer.class);
        return count != null ? count : 0;
    }

    public List<User> findAllUsers() {
        return jdbc.query(
            "SELECT id, email, password, name, role, created_at FROM users ORDER BY id",
            (rs, i) -> User.builder()
                .id(rs.getLong("id"))
                .email(rs.getString("email"))
                .name(rs.getString("name"))
                .role(rs.getString("role"))
                .createdAt(rs.getString("created_at"))
                .build());
    }

    public void updateUserRole(Long id, String role) {
        jdbc.update("UPDATE users SET role=? WHERE id=?", role, id);
    }

    public void deleteUser(Long id) {
        jdbc.update("DELETE FROM users WHERE id=?", id);
    }

    // ── Test / Sampling ───────────────────────────────────────────────────

    public List<TicketClassification> sampleTickets(int n, boolean sa) {
        String table = sa ? "ticket_classifications" : "ticket_classifications_non_sa";
        return jdbc.query(
            "SELECT " + TICKET_COLS + " FROM " + table + " ORDER BY RANDOM() LIMIT " + n,
            ticketRowMapper());
    }

    public List<String> getFailedTicketNos(boolean sa) {
        String table = sa ? "ticket_classifications" : "ticket_classifications_non_sa";
        return jdbc.queryForList(
            "SELECT NO FROM " + table + " WHERE method='llm_failed'", String.class);
    }

    public List<String> getFailedTicketNosByType(String type) {
        String table = v2Table(type);
        String failedMethod = type.contains("deepseek") ? "llm_deepseek_failed" : "llm_v2_failed";
        return jdbc.queryForList(
            "SELECT NO FROM " + table + " WHERE method=?", String.class, failedMethod);
    }

    public List<TicketClassification> getTicketsByProjectMonthsProductLine(
            String projectKeyword, List<String> months, String productLine) {
        if (months == null || months.isEmpty()) return Collections.emptyList();
        String placeholders = String.join(",", Collections.nCopies(months.size(), "?"));
        Object[] params = new Object[months.size() + 2];
        params[0] = "%" + projectKeyword + "%";
        for (int i = 0; i < months.size(); i++) params[i + 1] = months.get(i);
        params[months.size() + 1] = productLine;
        return jdbc.query(
            "SELECT " + TICKET_COLS + " FROM ticket_classifications" +
            " WHERE project_name LIKE ? AND mon IN (" + placeholders + ") AND product_line = ? ORDER BY mon, created_date",
            ticketRowMapper(), params);
    }

    // ── Test Analysis Results ─────────────────────────────────────────────

    public void saveTestResult(String projectKey, String resultsJson, String skillDeltaJson, String parseErrorsJson) {
        jdbc.update(
            "INSERT INTO test_analysis_results (project_key, results_json, skill_delta_json, parse_errors_json) VALUES (?,?,?,?)",
            projectKey, resultsJson, skillDeltaJson, parseErrorsJson);
    }

    public Optional<Map<String, String>> getLatestTestResult(String projectKey) {
        List<Map<String, String>> rows = jdbc.query(
            "SELECT results_json, skill_delta_json, parse_errors_json, run_at FROM test_analysis_results" +
            " WHERE project_key = ? ORDER BY id DESC LIMIT 1",
            (rs, i) -> {
                Map<String, String> m = new java.util.HashMap<>();
                m.put("results_json", rs.getString("results_json"));
                m.put("skill_delta_json", rs.getString("skill_delta_json"));
                m.put("parse_errors_json", rs.getString("parse_errors_json"));
                m.put("run_at", rs.getString("run_at"));
                return m;
            }, projectKey);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public void saveTestReport(String projectKey, String reportJson) {
        jdbc.update("DELETE FROM test_analysis_report WHERE project_key = ?", projectKey);
        jdbc.update("INSERT INTO test_analysis_report (project_key, report_json) VALUES (?,?)",
                projectKey, reportJson);
    }

    public Optional<String> getLatestTestReport(String projectKey) {
        List<String> rows = jdbc.query(
            "SELECT report_json FROM test_analysis_report WHERE project_key = ? ORDER BY id DESC LIMIT 1",
            (rs, i) -> rs.getString("report_json"), projectKey);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    // ── Report Queries ────────────────────────────────────────────────────

    /**
     * 从分类表查询，按项目关键词+月份列表过滤。
     * type: "sa"=仅SA表, "nsa"=仅非SA表, 其他=两表UNION
     * 返回字段：NO, project_name, mon, main, sub, source(sa/nsa)
     */
    /**
     * months=null + startDate/endDate → filter by created_date range
     * months!=null + startDate/endDate=null → filter by mon IN (months)  [original behavior]
     */
    public List<Map<String, String>> getTicketsForReport(String projectKeyword, List<String> months,
                                                         String startDate, String endDate, String type) {
        boolean useDate = (startDate != null && endDate != null);
        if (!useDate && (months == null || months.isEmpty())) return Collections.emptyList();

        String like = "%" + projectKeyword + "%";
        // endDate inclusive: use < next day to cover the full day regardless of HH:mm:ss
        String endDateExcl = useDate
            ? java.time.LocalDate.parse(endDate).plusDays(1).toString()
            : null;

        String dateFilter = useDate
            ? "substr(created_date,1,10) >= ? AND substr(created_date,1,10) < ?"
            : "mon IN (%s)".formatted(String.join(",", Collections.nCopies(months.size(), "?")));

        String sql;
        Object[] params;
        String cols       = "NO, ticket_id, project_name, mon, main, sub, created_date, method";
        String colsWithConf = cols + ", confidence";

        if ("sa".equals(type)) {
            sql = "SELECT " + cols + ", 'sa' AS source FROM ticket_classifications" +
                  " WHERE project_name LIKE ? AND " + dateFilter + " ORDER BY mon, main";
            params = buildParams(like, months, startDate, endDateExcl, useDate, 1);
        } else if ("nsa".equals(type)) {
            sql = "SELECT " + cols + ", 'nsa' AS source FROM ticket_classifications_non_sa" +
                  " WHERE project_name LIKE ? AND " + dateFilter + " ORDER BY mon, main";
            params = buildParams(like, months, startDate, endDateExcl, useDate, 1);
        } else if ("sa_v2".equals(type)) {
            sql = "SELECT " + colsWithConf + ", 'sa_v2' AS source FROM ticket_classifications_v2" +
                  " WHERE project_name LIKE ? AND " + dateFilter + " ORDER BY mon, main";
            params = buildParams(like, months, startDate, endDateExcl, useDate, 1);
        } else if ("nsa_v2".equals(type)) {
            sql = "SELECT " + colsWithConf + ", 'nsa_v2' AS source FROM ticket_classifications_non_sa_v2" +
                  " WHERE project_name LIKE ? AND " + dateFilter + " ORDER BY mon, main";
            params = buildParams(like, months, startDate, endDateExcl, useDate, 1);
        } else {
            sql = "SELECT " + cols + ", 'sa' AS source FROM ticket_classifications" +
                  " WHERE project_name LIKE ? AND " + dateFilter +
                  " UNION ALL" +
                  " SELECT " + cols + ", 'nsa' AS source FROM ticket_classifications_non_sa" +
                  " WHERE project_name LIKE ? AND " + dateFilter +
                  " ORDER BY mon, main";
            params = buildParams(like, months, startDate, endDateExcl, useDate, 2);
        }

        return jdbc.query(sql, (rs, i) -> {
            Map<String, String> m = new HashMap<>();
            m.put("no", rs.getString("NO"));
            m.put("ticket_id", safeGet(rs, "ticket_id"));
            m.put("project_name", rs.getString("project_name"));
            m.put("mon", rs.getString("mon"));
            m.put("main", rs.getString("main"));
            m.put("sub", rs.getString("sub"));
            m.put("source", rs.getString("source"));
            m.put("created_date", safeGet(rs, "created_date"));
            m.put("method", safeGet(rs, "method"));
            m.put("confidence", safeGet(rs, "confidence"));
            return m;
        }, params);
    }

    private Object[] buildParams(String like, List<String> months, String startDate, String endDateExcl,
                                 boolean useDate, int repetitions) {
        List<Object> p = new ArrayList<>();
        for (int r = 0; r < repetitions; r++) {
            p.add(like);
            if (useDate) {
                p.add(startDate);
                p.add(endDateExcl);
            } else {
                p.addAll(months);
            }
        }
        return p.toArray();
    }

    private String safeGet(java.sql.ResultSet rs, String col) {
        try { String v = rs.getString(col); return v != null ? v : ""; }
        catch (Exception e) { return ""; }
    }

    /**
     * 获取项目名列表，type: "sa"=仅SA表, "nsa"=仅非SA表, 其他=两表UNION（非空，排序）。
     */
    public List<String> getDistinctProjectNames(String type) {
        String sql;
        if ("sa".equals(type)) {
            sql = "SELECT DISTINCT project_name FROM ticket_classifications WHERE project_name IS NOT NULL AND project_name != '' ORDER BY project_name";
        } else if ("nsa".equals(type)) {
            sql = "SELECT DISTINCT project_name FROM ticket_classifications_non_sa WHERE project_name IS NOT NULL AND project_name != '' ORDER BY project_name";
        } else if ("sa_v2".equals(type)) {
            sql = "SELECT DISTINCT project_name FROM ticket_classifications_v2 WHERE project_name IS NOT NULL AND project_name != '' ORDER BY project_name";
        } else if ("nsa_v2".equals(type)) {
            sql = "SELECT DISTINCT project_name FROM ticket_classifications_non_sa_v2 WHERE project_name IS NOT NULL AND project_name != '' ORDER BY project_name";
        } else {
            sql = """
                SELECT DISTINCT project_name FROM (
                    SELECT project_name FROM ticket_classifications WHERE project_name IS NOT NULL AND project_name != ''
                    UNION
                    SELECT project_name FROM ticket_classifications_non_sa WHERE project_name IS NOT NULL AND project_name != ''
                ) ORDER BY project_name
                """;
        }
        return jdbc.query(sql, (rs, i) -> rs.getString("project_name"));
    }

    // ── Project Skill Deltas ──────────────────────────────────────────────

    public void mergeProjectSkillDeltas(Map<String, Map<String, List<Map<String, Object>>>> deltaByProject) {
        if (deltaByProject == null || deltaByProject.isEmpty()) return;
        ObjectMapper om = new ObjectMapper();
        String[] categories = {"new_term_mappings", "new_scenarios", "new_system_relations", "classification_corrections"};
        String[] dedupKeys  = {"colloquial", "scenario", "system", "pattern"};
        String now = java.time.LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));

        for (Map.Entry<String, Map<String, List<Map<String, Object>>>> entry : deltaByProject.entrySet()) {
            String project = entry.getKey();
            if (project == null || project.isBlank()) continue;
            Map<String, List<Map<String, Object>>> incoming = entry.getValue();

            // Load existing
            Map<String, List<Map<String, Object>>> merged = new LinkedHashMap<>();
            List<String> existing = jdbc.query(
                "SELECT delta_json FROM project_skill_delta WHERE project_name = ?",
                (rs, i) -> rs.getString(1), project);
            if (!existing.isEmpty()) {
                try {
                    merged = om.readValue(existing.get(0),
                        new TypeReference<Map<String, List<Map<String, Object>>>>() {});
                } catch (Exception ignored) {}
            }

            for (int ci = 0; ci < categories.length; ci++) {
                String cat = categories[ci];
                String dedup = dedupKeys[ci];
                List<Map<String, Object>> base = merged.computeIfAbsent(cat, k -> new ArrayList<>());
                Set<String> seen = new HashSet<>();
                for (Map<String, Object> item : base) {
                    Object k = item.get(dedup);
                    if (k != null) seen.add(k.toString());
                }
                for (Map<String, Object> item : incoming.getOrDefault(cat, List.of())) {
                    Object k = item.get(dedup);
                    String ks = k != null ? k.toString() : "";
                    if (!ks.isEmpty() && seen.add(ks)) base.add(item);
                }
            }

            try {
                jdbc.update("INSERT INTO project_skill_delta (project_name, delta_json, updated_at) VALUES (?,?,?) ON CONFLICT (project_name) DO UPDATE SET delta_json=EXCLUDED.delta_json, updated_at=EXCLUDED.updated_at",
                    project, om.writeValueAsString(merged), now);
            } catch (Exception e) {
                log.warn("Failed to save skill delta for {}: {}", project, e.getMessage());
            }
        }
    }

    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> getAllProjectSkillDeltas() {
        ObjectMapper om = new ObjectMapper();
        return jdbc.query(
            "SELECT project_name, delta_json, updated_at FROM project_skill_delta ORDER BY project_name",
            (rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("projectName", rs.getString("project_name"));
                m.put("updatedAt", rs.getString("updated_at"));
                try {
                    m.put("delta", om.readValue(rs.getString("delta_json"),
                        new TypeReference<Map<String, Object>>() {}));
                } catch (Exception e) {
                    m.put("delta", Map.of());
                }
                return m;
            });
    }

    public Optional<String> getTicketIdByNo(String no) {
        for (String table : List.of(
                "ticket_classifications_v2", "ticket_classifications_non_sa_v2",
                "ticket_classifications", "ticket_classifications_non_sa")) {
            try {
                List<String> rows = jdbc.query(
                    "SELECT ticket_id FROM " + table + " WHERE NO=? AND ticket_id IS NOT NULL LIMIT 1",
                    (rs, i) -> rs.getString(1), no);
                if (!rows.isEmpty() && rows.get(0) != null && !rows.get(0).isBlank()) {
                    return Optional.of(rows.get(0));
                }
            } catch (Exception ignored) {}
        }
        return Optional.empty();
    }

    public void setUserNotification(Long id, String msg) {
        jdbc.update("UPDATE users SET notification=? WHERE id=?", msg, id);
    }

    public Optional<Map<String, String>> getAndClearNotification(String email) {
        List<Map<String, String>> rows = jdbc.query(
            "SELECT notification, role FROM users WHERE email=? AND notification IS NOT NULL",
            (rs, i) -> {
                Map<String, String> m = new HashMap<>();
                m.put("notification", rs.getString("notification"));
                m.put("role", rs.getString("role"));
                return m;
            }, email);
        if (rows.isEmpty()) return Optional.empty();
        jdbc.update("UPDATE users SET notification=NULL WHERE email=?", email);
        return Optional.of(rows.get(0));
    }

    // ── Row Mappers ───────────────────────────────────────────────────────

    private RowMapper<ClassificationRule> ruleRowMapper() {
        return (rs, i) -> ClassificationRule.builder()
            .id(rs.getLong("id"))
            .main(rs.getString("main"))
            .sub(rs.getString("sub"))
            .desc(rs.getString("desc"))
            .keywords(fromJson(rs.getString("keywords")))
            .build();
    }

    private RowMapper<TicketClassification> ticketRowMapper() {
        return (rs, i) -> TicketClassification.builder()
            .no(rs.getString("NO"))
            .projectName(rs.getString("project_name"))
            .region(rs.getString("region"))
            .productLine(rs.getString("product_line"))
            .mon(rs.getString("mon"))
            .title(rs.getString("title"))
            .createdDate(rs.getString("created_date"))
            .status(rs.getString("status"))
            .main(rs.getString("main"))
            .sub(rs.getString("sub"))
            .method(rs.getString("method"))
            .hitKw(rs.getString("hit_kw"))
            .caseAnalysis(rs.getString("case_analysis"))
            .resolveMethod(rs.getString("resolve_method"))
            .ticketId(rs.getString("ticket_id"))
            .createdBy(rs.getString("created_by"))
            .picName(rs.getString("pic_name"))
            .problemNo(rs.getString("problem_no"))
            .build();
    }

    private RowMapper<TicketClassification> v2TicketRowMapper() {
        return (rs, i) -> {
            int cs = rs.getInt("completeness_score");
            return TicketClassification.builder()
                .no(rs.getString("NO"))
                .projectName(rs.getString("project_name"))
                .region(rs.getString("region"))
                .productLine(rs.getString("product_line"))
                .mon(rs.getString("mon"))
                .title(rs.getString("title"))
                .createdDate(rs.getString("created_date"))
                .status(rs.getString("status"))
                .main(rs.getString("main"))
                .sub(rs.getString("sub"))
                .method(rs.getString("method"))
                .hitKw(rs.getString("hit_kw"))
                .caseAnalysis(rs.getString("case_analysis"))
                .resolveMethod(rs.getString("resolve_method"))
                .ticketId(rs.getString("ticket_id"))
                .createdBy(rs.getString("created_by"))
                .picName(rs.getString("pic_name"))
                .problemNo(rs.getString("problem_no"))
                .completenessScore(rs.wasNull() ? null : cs)
                .confidence(rs.getString("confidence"))
                .affectedSystems(rs.getString("affected_systems"))
                .build();
        };
    }

    private RowMapper<TicketClassification> deepseekTicketRowMapper() {
        return (rs, i) -> {
            int cs = rs.getInt("completeness_score");
            return TicketClassification.builder()
                .no(rs.getString("NO"))
                .projectName(rs.getString("project_name"))
                .region(rs.getString("region"))
                .productLine(rs.getString("product_line"))
                .mon(rs.getString("mon"))
                .title(rs.getString("title"))
                .createdDate(rs.getString("created_date"))
                .status(rs.getString("status"))
                .main(rs.getString("main"))
                .sub(rs.getString("sub"))
                .method(rs.getString("method"))
                .hitKw(rs.getString("hit_kw"))
                .caseAnalysis(rs.getString("case_analysis"))
                .resolveMethod(rs.getString("resolve_method"))
                .ticketId(rs.getString("ticket_id"))
                .createdBy(rs.getString("created_by"))
                .picName(rs.getString("pic_name"))
                .problemNo(rs.getString("problem_no"))
                .completenessScore(rs.wasNull() ? null : cs)
                .confidence(rs.getString("confidence"))
                .affectedSystems(rs.getString("affected_systems"))
                .needsReview(rs.getBoolean("needs_review"))
                .reviewReason(rs.getString("review_reason"))
                .build();
        };
    }

    private RowMapper<PendingNew> pendingRowMapper() {
        return (rs, i) -> PendingNew.builder()
            .id(rs.getInt("id"))
            .no(rs.getString("NO"))
            .ticketId(rs.getString("ticket_id"))
            .title(rs.getString("title"))
            .sub(rs.getString("sub"))
            .text(rs.getString("text"))
            .projectName(rs.getString("project_name"))
            .suggestedKws(fromJson(rs.getString("suggested_kws")))
            .source(rs.getString("source"))
            .createdAt(rs.getString("created_at"))
            .build();
    }

    // ── JSON Helpers ──────────────────────────────────────────────────────

    private String toJson(List<String> list) {
        try {
            return objectMapper.writeValueAsString(list == null ? Collections.emptyList() : list);
        } catch (Exception e) { return "[]"; }
    }

    private List<String> fromJson(String json) {
        if (json == null || json.isBlank()) return Collections.emptyList();
        try {
            return objectMapper.readValue(json, new TypeReference<List<String>>() {});
        } catch (Exception e) { return Collections.emptyList(); }
    }

    // ── VOC Explore (Phase 1) ─────────────────────────────────────────────

    public void upsertVocExploreTags(List<Map<String, Object>> rows) {
        String sql = """
            INSERT INTO voc_explore_tags
              (no, phenomenon_tags, root_cause_tags, root_cause_fields, root_cause_pending, created_at)
            VALUES (?,?,?,?,?,to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'))
            ON CONFLICT (no) DO UPDATE SET
              phenomenon_tags=EXCLUDED.phenomenon_tags,
              root_cause_tags=EXCLUDED.root_cause_tags,
              root_cause_fields=EXCLUDED.root_cause_fields,
              root_cause_pending=EXCLUDED.root_cause_pending
            """;
        jdbc.batchUpdate(sql, rows, rows.size(), (ps, row) -> {
            ps.setString(1, (String) row.get("no"));
            ps.setString(2, (String) row.get("phenomenonTags"));
            ps.setString(3, (String) row.get("rootCauseTags"));
            ps.setString(4, (String) row.get("rootCauseFields"));
            ps.setInt(5, Boolean.TRUE.equals(row.get("rootCausePending")) ? 1 : 0);
        });
    }

    public void clearVocExploreTags() {
        jdbc.execute("DELETE FROM voc_explore_tags");
        setState("voc_explore_last_no", null);
    }

    /** 返回 phenomenon 和 root_cause 两个方向的 top-N 词频 */
    public Map<String, Object> getVocExploreSummary() {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT phenomenon_tags, root_cause_tags, root_cause_fields, root_cause_pending FROM voc_explore_tags");

        Map<String, Integer> phenFreq = new LinkedHashMap<>();
        Map<String, Integer> rcFreq   = new LinkedHashMap<>();
        int total = rows.size(), rcPending = 0;

        for (Map<String, Object> row : rows) {
            for (String tag : fromJson((String) row.get("phenomenon_tags"))) {
                String t = tag.trim();
                if (!t.isBlank()) phenFreq.merge(t, 1, Integer::sum);
            }
            if (Integer.valueOf(1).equals(row.get("root_cause_pending"))) {
                rcPending++;
            } else {
                for (String tag : fromJson((String) row.get("root_cause_tags"))) {
                    String t = tag.trim();
                    if (!t.isBlank()) rcFreq.merge(t, 1, Integer::sum);
                }
            }
        }

        // 按频次降序排列
        List<Map<String, Object>> phenList = phenFreq.entrySet().stream()
            .sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
            .map(e -> Map.<String, Object>of("tag", e.getKey(), "count", e.getValue()))
            .toList();
        List<Map<String, Object>> rcList = rcFreq.entrySet().stream()
            .sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
            .map(e -> Map.<String, Object>of("tag", e.getKey(), "count", e.getValue()))
            .toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("total", total);
        result.put("rootCausePending", rcPending);
        result.put("phenomenonTags", phenList);
        result.put("rootCauseTags", rcList);
        return result;
    }

    // ── VOC Classifications (Phase 2) ─────────────────────────────────────

    public Set<String> getExistingVocClassificationNos() {
        return new HashSet<>(jdbc.queryForList(
            "SELECT no FROM voc_classifications WHERE method != 'llm_voc_failed'", String.class));
    }

    public void upsertVocClassifications(List<VocClassification> list) {
        String sql = """
            INSERT INTO voc_classifications
              (no, voc_id, type, voc_type, level, title, region, project_name, product_line,
               receive_mon, receive_week, receive_date, status,
               phenomenon_main, phenomenon_sub, phenomenon_fields, phenomenon_completeness,
               root_cause_main, root_cause_sub, root_cause_fields, root_cause_completeness,
               root_cause_pending, method, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'))
            ON CONFLICT (no) DO UPDATE SET
              voc_id=EXCLUDED.voc_id, type=EXCLUDED.type, voc_type=EXCLUDED.voc_type,
              level=EXCLUDED.level, title=EXCLUDED.title, region=EXCLUDED.region,
              project_name=EXCLUDED.project_name, product_line=EXCLUDED.product_line,
              receive_mon=EXCLUDED.receive_mon, receive_week=EXCLUDED.receive_week,
              receive_date=EXCLUDED.receive_date, status=EXCLUDED.status,
              phenomenon_main=EXCLUDED.phenomenon_main, phenomenon_sub=EXCLUDED.phenomenon_sub,
              phenomenon_fields=EXCLUDED.phenomenon_fields, phenomenon_completeness=EXCLUDED.phenomenon_completeness,
              root_cause_main=EXCLUDED.root_cause_main, root_cause_sub=EXCLUDED.root_cause_sub,
              root_cause_fields=EXCLUDED.root_cause_fields, root_cause_completeness=EXCLUDED.root_cause_completeness,
              root_cause_pending=EXCLUDED.root_cause_pending, method=EXCLUDED.method
            """;
        jdbc.batchUpdate(sql, list, list.size(), (ps, v) -> {
            ps.setString(1, v.getNo());
            ps.setObject(2, v.getVocId());
            ps.setString(3, v.getType());
            ps.setString(4, v.getVocType());
            ps.setString(5, v.getLevel());
            ps.setString(6, v.getTitle());
            ps.setString(7, v.getRegion());
            ps.setString(8, v.getProjectName());
            ps.setString(9, v.getProductLine());
            ps.setString(10, v.getReceiveMon());
            ps.setString(11, v.getReceiveWeek());
            ps.setString(12, v.getReceiveDate());
            ps.setString(13, v.getStatus());
            ps.setString(14, v.getPhenomenonMain());
            ps.setString(15, v.getPhenomenonSub());
            ps.setString(16, v.getPhenomenonFields());
            ps.setObject(17, v.getPhenomenonCompleteness());
            ps.setString(18, v.getRootCauseMain());
            ps.setString(19, v.getRootCauseSub());
            ps.setString(20, v.getRootCauseFields());
            ps.setObject(21, v.getRootCauseCompleteness());
            ps.setInt(22, Boolean.TRUE.equals(v.getRootCausePending()) ? 1 : 0);
            ps.setString(23, v.getMethod());
        });
    }

    public void clearVocClassifications() {
        jdbc.execute("DELETE FROM voc_classifications");
        setState("voc_classify_last_no", null);
    }

    public List<VocClassification> getVocClassifications(String mon, String phenomenonMain, String rootCauseMain) {
        StringBuilder sb = new StringBuilder("SELECT * FROM voc_classifications WHERE 1=1");
        List<Object> params = new ArrayList<>();
        if (mon != null && !mon.isBlank()) { sb.append(" AND receive_mon=?"); params.add(mon); }
        if (phenomenonMain != null && !phenomenonMain.isBlank()) { sb.append(" AND phenomenon_main=?"); params.add(phenomenonMain); }
        if (rootCauseMain != null && !rootCauseMain.isBlank()) { sb.append(" AND root_cause_main=?"); params.add(rootCauseMain); }
        sb.append(" ORDER BY no");
        return jdbc.query(sb.toString(), vocRowMapper(), params.toArray());
    }

    public Map<String, VocClassification> getVocClassificationsByNos(List<String> nos) {
        if (nos == null || nos.isEmpty()) return Map.of();
        String placeholders = String.join(",", nos.stream().map(n -> "?").toList());
        List<VocClassification> list = jdbc.query(
            "SELECT * FROM voc_classifications WHERE no IN (" + placeholders + ")",
            vocRowMapper(), nos.toArray());
        Map<String, VocClassification> map = new LinkedHashMap<>();
        list.forEach(v -> map.put(v.getNo(), v));
        return map;
    }

    public Map<String, Object> getVocStats() {
        Map<String, Object> stats = new LinkedHashMap<>();

        stats.put("total", jdbc.queryForObject("SELECT COUNT(*) FROM voc_classifications", Integer.class));
        stats.put("phenomenonClassified", jdbc.queryForObject(
            "SELECT COUNT(*) FROM voc_classifications WHERE phenomenon_main IS NOT NULL", Integer.class));
        stats.put("rootCauseClassified", jdbc.queryForObject(
            "SELECT COUNT(*) FROM voc_classifications WHERE root_cause_pending=0 AND root_cause_main IS NOT NULL", Integer.class));
        stats.put("rootCausePending", jdbc.queryForObject(
            "SELECT COUNT(*) FROM voc_classifications WHERE root_cause_pending=1", Integer.class));

        stats.put("regionCounts", jdbc.queryForList(
            "SELECT region, COUNT(*) as cnt FROM voc_classifications WHERE region IS NOT NULL GROUP BY region ORDER BY cnt DESC"));
        stats.put("levelCounts", jdbc.queryForList(
            "SELECT level, COUNT(*) as cnt FROM voc_classifications WHERE level IS NOT NULL GROUP BY level ORDER BY cnt DESC"));
        stats.put("productLineCounts", jdbc.queryForList(
            "SELECT product_line, COUNT(*) as cnt FROM voc_classifications WHERE product_line IS NOT NULL GROUP BY product_line ORDER BY cnt DESC"));
        stats.put("monthlyTrend", jdbc.queryForList(
            "SELECT receive_mon, COUNT(*) as cnt FROM voc_classifications WHERE receive_mon IS NOT NULL GROUP BY receive_mon ORDER BY receive_mon"));
        stats.put("weeklyTrend", jdbc.queryForList(
            "SELECT receive_week, COUNT(*) as cnt FROM voc_classifications WHERE receive_week IS NOT NULL GROUP BY receive_week ORDER BY receive_week"));
        stats.put("phenomenonDist", jdbc.queryForList(
            "SELECT phenomenon_main, phenomenon_sub, COUNT(*) as cnt FROM voc_classifications WHERE phenomenon_main IS NOT NULL GROUP BY phenomenon_main, phenomenon_sub ORDER BY cnt DESC"));
        stats.put("rootCauseDist", jdbc.queryForList(
            "SELECT root_cause_main, root_cause_sub, COUNT(*) as cnt FROM voc_classifications WHERE root_cause_pending=0 AND root_cause_main IS NOT NULL GROUP BY root_cause_main, root_cause_sub ORDER BY cnt DESC"));
        stats.put("completenessDist", jdbc.queryForList(
            "SELECT root_cause_completeness, COUNT(*) as cnt FROM voc_classifications GROUP BY root_cause_completeness ORDER BY root_cause_completeness DESC"));
        stats.put("monthlyPhenomenon", jdbc.queryForList(
            "SELECT receive_mon, COALESCE(phenomenon_main, '未分类') AS phenomenon_main, COUNT(*) AS cnt" +
            " FROM voc_classifications WHERE receive_mon IS NOT NULL" +
            " GROUP BY receive_mon, phenomenon_main ORDER BY receive_mon"));
        stats.put("monthlyRootCause", jdbc.queryForList(
            "SELECT receive_mon," +
            " CASE WHEN root_cause_pending=1 THEN '根因待补充' WHEN root_cause_main IS NULL THEN '未分类' ELSE root_cause_main END AS root_cause_main," +
            " COUNT(*) AS cnt" +
            " FROM voc_classifications WHERE receive_mon IS NOT NULL" +
            " GROUP BY receive_mon, root_cause_main, root_cause_pending ORDER BY receive_mon"));

        return stats;
    }

    private RowMapper<VocClassification> vocRowMapper() {
        return (rs, i) -> VocClassification.builder()
            .no(rs.getString("no"))
            .vocId(rs.getLong("voc_id") == 0 ? null : rs.getLong("voc_id"))
            .type(rs.getString("type"))
            .vocType(rs.getString("voc_type"))
            .level(rs.getString("level"))
            .title(rs.getString("title"))
            .region(rs.getString("region"))
            .projectName(rs.getString("project_name"))
            .productLine(rs.getString("product_line"))
            .receiveMon(rs.getString("receive_mon"))
            .receiveWeek(rs.getString("receive_week"))
            .receiveDate(rs.getString("receive_date"))
            .status(rs.getString("status"))
            .phenomenonMain(rs.getString("phenomenon_main"))
            .phenomenonSub(rs.getString("phenomenon_sub"))
            .phenomenonFields(rs.getString("phenomenon_fields"))
            .phenomenonCompleteness(rs.getInt("phenomenon_completeness"))
            .rootCauseMain(rs.getString("root_cause_main"))
            .rootCauseSub(rs.getString("root_cause_sub"))
            .rootCauseFields(rs.getString("root_cause_fields"))
            .rootCauseCompleteness(rs.getInt("root_cause_completeness"))
            .rootCausePending(rs.getInt("root_cause_pending") == 1)
            .method(rs.getString("method"))
            .createdAt(rs.getString("created_at"))
            .build();
    }

    public List<String> getVocNosWithoutReceiveDate() {
        return jdbc.queryForList(
            "SELECT no FROM voc_classifications WHERE receive_date IS NULL", String.class);
    }

    public void backfillVocReceiveDates(java.util.Map<String, String> noToDate) {
        if (noToDate.isEmpty()) return;
        noToDate.forEach((no, date) ->
            jdbc.update("UPDATE voc_classifications SET receive_date=? WHERE no=?", date, no));
    }

    // ── Auto Update Log ───────────────────────────────────────────────────

    public void insertAutoUpdateLog(String status, String message, int newCount, int reanalyzedCount, String type) {
        jdbc.update(
            "INSERT INTO auto_update_log (status, message, new_count, reanalyzed_count, type) VALUES (?,?,?,?,?)",
            status, message, newCount, reanalyzedCount, type);
    }

    public Optional<Map<String, Object>> getLatestUnreadAutoUpdateLog(String type) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT id, status, message, new_count, reanalyzed_count, created_at FROM auto_update_log WHERE is_read=0 AND type=? ORDER BY id DESC LIMIT 1",
            type);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public void markAutoUpdateLogRead(long id) {
        jdbc.update("UPDATE auto_update_log SET is_read=1 WHERE id=?", id);
    }

    public List<Map<String, Object>> getAutoUpdateHistory(String type, int limit) {
        return jdbc.queryForList(
            "SELECT id, status, message, new_count, reanalyzed_count, created_at, is_read FROM auto_update_log WHERE type=? ORDER BY id DESC LIMIT ?",
            type, limit);
    }

    // ── Voc Trees ─────────────────────────────────────────────────────────

    public void saveVocTree(String phenomenonMain, String phenomenonSub, String content, int recordCount) {
        String now = java.time.LocalDateTime.now().toString();
        jdbc.update("""
            INSERT INTO voc_trees (phenomenon_main, phenomenon_sub, content, record_count, generated_at)
            VALUES (?,?,?,?,?)
            ON CONFLICT(phenomenon_main, phenomenon_sub) DO UPDATE SET
              content=excluded.content, record_count=excluded.record_count, generated_at=excluded.generated_at
            """, phenomenonMain, phenomenonSub, content, recordCount, now);
    }

    public void updateVocTreeContent(String phenomenonMain, String phenomenonSub, String content) {
        String now = java.time.LocalDateTime.now().toString().substring(0, 10);
        jdbc.update("""
            INSERT INTO voc_trees (phenomenon_main, phenomenon_sub, content, record_count, generated_at)
            VALUES (?,?,?,0,?)
            ON CONFLICT(phenomenon_main, phenomenon_sub) DO UPDATE SET
              content=excluded.content, generated_at=excluded.generated_at
            """, phenomenonMain, phenomenonSub, content, now);
    }

    public void deleteVocTree(String phenomenonMain, String phenomenonSub) {
        jdbc.update("DELETE FROM voc_trees WHERE phenomenon_main=? AND phenomenon_sub=?",
                phenomenonMain, phenomenonSub);
    }

    public Optional<Map<String, Object>> getVocTree(String phenomenonMain, String phenomenonSub) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT * FROM voc_trees WHERE phenomenon_main=? AND phenomenon_sub=?",
            phenomenonMain, phenomenonSub);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public List<Map<String, Object>> getAllVocTreesMeta() {
        return jdbc.queryForList(
            "SELECT phenomenon_main, phenomenon_sub, record_count, generated_at FROM voc_trees ORDER BY phenomenon_main, phenomenon_sub");
    }

    /** 返回该现象子类下所有已分类 VOC 的编号 */
    public List<String> getVocNosByPhenomenon(String phenomenonMain, String phenomenonSub) {
        return jdbc.queryForList(
            "SELECT no FROM voc_classifications WHERE phenomenon_main=? AND phenomenon_sub=? ORDER BY no",
            String.class, phenomenonMain, phenomenonSub);
    }

    /** 查询单条 VOC 的现象分类（用于单条排查时查对应的排查树） */
    public Map<String, String> getVocPhenomenon(String no) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT phenomenon_main, phenomenon_sub FROM voc_classifications WHERE no=?", no);
        if (rows.isEmpty()) return Map.of();
        Map<String, Object> row = rows.get(0);
        return Map.of(
            "main", row.getOrDefault("phenomenon_main", "").toString(),
            "sub",  row.getOrDefault("phenomenon_sub",  "").toString()
        );
    }

    // ── Troubleshoot Cache ────────────────────────────────────────────────

    /** 上次 VOC 全量分类的完成时间（取 voc_classifications.created_at 最大值） */
    public Optional<String> getLastVocClassifyTime() {
        List<String> rows = jdbc.queryForList(
            "SELECT MAX(created_at) FROM voc_classifications", String.class);
        return (rows.isEmpty() || rows.get(0) == null) ? Optional.empty() : Optional.of(rows.get(0));
    }

    public Optional<String> getTroubleshootCache(String no) {
        List<String> rows = jdbc.queryForList(
            "SELECT content FROM voc_troubleshoot_cache WHERE no=?", String.class, no);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public void saveTroubleshootCache(String no, String content) {
        jdbc.update(
            "INSERT INTO voc_troubleshoot_cache(no, content, created_at) VALUES(?,?,?) ON CONFLICT (no) DO UPDATE SET content=EXCLUDED.content, created_at=EXCLUDED.created_at",
            no, content, Instant.now().toString().substring(0, 19));
    }

    // ── Manual Classification Update ──────────────────────────────────────

    public int updateTicketClassification(String no, String main, String sub) {
        int total = 0;
        for (String table : List.of(
                "ticket_classifications", "ticket_classifications_non_sa",
                "ticket_classifications_v2", "ticket_classifications_non_sa_v2")) {
            total += jdbc.update("UPDATE " + table + " SET main=?, sub=? WHERE no=?", main, sub, no);
        }
        return total;
    }

    public int updateVocClassification(String no, String phenomenonMain, String phenomenonSub,
                                        String rootCauseMain, String rootCauseSub) {
        int pending = rootCauseMain == null || rootCauseMain.isBlank() ? 1 : 0;
        return jdbc.update(
            "UPDATE voc_classifications SET phenomenon_main=?, phenomenon_sub=?, " +
            "root_cause_main=?, root_cause_sub=?, root_cause_pending=? WHERE no=?",
            phenomenonMain, phenomenonSub, rootCauseMain, rootCauseSub, pending, no);
    }

    // ── Weekly Report ─────────────────────────────────────────────────────

    public Long upsertWeeklyReport(long userId, String yearWeek, String nextWeekPlan) {
        jdbc.update("""
            INSERT INTO weekly_reports(user_id, year_week, next_week_plan, updated_at)
            VALUES(?,?,?,to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'))
            ON CONFLICT(user_id, year_week) DO UPDATE SET
                next_week_plan=excluded.next_week_plan,
                updated_at=excluded.updated_at
            """, userId, yearWeek, nextWeekPlan);
        List<Long> ids = jdbc.queryForList(
            "SELECT id FROM weekly_reports WHERE user_id=? AND year_week=?", Long.class, userId, yearWeek);
        return ids.isEmpty() ? null : ids.get(0);
    }

    public void deleteWeeklyReportItems(long reportId) {
        jdbc.update("DELETE FROM weekly_report_items WHERE report_id=?", reportId);
    }

    public void insertWeeklyReportItem(long reportId, String category, String keyGoal, String content, String currentProgress, String completionTime, String status, int sortOrder) {
        jdbc.update(
            "INSERT INTO weekly_report_items(report_id, category, key_goal, content, current_progress, completion_time, status, sort_order) VALUES(?,?,?,?,?,?,?,?)",
            reportId, category, keyGoal, content, currentProgress, completionTime, status, sortOrder);
    }

    public Optional<Map<String, Object>> findWeeklyReport(long userId, String yearWeek) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT id, user_id, year_week, next_week_plan, updated_at FROM weekly_reports WHERE user_id=? AND year_week=?",
            userId, yearWeek);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    public List<Map<String, Object>> findWeeklyReportItems(long reportId) {
        return jdbc.queryForList(
            "SELECT id, report_id, category, key_goal, content, current_progress, completion_time, status, sort_order FROM weekly_report_items WHERE report_id=? ORDER BY sort_order",
            reportId);
    }

    public List<Map<String, Object>> findAllWeeklyReports(String yearWeek) {
        return jdbc.queryForList("""
            SELECT r.id, r.user_id, r.year_week, r.next_week_plan, r.updated_at,
                   u.name AS user_name, u.email AS user_email
            FROM weekly_reports r
            JOIN users u ON u.id = r.user_id
            WHERE r.year_week = ?
            ORDER BY u.name
            """, yearWeek);
    }

    public void upsertWeeklyReportSummary(String yearWeek, String summary) {
        jdbc.update("""
            INSERT INTO weekly_report_summaries(year_week, summary, generated_at)
            VALUES(?,?,to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS'))
            ON CONFLICT(year_week) DO UPDATE SET
                summary=excluded.summary,
                generated_at=excluded.generated_at
            """, yearWeek, summary);
    }

    public Optional<Map<String, Object>> findWeeklyReportSummary(String yearWeek) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT year_week, summary, generated_at FROM weekly_report_summaries WHERE year_week=?", yearWeek);
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    // ── Audit Logs ──────────────────────────────────────────────────────────

    public void insertAuditLog(String actor, String method, String path, String params,
                                int status, long durationMs, boolean llmCalled, long llmTokens) {
        try {
            jdbc.update(
                "INSERT INTO audit_logs (ts, actor, method, path, params, status, duration_ms, llm_called, llm_tokens) VALUES (?,?,?,?,?,?,?,?,?)",
                System.currentTimeMillis(), actor, method, path, params, status, durationMs,
                llmCalled ? 1 : 0, llmTokens);
        } catch (Exception e) {
            log.warn("Failed to insert audit log: {}", e.getMessage());
        }
    }

    public Map<String, Object> queryAuditLogs(int page, int pageSize, String actor, String pathFilter, Long from, Long to) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (actor != null && !actor.isBlank()) {
            where.append(" AND actor LIKE ?");
            args.add("%" + actor.trim() + "%");
        }
        if (pathFilter != null && !pathFilter.isBlank()) {
            where.append(" AND path LIKE ?");
            args.add("%" + pathFilter.trim() + "%");
        }
        if (from != null) { where.append(" AND ts >= ?"); args.add(from); }
        if (to   != null) { where.append(" AND ts <= ?"); args.add(to);   }

        long total = Optional.ofNullable(
            jdbc.queryForObject("SELECT COUNT(*) FROM audit_logs" + where, Long.class, args.toArray()))
            .orElse(0L);

        List<Object> dataArgs = new ArrayList<>(args);
        dataArgs.add(pageSize);
        dataArgs.add((page - 1) * pageSize);
        List<Map<String, Object>> items = jdbc.queryForList(
            "SELECT id, ts, actor, method, path, params, status, duration_ms, llm_called, llm_tokens FROM audit_logs"
            + where + " ORDER BY ts DESC LIMIT ? OFFSET ?",
            dataArgs.toArray());

        return Map.of("total", total, "page", page, "pageSize", pageSize, "items", items);
    }

    // ── 版本管理平台 ──────────────────────────────────────────────────────────────

    public void replaceVmProjectVersions(List<Map<String, Object>> rows) {
        jdbc.execute("TRUNCATE TABLE vm_project_versions");
        if (rows.isEmpty()) return;
        String sql = """
            INSERT INTO vm_project_versions
              (project_code,gpm_code,project_name,region,product_line,
               rms,wes,skycube,dmp,ips,iop,gms,ark,gss,ems,last_upgrade_date,synced_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,to_char(NOW() AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS'))
            ON CONFLICT (project_code) DO UPDATE SET
              gpm_code=EXCLUDED.gpm_code, project_name=EXCLUDED.project_name,
              region=EXCLUDED.region, product_line=EXCLUDED.product_line,
              rms=EXCLUDED.rms, wes=EXCLUDED.wes, skycube=EXCLUDED.skycube,
              dmp=EXCLUDED.dmp, ips=EXCLUDED.ips, iop=EXCLUDED.iop,
              gms=EXCLUDED.gms, ark=EXCLUDED.ark, gss=EXCLUDED.gss, ems=EXCLUDED.ems,
              last_upgrade_date=EXCLUDED.last_upgrade_date,
              synced_at=EXCLUDED.synced_at
            """;
        jdbc.batchUpdate(sql, rows, rows.size(), (ps, r) -> {
            ps.setString(1,  s(r, "project_code"));
            ps.setString(2,  s(r, "gpm_code"));
            ps.setString(3,  s(r, "project_name"));
            ps.setString(4,  s(r, "region"));
            ps.setString(5,  s(r, "product_line"));
            ps.setString(6,  s(r, "rms"));
            ps.setString(7,  s(r, "wes"));
            ps.setString(8,  s(r, "skycube"));
            ps.setString(9,  s(r, "dmp"));
            ps.setString(10, s(r, "ips"));
            ps.setString(11, s(r, "iop"));
            ps.setString(12, s(r, "gms"));
            ps.setString(13, s(r, "ark"));
            ps.setString(14, s(r, "gss"));
            ps.setString(15, s(r, "ems"));
            ps.setString(16, s(r, "last_upgrade_date"));
        });
    }

    public void replaceVmRobotVersions(List<Map<String, Object>> rows) {
        jdbc.execute("TRUNCATE TABLE vm_robot_versions");
        if (rows.isEmpty()) return;
        String sql = """
            INSERT INTO vm_robot_versions (project_code,product_series,ver_robot,ver_upper,robot_count)
            VALUES (?,?,?,?,?)
            ON CONFLICT (project_code,product_series,ver_robot,ver_upper) DO UPDATE SET
              robot_count=EXCLUDED.robot_count
            """;
        jdbc.batchUpdate(sql, rows, rows.size(), (ps, r) -> {
            ps.setString(1, s(r, "project_code"));
            ps.setString(2, s(r, "product_series"));
            ps.setString(3, s(r, "ver_robot"));
            ps.setString(4, s(r, "ver_upper"));
            Object cnt = r.get("robot_count");
            if (cnt != null) ps.setInt(5, ((Number) cnt).intValue());
            else ps.setNull(5, java.sql.Types.INTEGER);
        });
    }

    public void replaceVmUpgradeHistory(List<Map<String, Object>> rows) {
        jdbc.execute("TRUNCATE TABLE vm_upgrade_history");
        if (rows.isEmpty()) return;
        String sql = """
            INSERT INTO vm_upgrade_history
              (project_code,project_name,app_code,from_ver,to_ver,compatible_apps,upgrade_reason,upgraded_at)
            VALUES (?,?,?,?,?,?,?,?)
            """;
        jdbc.batchUpdate(sql, rows, rows.size(), (ps, r) -> {
            ps.setString(1, s(r, "project_code"));
            ps.setString(2, s(r, "project_name"));
            ps.setString(3, s(r, "app_code"));
            ps.setString(4, s(r, "from_ver"));
            ps.setString(5, s(r, "to_ver"));
            ps.setString(6, s(r, "compatible_apps"));
            ps.setString(7, s(r, "upgrade_reason"));
            ps.setString(8, s(r, "upgraded_at"));
        });
    }

    public void replaceVmVersionNotes(List<Map<String, Object>> rows) {
        jdbc.execute("TRUNCATE TABLE vm_version_notes");
        if (rows.isEmpty()) return;
        String sql = """
            INSERT INTO vm_version_notes (app_code,version,type,content,update_desc)
            VALUES (?,?,?,?,?)
            """;
        jdbc.batchUpdate(sql, rows, rows.size(), (ps, r) -> {
            ps.setString(1, s(r, "app_code"));
            ps.setString(2, s(r, "version"));
            ps.setString(3, s(r, "type"));
            ps.setString(4, s(r, "content"));
            ps.setString(5, s(r, "update_desc"));
        });
    }

    public List<Map<String, Object>> queryVmProjects(
            String projectName, String productLine, String region, String appCode, String version, String robotModel, String robotVersion) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (projectName != null && !projectName.isBlank()) {
            where.append(" AND (project_name ILIKE ? OR project_code ILIKE ?)");
            String kw = "%" + projectName + "%";
            args.add(kw); args.add(kw);
        }
        if (productLine != null && !productLine.isBlank()) {
            where.append(" AND product_line = ?"); args.add(productLine);
        }
        if (region != null && !region.isBlank()) {
            where.append(" AND region = ?"); args.add(region);
        }
        if (version != null && !version.isBlank()) {
            String pattern = version.replace("x", "%").replace("X", "%");
            if (!pattern.contains("%")) pattern = pattern + "%";
            if (appCode != null && !appCode.isBlank()) {
                String col = appCode.toLowerCase();
                where.append(" AND \"").append(col).append("\" LIKE ?");
                args.add(pattern);
            } else {
                // 未指定系统时，任意系统版本列前缀匹配即可
                String[] cols = {"rms","wes","skycube","dmp","ips","iop","gms","ark","gss","ems"};
                where.append(" AND (");
                for (int i = 0; i < cols.length; i++) {
                    if (i > 0) where.append(" OR ");
                    where.append("\"").append(cols[i]).append("\" LIKE ?");
                    args.add(pattern);
                }
                where.append(")");
            }
        }
        if (robotModel != null && !robotModel.isBlank()) {
            if ("__UNKNOWN__".equals(robotModel)) {
                where.append(" AND project_code IN (SELECT project_code FROM vm_robot_versions" +
                    " WHERE product_series IS NULL OR product_series = '')");
            } else {
                where.append(" AND project_code IN (SELECT project_code FROM vm_robot_versions WHERE product_series = ?)");
                args.add(robotModel);
            }
        }
        if (robotVersion != null && !robotVersion.isBlank()) {
            where.append(" AND project_code IN (SELECT project_code FROM vm_robot_versions WHERE ver_robot ILIKE ?)");
            args.add(robotVersion + "%");
        }
        return jdbc.queryForList(
            "SELECT p.*," +
            " (SELECT string_agg(s, ',' ORDER BY s) FROM (SELECT DISTINCT COALESCE(NULLIF(r.product_series,''), '?') AS s" +
            "  FROM vm_robot_versions r WHERE r.project_code = p.project_code) t) AS robot_series_list," +
            " (SELECT string_agg(v, ',' ORDER BY v) FROM (SELECT DISTINCT r.ver_robot AS v" +
            "  FROM vm_robot_versions r WHERE r.project_code = p.project_code AND r.ver_robot IS NOT NULL AND r.ver_robot != '') t) AS robot_ver_list" +
            " FROM vm_project_versions p" + where + " ORDER BY p.last_upgrade_date DESC NULLS LAST",
            args.toArray());
    }

    public Map<String, Object> getVmDashboard() {
        Map<String, Object> result = new java.util.LinkedHashMap<>();

        result.put("totalProjects",
            Optional.ofNullable(jdbc.queryForObject(
                "SELECT COUNT(*) FROM vm_project_versions", Long.class)).orElse(0L));

        String[] systems = {"rms","wes","skycube","dmp","ips","iop","gms","ark","gss","ems"};
        Map<String, List<Map<String, Object>>> versionDist = new java.util.LinkedHashMap<>();
        for (String sys : systems) {
            versionDist.put(sys, jdbc.queryForList(
                "SELECT \"" + sys + "\" as version, COUNT(*) as cnt FROM vm_project_versions" +
                " WHERE \"" + sys + "\" IS NOT NULL AND \"" + sys + "\" != ''" +
                " GROUP BY \"" + sys + "\" ORDER BY cnt DESC"));
        }
        result.put("versionDist", versionDist);

        result.put("productLineDist", jdbc.queryForList(
            "SELECT product_line, COUNT(*) as cnt FROM vm_project_versions" +
            " WHERE product_line IS NOT NULL GROUP BY product_line ORDER BY cnt DESC"));

        result.put("robotDist", jdbc.queryForList(
            "SELECT r.product_series, COUNT(DISTINCT r.project_code) as cnt" +
            " FROM vm_robot_versions r" +
            " JOIN vm_project_versions p ON r.project_code = p.project_code" +
            " GROUP BY r.product_series ORDER BY cnt DESC"));

        result.put("syncedAt", jdbc.queryForList(
            "SELECT synced_at FROM vm_project_versions ORDER BY synced_at DESC LIMIT 1"));

        return result;
    }

    public Map<String, Object> getVmFilterOptions() {
        Map<String, Object> result = new java.util.LinkedHashMap<>();

        result.put("productLines", jdbc.queryForList(
            "SELECT DISTINCT product_line FROM vm_project_versions" +
            " WHERE product_line IS NOT NULL AND product_line != '' ORDER BY product_line")
            .stream().map(r -> r.get("product_line")).toList());

        result.put("regions", jdbc.queryForList(
            "SELECT DISTINCT region FROM vm_project_versions" +
            " WHERE region IS NOT NULL AND region != '' ORDER BY region")
            .stream().map(r -> r.get("region")).toList());

        List<Map<String, Object>> robotRows = jdbc.queryForList(
            "SELECT DISTINCT COALESCE(NULLIF(r.product_series, ''), '__UNKNOWN__') AS series" +
            " FROM vm_robot_versions r" +
            " JOIN vm_project_versions p ON r.project_code = p.project_code" +
            " ORDER BY series");
        result.put("robotSeries", robotRows.stream().map(r -> r.get("series")).toList());

        result.put("upgradeAppCodes", jdbc.queryForList(
            "SELECT DISTINCT app_code FROM vm_upgrade_history" +
            " WHERE app_code IS NOT NULL ORDER BY app_code")
            .stream().map(r -> r.get("app_code")).toList());

        result.put("notesAppCodes", jdbc.queryForList(
            "SELECT DISTINCT app_code FROM vm_version_notes" +
            " WHERE app_code IS NOT NULL ORDER BY app_code")
            .stream().map(r -> r.get("app_code")).toList());

        return result;
    }

    public List<Map<String, Object>> getVmMatrix(String xAxis, String yAxis) {
        String xCol = sanitizeVmCol(xAxis);
        String yCol = sanitizeVmCol(yAxis);
        if (xCol == null || yCol == null || xCol.equals(yCol)) return List.of();
        String normX = "regexp_replace(\"" + xCol + "\", '^(\\d+\\.\\d+\\.\\d+)\\..*$', '\\1')";
        String normY = "regexp_replace(\"" + yCol + "\", '^(\\d+\\.\\d+\\.\\d+)\\..*$', '\\1')";
        return jdbc.queryForList(
            "SELECT " + normX + " as x_val, " + normY + " as y_val, COUNT(*) as cnt," +
            " string_agg(project_name, ', ' ORDER BY project_name) as projects" +
            " FROM vm_project_versions" +
            " WHERE \"" + xCol + "\" IS NOT NULL AND \"" + xCol + "\" != ''" +
            " AND \"" + yCol + "\" IS NOT NULL AND \"" + yCol + "\" != ''" +
            " GROUP BY x_val, y_val ORDER BY cnt DESC");
    }

    public List<Map<String, Object>> getVmVersionTree(String appCode) {
        String col = sanitizeVmCol(appCode.toLowerCase());
        if (col == null) return List.of();
        String normVer = "regexp_replace(\"" + col + "\", '^(\\d+\\.\\d+\\.\\d+)\\..*$', '\\1')";
        return jdbc.queryForList(
            "SELECT " + normVer + " as version, COUNT(*) as cnt," +
            " string_agg(project_name, '||' ORDER BY project_name) as project_names" +
            " FROM vm_project_versions WHERE \"" + col + "\" IS NOT NULL AND \"" + col + "\" != ''" +
            " GROUP BY 1 ORDER BY 1");
    }

    public List<Map<String, Object>> getVmUpgradeHistory(
            String projectCode, String appCode, int limit) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (projectCode != null && !projectCode.isBlank()) {
            where.append(" AND project_code = ?"); args.add(projectCode);
        }
        if (appCode != null && !appCode.isBlank()) {
            where.append(" AND app_code = ?"); args.add(appCode.toUpperCase());
        }
        args.add(Math.min(limit, 500));
        return jdbc.queryForList(
            "SELECT * FROM vm_upgrade_history" + where + " ORDER BY upgraded_at DESC LIMIT ?",
            args.toArray());
    }

    public List<Map<String, Object>> getVmVersionNotes(String appCode, String version) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (appCode != null && !appCode.isBlank()) {
            where.append(" AND app_code = ?"); args.add(appCode.toUpperCase());
        }
        if (version != null && !version.isBlank()) {
            String pattern = version.replace("x", "%").replace("X", "%");
            if (!pattern.contains("%")) pattern = pattern + "%";
            where.append(" AND version LIKE ?"); args.add(pattern);
        }
        return jdbc.queryForList(
            "SELECT * FROM vm_version_notes" + where + " ORDER BY app_code, version, type",
            args.toArray());
    }

    public List<Map<String, Object>> getVmMatrixWithRobot(String xAxis) {
        String xCol = sanitizeVmCol(xAxis);
        if (xCol == null) return List.of();
        String normX = "regexp_replace(p.\"" + xCol + "\", '^(\\d+\\.\\d+\\.\\d+)\\..*$', '\\1')";
        return jdbc.queryForList(
            "SELECT x_val, y_val, COUNT(*) as cnt," +
            " string_agg(project_name, ', ' ORDER BY project_name) as projects" +
            " FROM (" +
            "   SELECT DISTINCT " + normX + " as x_val, r.product_series as y_val, p.project_name" +
            "   FROM vm_project_versions p" +
            "   JOIN vm_robot_versions r ON r.project_code = p.project_code" +
            "   WHERE p.\"" + xCol + "\" IS NOT NULL AND p.\"" + xCol + "\" != ''" +
            "   AND r.product_series IS NOT NULL" +
            " ) _dedup" +
            " GROUP BY x_val, y_val ORDER BY cnt DESC");
    }

    private static String sanitizeVmCol(String col) {
        return switch (col == null ? "" : col.toLowerCase()) {
            case "rms", "wes", "skycube", "dmp", "ips", "iop", "gms", "ark", "gss", "ems" -> col == null ? null : col.toLowerCase();
            default -> null;
        };
    }

    // ── VM Chat Sessions (AI 问答多会话持久化) ───────────────────────────────

    public List<Map<String, Object>> listVmChatSessions(long userId) {
        // 列表只返回元数据(不含 messages),减小传输
        return jdbc.queryForList(
            "SELECT id, title, created_at, updated_at, " +
            "  COALESCE(jsonb_array_length(messages::jsonb), 0) AS message_count " +
            "FROM vm_chat_sessions WHERE user_id = ? " +
            "ORDER BY updated_at DESC",
            userId
        );
    }

    public Map<String, Object> getVmChatSession(long id, long userId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT id, title, messages, created_at, updated_at " +
            "FROM vm_chat_sessions WHERE id = ? AND user_id = ?",
            id, userId
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public long createVmChatSession(long userId, String title) {
        String safeTitle = (title == null || title.isBlank()) ? "新会话" : title.trim();
        return jdbc.queryForObject(
            "INSERT INTO vm_chat_sessions (user_id, title, messages) VALUES (?, ?, '[]') RETURNING id",
            Long.class, userId, safeTitle
        );
    }

    public boolean updateVmChatSession(long id, long userId, String title, String messagesJson) {
        StringBuilder sql = new StringBuilder("UPDATE vm_chat_sessions SET updated_at = to_char(NOW() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')");
        List<Object> args = new ArrayList<>();
        if (title != null) {
            sql.append(", title = ?");
            args.add(title);
        }
        if (messagesJson != null) {
            sql.append(", messages = ?");
            args.add(messagesJson);
        }
        sql.append(" WHERE id = ? AND user_id = ?");
        args.add(id);
        args.add(userId);
        String finalSql = java.util.Objects.requireNonNull(sql.toString());
        return jdbc.update(finalSql, args.toArray()) > 0;
    }

    public boolean deleteVmChatSession(long id, long userId) {
        return jdbc.update("DELETE FROM vm_chat_sessions WHERE id = ? AND user_id = ?", id, userId) > 0;
    }

    private static final java.util.regex.Pattern VM_FORBIDDEN_KW = java.util.regex.Pattern.compile(
        "(?i)\\b(insert|update|delete|drop|create|alter|truncate|exec|execute|copy|grant|revoke|merge|call|set|attach|vacuum|reindex)\\b"
    );
    private static final java.util.regex.Pattern VM_TABLE_REF = java.util.regex.Pattern.compile(
        "(?i)\\bvm_(project_versions|robot_versions|upgrade_history|version_notes)\\b"
    );

    /**
     * 受限只读查询：仅允许 SELECT 语句引用 vm_* 表，用于版本管理 AI 问答。
     * 校验失败抛 IllegalArgumentException；执行失败抛运行时异常。
     */
    public List<Map<String, Object>> executeVmReadOnlyQuery(String sql, int rowLimit) {
        if (sql == null) throw new IllegalArgumentException("SQL is empty");
        String trimmed = sql.trim();
        // 去掉末尾分号
        while (trimmed.endsWith(";")) trimmed = trimmed.substring(0, trimmed.length() - 1).trim();
        if (trimmed.isEmpty()) throw new IllegalArgumentException("SQL is empty");

        if (!trimmed.toUpperCase().startsWith("SELECT") && !trimmed.toUpperCase().startsWith("WITH")) {
            throw new IllegalArgumentException("Only SELECT queries are allowed");
        }
        if (trimmed.contains(";")) {
            throw new IllegalArgumentException("SQL must not contain semicolons");
        }
        if (trimmed.contains("--") || trimmed.contains("/*")) {
            throw new IllegalArgumentException("SQL comments are not allowed");
        }
        if (VM_FORBIDDEN_KW.matcher(trimmed).find()) {
            throw new IllegalArgumentException("SQL contains disallowed keyword");
        }
        if (!VM_TABLE_REF.matcher(trimmed).find()) {
            throw new IllegalArgumentException("SQL must reference vm_project_versions / vm_robot_versions / vm_upgrade_history / vm_version_notes");
        }

        String finalSql = trimmed;
        if (!finalSql.toUpperCase().matches("(?s).*\\bLIMIT\\b\\s+\\d+\\s*")) {
            finalSql = finalSql + " LIMIT " + Math.max(1, rowLimit);
        }

        // 用 setQueryTimeout 强制 10s 上限
        javax.sql.DataSource ds = java.util.Objects.requireNonNull(jdbc.getDataSource(), "JdbcTemplate has no DataSource");
        JdbcTemplate readOnly = new JdbcTemplate(ds);
        readOnly.setQueryTimeout(10);
        List<Map<String, Object>> rows = readOnly.queryForList(finalSql);
        if (rows.size() > rowLimit) rows = new ArrayList<>(rows.subList(0, rowLimit));
        return rows;
    }

    private static String s(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v == null ? null : v.toString();
    }
}
