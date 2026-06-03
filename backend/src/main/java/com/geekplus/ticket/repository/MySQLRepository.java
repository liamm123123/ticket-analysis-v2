package com.geekplus.ticket.repository;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Repository
public class MySQLRepository {

    private final JdbcTemplate jdbc;

    public MySQLRepository(@Qualifier("mysqlJdbcTemplate") JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 拉取SA客户工单（只读），start/end 格式 yyyy-MM-dd
     */
    public List<Map<String, Object>> fetchSaTickets(long startMs, long endMs, long createdAfterMs) {
        String sql = """
            SELECT * FROM (
              SELECT b.product_line, b.region, b.project_code, b.project_name,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m') mon,
                a.id as ticket_id, a.NO, a.title, a.description,
                (SELECT user_name FROM t_user WHERE id=a.created_by) AS created_by,
                c.user_name AS pic_name, e.problem_no,
                e.case_analysis, e.resolve_method, a.`status`,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m-%d %T') created_date
              FROM t_ticket a
              LEFT JOIN t_project_base b ON a.project_code=b.project_code
              LEFT JOIN t_project_base_ext pbe ON b.id=pbe.project_id
              LEFT JOIN t_user c ON a.pic=c.id
              LEFT JOIN t_ticket_ext e ON a.id=e.ticket_id
              WHERE a.type IN ('system-f')
                AND c.job_title LIKE '%系统技术支持%'
                AND a.`status` IN ('wip','completed','closed')
                AND a.created_date >= ?
                AND a.last_modified_date BETWEEN ? AND ?
                AND b.project_code IN (
                  SELECT a.project_code FROM t_project_base a
                  LEFT JOIN v_project_customer_info c ON a.id=c.project_id
                  WHERE c.customer_classification='SA')
              GROUP BY a.NO ORDER BY a.last_modified_date
            ) t WHERE created_by <> 'IOP报警'
            """;
        return jdbc.queryForList(sql, createdAfterMs, startMs, endMs);
    }

    /**
     * 拉取非SA客户工单
     */
    public List<Map<String, Object>> fetchNonSaTickets(long startMs, long endMs, long createdAfterMs) {
        String sql = """
            SELECT * FROM (
              SELECT b.product_line, b.region, b.project_code, b.project_name,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m') mon,
                a.id as ticket_id, a.NO, a.title, a.description,
                (SELECT user_name FROM t_user WHERE id=a.created_by) AS created_by,
                c.user_name AS pic_name, e.problem_no,
                e.case_analysis, e.resolve_method, a.`status`,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m-%d %T') created_date
              FROM t_ticket a
              LEFT JOIN t_project_base b ON a.project_code=b.project_code
              LEFT JOIN t_project_base_ext pbe ON b.id=pbe.project_id
              LEFT JOIN t_user c ON a.pic=c.id
              LEFT JOIN t_ticket_ext e ON a.id=e.ticket_id
              WHERE a.type IN ('system-f')
                AND c.job_title LIKE '%系统技术支持%'
                AND a.`status` IN ('wip','completed','closed')
                AND a.created_date >= ?
                AND a.last_modified_date BETWEEN ? AND ?
                AND b.project_code NOT IN (
                  SELECT a.project_code FROM t_project_base a
                  LEFT JOIN v_project_customer_info c ON a.id=c.project_id
                  WHERE c.customer_classification='SA'
                  AND a.project_code IS NOT NULL)
              GROUP BY a.NO ORDER BY a.last_modified_date
            ) t WHERE created_by <> 'IOP报警'
            """;
        return jdbc.queryForList(sql, createdAfterMs, startMs, endMs);
    }

    public List<Map<String, Object>> fetchNonSaTicketsByCreatedMonth(String month) {
        String sql = """
            SELECT * FROM (
              SELECT b.product_line, b.region, b.project_code, b.project_name,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m') mon,
                a.id as ticket_id, a.NO, a.title, a.description,
                (SELECT user_name FROM t_user WHERE id=a.created_by) AS created_by,
                c.user_name AS pic_name, e.problem_no,
                e.case_analysis, e.resolve_method, a.`status`,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m-%d %T') created_date
              FROM t_ticket a
              LEFT JOIN t_project_base b ON a.project_code=b.project_code
              LEFT JOIN t_project_base_ext pbe ON b.id=pbe.project_id
              LEFT JOIN t_user c ON a.pic=c.id
              LEFT JOIN t_ticket_ext e ON a.id=e.ticket_id
              WHERE a.type IN ('system-f')
                AND c.job_title LIKE '%系统技术支持%'
                AND a.`status` IN ('wip','completed','closed')
                AND FROM_UNIXTIME(a.created_date/1000,'%Y-%m') = ?
                AND b.project_code NOT IN (
                  SELECT a.project_code FROM t_project_base a
                  LEFT JOIN v_project_customer_info c ON a.id=c.project_id
                  WHERE c.customer_classification='SA'
                  AND a.project_code IS NOT NULL)
              GROUP BY a.NO ORDER BY a.created_date
            ) t WHERE created_by <> 'IOP报警'
            """;
        return jdbc.queryForList(sql, month);
    }

    public List<Map<String, Object>> fetchSaTicketsByCreatedMonth(String month) {
        String sql = """
            SELECT * FROM (
              SELECT b.product_line, b.region, b.project_code, b.project_name,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m') mon,
                a.id as ticket_id, a.NO, a.title, a.description,
                (SELECT user_name FROM t_user WHERE id=a.created_by) AS created_by,
                c.user_name AS pic_name, e.problem_no,
                e.case_analysis, e.resolve_method, a.`status`,
                FROM_UNIXTIME(a.created_date/1000,'%Y-%m-%d %T') created_date
              FROM t_ticket a
              LEFT JOIN t_project_base b ON a.project_code=b.project_code
              LEFT JOIN t_project_base_ext pbe ON b.id=pbe.project_id
              LEFT JOIN t_user c ON a.pic=c.id
              LEFT JOIN t_ticket_ext e ON a.id=e.ticket_id
              WHERE a.type IN ('system-f')
                AND c.job_title LIKE '%系统技术支持%'
                AND a.`status` IN ('wip','completed','closed')
                AND FROM_UNIXTIME(a.created_date/1000,'%Y-%m') = ?
                AND b.project_code IN (
                  SELECT a.project_code FROM t_project_base a
                  LEFT JOIN v_project_customer_info c ON a.id=c.project_id
                  WHERE c.customer_classification='SA'
                  AND a.project_code IS NOT NULL)
              GROUP BY a.NO ORDER BY a.created_date
            ) t WHERE created_by <> 'IOP报警'
            """;
        return jdbc.queryForList(sql, month);
    }

    public List<Map<String, Object>> fetchSaTicketsByNos(List<String> nos) {
        if (nos.isEmpty()) return List.of();
        String placeholders = String.join(",", nos.stream().map(n -> "?").toList());
        String sql = """
            SELECT b.product_line, b.region, b.project_code, b.project_name,
              FROM_UNIXTIME(a.created_date/1000,'%%Y-%%m') mon,
              a.id as ticket_id, a.NO, a.title, a.description,
              (SELECT user_name FROM t_user WHERE id=a.created_by) AS created_by,
              c.user_name AS pic_name, e.problem_no,
              e.case_analysis, e.resolve_method, a.`status`,
              FROM_UNIXTIME(a.created_date/1000,'%%Y-%%m-%%d %%T') created_date
            FROM t_ticket a
            LEFT JOIN t_project_base b ON a.project_code=b.project_code
            LEFT JOIN t_project_base_ext pbe ON b.id=pbe.project_id
            LEFT JOIN t_user c ON a.pic=c.id
            LEFT JOIN t_ticket_ext e ON a.id=e.ticket_id
            WHERE a.NO IN (%s)
            GROUP BY a.NO ORDER BY a.created_date
            """.formatted(placeholders);
        return jdbc.queryForList(sql, nos.toArray());
    }

    public List<Map<String, Object>> fetchNonSaTicketsByNos(List<String> nos) {
        if (nos.isEmpty()) return List.of();
        String placeholders = String.join(",", nos.stream().map(n -> "?").toList());
        String sql = """
            SELECT b.product_line, b.region, b.project_code, b.project_name,
              FROM_UNIXTIME(a.created_date/1000,'%%Y-%%m') mon,
              a.id as ticket_id, a.NO, a.title, a.description,
              (SELECT user_name FROM t_user WHERE id=a.created_by) AS created_by,
              c.user_name AS pic_name, e.problem_no,
              e.case_analysis, e.resolve_method, a.`status`,
              FROM_UNIXTIME(a.created_date/1000,'%%Y-%%m-%%d %%T') created_date
            FROM t_ticket a
            LEFT JOIN t_project_base b ON a.project_code=b.project_code
            LEFT JOIN t_project_base_ext pbe ON b.id=pbe.project_id
            LEFT JOIN t_user c ON a.pic=c.id
            LEFT JOIN t_ticket_ext e ON a.id=e.ticket_id
            WHERE a.NO IN (%s)
            GROUP BY a.NO ORDER BY a.created_date
            """.formatted(placeholders);
        return jdbc.queryForList(sql, nos.toArray());
    }

    public List<Map<String, Object>> fetchKnowledgeStatusDist(long startMs, long endMs) {
        String sql = """
            SELECT k.state, COUNT(*) AS cnt
            FROM t_knowledge k
            WHERE k.created_date BETWEEN ? AND ?
            GROUP BY k.state
            ORDER BY cnt DESC
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    public List<Map<String, Object>> fetchKnowledgeByCreator(long startMs, long endMs) {
        String sql = """
            SELECT u.user_name AS creator, COUNT(*) AS cnt
            FROM t_knowledge k
            JOIN t_user u ON k.created_by = u.id
            WHERE k.created_date BETWEEN ? AND ?
            GROUP BY u.user_name
            ORDER BY cnt DESC
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    private static final String SA_EXISTS =
        " AND EXISTS (SELECT 1 FROM t_problem_ticket pt2" +
        " JOIN t_project_base pb2 ON pb2.id = pt2.project_id" +
        " JOIN v_project_customer_info vpc2 ON vpc2.project_id = pb2.id" +
        " WHERE pt2.problem_id = p.id AND vpc2.customer_classification = 'SA')";

    public List<Map<String, Object>> fetchProblemStatusDist(long startMs, long endMs, String supportLevel, boolean saOnly) {
        String sql = """
            SELECT p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   COUNT(*) AS cnt
            FROM t_problem p
            JOIN t_user u ON p.pic = u.id
            WHERE p.type = 'sys'
              AND p.status IS NOT NULL AND p.status != ''
              AND u.job_title LIKE ?
              AND p.created_date BETWEEN ? AND ?
            """ + (saOnly ? SA_EXISTS : "") + """
            GROUP BY p.status
            ORDER BY cnt DESC
            """;
        return jdbc.queryForList(sql, supportLevel + "%", startMs, endMs);
    }

    public List<Map<String, Object>> fetchProblemByPicAndStatus(long startMs, long endMs, String supportLevel, boolean saOnly) {
        String sql = """
            SELECT u.user_name AS pic, p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   COUNT(*) AS cnt
            FROM t_problem p
            JOIN t_user u ON p.pic = u.id
            WHERE p.type = 'sys'
              AND p.status IS NOT NULL AND p.status != ''
              AND u.job_title LIKE ?
              AND p.created_date BETWEEN ? AND ?
            """ + (saOnly ? SA_EXISTS : "") + """
            GROUP BY u.user_name, p.status
            ORDER BY u.user_name, p.status
            """;
        return jdbc.queryForList(sql, supportLevel + "%", startMs, endMs);
    }

    public List<Map<String, Object>> fetchActiveProblemStatusDist(String supportLevel, boolean saOnly) {
        String sql = """
            SELECT p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   COUNT(*) AS cnt
            FROM t_problem p
            JOIN t_user u ON p.pic = u.id
            WHERE p.type = 'sys'
              AND u.job_title LIKE ?
              AND p.status IN ('sys_tbp','sys_rdp','sys_sip','sys_tsp','sys_pdp')
            """ + (saOnly ? SA_EXISTS : "") + """
            GROUP BY p.status
            ORDER BY cnt DESC
            """;
        return jdbc.queryForList(sql, supportLevel + "%");
    }

    public List<Map<String, Object>> fetchActiveProblemByPicAndStatus(String supportLevel, boolean saOnly) {
        String sql = """
            SELECT u.user_name AS pic, p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   COUNT(*) AS cnt
            FROM t_problem p
            JOIN t_user u ON p.pic = u.id
            WHERE p.type = 'sys'
              AND u.job_title LIKE ?
              AND p.status IN ('sys_tbp','sys_rdp','sys_sip','sys_tsp','sys_pdp')
            """ + (saOnly ? SA_EXISTS : "") + """
            GROUP BY u.user_name, p.status
            ORDER BY u.user_name, p.status
            """;
        return jdbc.queryForList(sql, supportLevel + "%");
    }

    /** 按时间范围和 SA/NSA 类型统计 sub_type 工单数（sys_fault / sys_req） */
    public Map<String, Object> fetchSubTypeCounts(long startMs, long endMs, String type) {
        boolean isSa  = "sa".equals(type) || "sa_v2".equals(type)  || "sa_deepseek".equals(type);
        boolean isNsa = "nsa".equals(type) || "nsa_v2".equals(type) || "nsa_deepseek".equals(type);
        String saFilter = isSa
            ? " AND a.project_code IN (SELECT pb.project_code FROM t_project_base pb LEFT JOIN v_project_customer_info c ON pb.id=c.project_id WHERE c.customer_classification='SA')"
            : isNsa
            ? " AND a.project_code NOT IN (SELECT pb.project_code FROM t_project_base pb LEFT JOIN v_project_customer_info c ON pb.id=c.project_id WHERE c.customer_classification='SA' AND pb.project_code IS NOT NULL)"
            : "";
        String sql = "SELECT " +
            "COUNT(CASE WHEN te.sub_type = 'sys_fault' THEN 1 END) AS fault_count, " +
            "COUNT(CASE WHEN te.sub_type = 'sys_req'   THEN 1 END) AS req_count " +
            "FROM t_ticket a " +
            "LEFT JOIN t_user u ON a.pic = u.id " +
            "LEFT JOIN t_ticket_ext te ON a.id = te.ticket_id " +
            "WHERE a.type = 'system-f' " +
            "  AND u.job_title LIKE '%系统技术支持%' " +
            "  AND a.status IN ('wip','completed','closed') " +
            "  AND a.created_date BETWEEN ? AND ?" +
            "  AND (SELECT user_name FROM t_user WHERE id=a.created_by) <> 'IOP报警'" +
            saFilter;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, startMs, endMs);
        if (rows.isEmpty()) return Map.of("fault_count", 0L, "req_count", 0L);
        Map<String, Object> row = rows.get(0);
        return Map.of(
            "fault_count", row.getOrDefault("fault_count", 0L),
            "req_count",   row.getOrDefault("req_count", 0L)
        );
    }

    /**
     * 测试 MySQL 连通性
     */
    public boolean testConnection() {
        try {
            jdbc.queryForObject("SELECT 1", Integer.class);
            return true;
        } catch (Exception e) {
            log.warn("MySQL connection test failed: {}", e.getMessage());
            return false;
        }
    }

    /**
     * 拉取 VOC/RCA 事件，startMs/endMs 为毫秒时间戳（receive_time）
     */
    public List<Map<String, Object>> fetchVocRecords(long startMs, long endMs) {
        String sql = """
            SELECT
              v.id as voc_id,
              v.NO as no,
              v.type,
              v.voc_type,
              v.`level`,
              v.`status`,
              v.region,
              p.project_name,
              p.product_line,
              v.receive_time,
              v.title,
              v.phenomenon,
              v.process,
              v.temp_measures,
              e.reason_desc,
              e.cause_analysis,
              e.progress_measures,
              e.horizontal_expansion,
              v.measures_standardization
            FROM t_voc v
            LEFT JOIN t_voc_ext e ON e.voc_id = v.id
            LEFT JOIN t_project_base p ON p.id = v.project_id
            WHERE v.receive_time BETWEEN ? AND ?
              AND v.`status` != 'draft'
            ORDER BY v.receive_time
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    /** 拉取最近修改（last_modified_date >= sinceMs）的 VOC 记录，用于"最近更新"面板 */
    public List<Map<String, Object>> fetchRecentVocRecords(long sinceMs) {
        String sql = """
            SELECT
              v.id as voc_id,
              v.NO as no,
              v.`level`,
              v.`status`,
              v.region,
              p.project_name,
              p.product_line,
              FROM_UNIXTIME(v.receive_time/1000,'%Y-%m') receive_mon,
              FROM_UNIXTIME(v.receive_time/1000,'%Y-%m-%d') receive_date,
              FROM_UNIXTIME(v.last_modified_date/1000,'%Y-%m-%d %T') last_modified,
              v.last_modified_date,
              v.title,
              v.phenomenon
            FROM t_voc v
            LEFT JOIN t_project_base p ON p.id = v.project_id
            WHERE v.last_modified_date >= ?
              AND v.`status` != 'draft'
            ORDER BY v.last_modified_date DESC
            """;
        return jdbc.queryForList(sql, sinceMs);
    }

    public Map<String, Object> fetchVocByNo(String no) {
        String sql = """
            SELECT
              v.id as voc_id, v.NO as no, v.type, v.voc_type, v.`level`, v.`status`,
              v.region, p.project_name, p.product_line, v.receive_time, v.title,
              v.phenomenon, v.process, v.temp_measures, e.reason_desc, e.cause_analysis,
              e.progress_measures, e.horizontal_expansion, v.measures_standardization
            FROM t_voc v
            LEFT JOIN t_voc_ext e ON e.voc_id = v.id
            LEFT JOIN t_project_base p ON p.id = v.project_id
            WHERE v.NO = ? LIMIT 1
            """;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, no);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public List<Map<String, Object>> fetchVocByNos(List<String> nos) {
        if (nos.isEmpty()) return List.of();
        String placeholders = String.join(",", nos.stream().map(n -> "?").toList());
        String sql = """
            SELECT
              v.id as voc_id, v.NO as no, v.type, v.voc_type, v.`level`, v.`status`,
              v.region, p.project_name, p.product_line, v.receive_time, v.title,
              v.phenomenon, v.process, v.temp_measures, e.reason_desc, e.cause_analysis,
              e.progress_measures, e.horizontal_expansion, v.measures_standardization
            FROM t_voc v
            LEFT JOIN t_voc_ext e ON e.voc_id = v.id
            LEFT JOIN t_project_base p ON p.id = v.project_id
            WHERE v.NO IN (%s)
            ORDER BY v.receive_time
            """.formatted(placeholders);
        return jdbc.queryForList(sql, nos.toArray());
    }

    public Map<String, Object> fetchSaSlaStats(String dateFrom, String dateTo) {
        String sql = """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN AcceptTime <= 10  THEN 1 ELSE 0 END) AS accept10,
                SUM(CASE WHEN AcceptTime <= 30  THEN 1 ELSE 0 END) AS accept30,
                SUM(CASE WHEN OperationTime <= 120 THEN 1 ELSE 0 END) AS resolve2h,
                SUM(CASE WHEN OperationTime <= 240 THEN 1 ELSE 0 END) AS resolve4h
            FROM (
                SELECT
                    ROUND((COALESCE(b.accept_time, UNIX_TIMESTAMP(NOW(6))*1000)
                        - COALESCE(b.customer_report_time, b.created_date)) / 60000, 2) AS AcceptTime,
                    ROUND((COALESCE(b.temp_resolved_date, UNIX_TIMESTAMP(NOW(6))*1000)
                        - COALESCE(b.customer_report_time, b.created_date)) / 60000, 2) AS OperationTime
                FROM t_voc a
                LEFT JOIN t_ticket b ON a.ticket_id = b.id
                WHERE a.status <> 'draft'
                  AND FROM_UNIXTIME(b.customer_report_time / 1000, '%Y-%m-%d') >= ?
                  AND FROM_UNIXTIME(b.customer_report_time / 1000, '%Y-%m-%d') <= ?
            ) t
            """;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, dateFrom, dateTo);
        Map<String, Object> result = new HashMap<>();
        if (rows.isEmpty() || rows.get(0).get("total") == null) {
            result.put("total", 0L); result.put("accept10Rate", 0.0);
            result.put("accept30Rate", 0.0); result.put("resolve2hRate", 0.0); result.put("resolve4hRate", 0.0);
            return result;
        }
        Map<String, Object> row = rows.get(0);
        long total = ((Number) row.get("total")).longValue();
        if (total == 0) {
            result.put("total", 0L); result.put("accept10Rate", 0.0);
            result.put("accept30Rate", 0.0); result.put("resolve2hRate", 0.0); result.put("resolve4hRate", 0.0);
            return result;
        }
        result.put("total", total);
        result.put("accept10Rate", row.get("accept10") != null ? ((Number) row.get("accept10")).doubleValue() / total : 0.0);
        result.put("accept30Rate", row.get("accept30") != null ? ((Number) row.get("accept30")).doubleValue() / total : 0.0);
        result.put("resolve2hRate", row.get("resolve2h") != null ? ((Number) row.get("resolve2h")).doubleValue() / total : 0.0);
        result.put("resolve4hRate", row.get("resolve4h") != null ? ((Number) row.get("resolve4h")).doubleValue() / total : 0.0);
        return result;
    }

    /** 拉取所有升级工单，含项目信息和SA分类 */
    public List<Map<String, Object>> fetchUpgradeTickets(int year) {
        String sql = """
            SELECT t.id, t.no, t.title, t.stage, t.level, t.project_code,
              t.site_prod_deploy_result, t.site_prod_business_result,
              t.company_simu_result, t.cancel_remark,
              FROM_UNIXTIME(t.schedule_upgrade_date/1000, '%Y-%m-%d') as schedule_date,
              FROM_UNIXTIME(t.schedule_upgrade_date/1000, '%Y-%m') as schedule_month,
              FROM_UNIXTIME(t.created_date/1000, '%Y-%m-%d %T') as created_at,
              FROM_UNIXTIME(t.close_time/1000, '%Y-%m-%d %T') as closed_at,
              t.schedule_upgrade_date as schedule_ts,
              p.project_name, p.region, p.country_name, p.product_line,
              IFNULL(c.customer_classification, '') as customer_classification
            FROM t_sys_upgrade_ticket t
            LEFT JOIN t_project_base p ON t.project_base_id = p.id
            LEFT JOIN v_project_customer_info c ON p.id = c.project_id
            WHERE YEAR(FROM_UNIXTIME(t.created_date/1000)) = ?
            ORDER BY t.schedule_upgrade_date DESC
            """;
        return jdbc.queryForList(sql, year);
    }

    /** 拉取升级工单对应的软件组件（含 tag_list） */
    public List<Map<String, Object>> fetchUpgradeApplications(int year) {
        String sql = """
            SELECT a.sys_upgrade_ticket_id, a.current_app_code,
              a.current_version_code, a.target_version_code,
              a.current_tag_list, a.target_tag_list
            FROM t_sys_upgrade_ticket_application a
            JOIN t_sys_upgrade_ticket t ON a.sys_upgrade_ticket_id = t.id
            WHERE YEAR(FROM_UNIXTIME(t.created_date/1000)) = ?
            """;
        return jdbc.queryForList(sql, year);
    }

    // ── 问题新维度查询 ──────────────────────────────────────────────────────────

    public List<Map<String, Object>> fetchProblemTrend(long startMs, long endMs, String supportLevel, boolean saOnly) {
        String sql = """
            SELECT DATE(FROM_UNIXTIME(p.created_date/1000)) AS day, COUNT(*) AS cnt
            FROM t_problem p
            JOIN t_user u ON p.pic = u.id
            WHERE p.type = 'sys'
              AND u.job_title LIKE ?
              AND p.created_date BETWEEN ? AND ?
            """ + (saOnly ? SA_EXISTS : "") + """
            GROUP BY day
            ORDER BY day
            """;
        return jdbc.queryForList(sql, supportLevel + "%", startMs, endMs);
    }

    public List<Map<String, Object>> fetchProblemTopProjects(long startMs, long endMs, int topN, boolean saOnly) {
        String sql = saOnly ? """
            SELECT pb.project_name, COUNT(DISTINCT pt.problem_id) AS cnt
            FROM t_problem p
            JOIN t_problem_ticket pt ON pt.problem_id = p.id
            JOIN t_project_base pb ON pb.id = pt.project_id
            JOIN v_project_customer_info vpc ON vpc.project_id = pb.id
            WHERE p.type = 'sys'
              AND p.created_date BETWEEN ? AND ?
              AND vpc.customer_classification = 'SA'
            GROUP BY pb.project_name
            ORDER BY cnt DESC
            LIMIT ?
            """ : """
            SELECT pb.project_name, COUNT(DISTINCT pt.problem_id) AS cnt
            FROM t_problem p
            JOIN t_problem_ticket pt ON pt.problem_id = p.id
            JOIN t_project_base pb ON pb.id = pt.project_id
            WHERE p.type = 'sys'
              AND p.created_date BETWEEN ? AND ?
            GROUP BY pb.project_name
            ORDER BY cnt DESC
            LIMIT ?
            """;
        return jdbc.queryForList(sql, startMs, endMs, topN);
    }

    public List<Map<String, Object>> fetchSaProjectActiveProblems(long startMs, long endMs, boolean saOnly) {
        String saCondition = saOnly ? " AND vpc.customer_classification = 'SA'" : "";
        String sql = """
            SELECT pb.project_name,
                   p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   COUNT(DISTINCT p.id) AS cnt
            FROM t_problem p
            JOIN t_problem_ticket pt ON pt.problem_id = p.id
            JOIN t_project_base pb ON pb.id = pt.project_id
            JOIN v_project_customer_info vpc ON vpc.project_id = pb.id
            WHERE p.type = 'sys'
              AND p.status IN ('sys_tbp','sys_rdp','sys_sip','sys_tsp','sys_pdp')
              AND p.created_date BETWEEN ? AND ?
            """ + saCondition + """
            GROUP BY pb.project_name, p.status
            ORDER BY pb.project_name
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    public List<Map<String, Object>> fetchSaProblemTrend(long startMs, long endMs, boolean saOnly) {
        String saCondition = saOnly ? " AND vpc.customer_classification = 'SA'" : "";
        String sql = """
            SELECT day, SUM(new_cnt) AS new_cnt, SUM(resolved_cnt) AS resolved_cnt
            FROM (
              SELECT DATE(FROM_UNIXTIME(p.created_date/1000)) AS day,
                     COUNT(DISTINCT p.id) AS new_cnt, 0 AS resolved_cnt
              FROM t_problem p
              JOIN t_problem_ticket pt ON pt.problem_id = p.id
              JOIN t_project_base pb ON pb.id = pt.project_id
              JOIN v_project_customer_info vpc ON vpc.project_id = pb.id
              WHERE p.type = 'sys'
                AND p.created_date BETWEEN ? AND ?
            """ + saCondition + """
              GROUP BY day
              UNION ALL
              SELECT DATE(FROM_UNIXTIME(p.completion_time/1000)) AS day,
                     0 AS new_cnt, COUNT(DISTINCT p.id) AS resolved_cnt
              FROM t_problem p
              JOIN t_problem_ticket pt ON pt.problem_id = p.id
              JOIN t_project_base pb ON pb.id = pt.project_id
              JOIN v_project_customer_info vpc ON vpc.project_id = pb.id
              WHERE p.type = 'sys'
                AND p.completion_time BETWEEN ? AND ?
                AND p.status IN ('sys_comp','sys_cls')
            """ + saCondition + """
              GROUP BY day
            ) sub
            GROUP BY day
            ORDER BY day
            """;
        return jdbc.queryForList(sql, startMs, endMs, startMs, endMs);
    }

    // ── 知识库新维度查询 ────────────────────────────────────────────────────────

    public List<Map<String, Object>> fetchKnowledgeTrend(long startMs, long endMs) {
        String sql = """
            SELECT DATE(FROM_UNIXTIME(created_date/1000)) AS day, COUNT(*) AS cnt
            FROM t_knowledge
            WHERE created_date BETWEEN ? AND ?
            GROUP BY day
            ORDER BY day
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    public List<Map<String, Object>> fetchKnowledgeTypeDistribution(long startMs, long endMs) {
        String sql = """
            SELECT type, COUNT(*) AS cnt
            FROM t_knowledge
            WHERE created_date BETWEEN ? AND ?
            GROUP BY type
            ORDER BY cnt DESC
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    public List<Map<String, Object>> fetchKnowledgeTopViewed(int limit) {
        String sql = """
            SELECT id, code, title, type, state, view_count,
                   FROM_UNIXTIME(created_date/1000, '%Y-%m-%d') AS created_day
            FROM t_knowledge
            WHERE view_count > 0
            ORDER BY view_count DESC
            LIMIT ?
            """;
        return jdbc.queryForList(sql, limit);
    }

    public List<Map<String, Object>> fetchKnowledgeList(String keyword, String type, String state, int offset, int size) {
        StringBuilder sql = new StringBuilder("""
            SELECT id, code, title, type, state, source_type, view_count,
                   FROM_UNIXTIME(created_date/1000, '%Y-%m-%d') AS created_day
            FROM t_knowledge
            WHERE 1=1
            """);
        List<Object> params = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            sql.append(" AND (title LIKE ? OR code LIKE ?)");
            params.add("%" + keyword + "%");
            params.add("%" + keyword + "%");
        }
        if (type != null && !type.isBlank()) {
            sql.append(" AND type = ?");
            params.add(type);
        }
        if (state != null && !state.isBlank()) {
            sql.append(" AND state = ?");
            params.add(state);
        }
        sql.append(" ORDER BY created_date DESC LIMIT ? OFFSET ?");
        params.add(size);
        params.add(offset);
        return jdbc.queryForList(sql.toString(), params.toArray());
    }

    public long countKnowledgeList(String keyword, String type, String state) {
        StringBuilder sql = new StringBuilder("SELECT COUNT(*) FROM t_knowledge WHERE 1=1");
        List<Object> params = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            sql.append(" AND (title LIKE ? OR code LIKE ?)");
            params.add("%" + keyword + "%");
            params.add("%" + keyword + "%");
        }
        if (type != null && !type.isBlank()) {
            sql.append(" AND type = ?");
            params.add(type);
        }
        if (state != null && !state.isBlank()) {
            sql.append(" AND state = ?");
            params.add(state);
        }
        return jdbc.queryForObject(sql.toString(), Long.class, params.toArray());
    }

    public Map<String, Object> fetchKnowledgeContent(long id) {
        String sql = "SELECT id, code, title, content FROM t_knowledge WHERE id = ?";
        List<Map<String, Object>> rows = jdbc.queryForList(sql, id);
        return rows.isEmpty() ? null : rows.get(0);
    }

    // ── 知识&问题：三大新维度 ────────────────────────────────────────────────────

    /** 需求一：状态 × 来源 二维分布 */
    public List<Map<String, Object>> fetchKnowledgeStateSourceMatrix(long startMs, long endMs) {
        String sql = """
            SELECT COALESCE(state, '') AS state,
                   COALESCE(source_type, '') AS source_type,
                   COUNT(*) AS cnt
            FROM t_knowledge
            WHERE created_date BETWEEN ? AND ?
            GROUP BY state, source_type
            ORDER BY state, source_type
            """;
        return jdbc.queryForList(sql, startMs, endMs);
    }

    /** 需求二：项目知识覆盖。saOnly=true 时仅统计 SA 客户项目 */
    public List<Map<String, Object>> fetchKnowledgeProjectCoverage(boolean saOnly) {
        String sql = """
            SELECT pb.project_name, pb.project_code,
                   COUNT(DISTINCT k.id) AS knowledge_count
            FROM t_project_base pb
            """ + (saOnly
                ? " JOIN v_project_customer_info vpc ON vpc.project_id = pb.id "
                  + " AND vpc.customer_classification = 'SA' "
                : "") + """
            LEFT JOIN t_knowledge k
                   ON k.title LIKE CONCAT('%', pb.project_name, '%')
                  AND k.state <> 'TRASH'
            WHERE pb.project_name IS NOT NULL
              AND pb.project_name <> ''
              AND UPPER(pb.project_name) <> 'TEST'
            GROUP BY pb.project_name, pb.project_code
            ORDER BY knowledge_count DESC, pb.project_name
            """;
        return jdbc.queryForList(sql);
    }

    /** 需求三：工单 → 知识 转化率。统计区间按 created_date */
    public Map<String, Long> fetchTicketConversionStats(long startMs, long endMs, boolean saOnly) {
        String saFilter = saOnly
            ? " AND a.project_code IN (SELECT pb.project_code FROM t_project_base pb"
              + " LEFT JOIN v_project_customer_info c ON pb.id=c.project_id"
              + " WHERE c.customer_classification='SA')"
            : "";
        String analyzedSql = "SELECT COUNT(DISTINCT a.id) FROM t_ticket a "
            + "WHERE a.type = 'system-f' "
            + "  AND a.status IN ('completed','closed') "
            + "  AND a.created_date BETWEEN ? AND ?"
            + saFilter;
        Long analyzed = jdbc.queryForObject(analyzedSql, Long.class, startMs, endMs);

        String knowledgeSql = "SELECT COUNT(*) FROM t_knowledge "
            + "WHERE source_type = 'TICKET' "
            + "  AND state <> 'TRASH' "
            + "  AND created_date BETWEEN ? AND ?";
        Long knowledge = jdbc.queryForObject(knowledgeSql, Long.class, startMs, endMs);

        Map<String, Long> result = new HashMap<>();
        result.put("analyzedTickets", analyzed != null ? analyzed : 0L);
        result.put("knowledgeFromTicket", knowledge != null ? knowledge : 0L);
        return result;
    }

    /** 需求三：问题 → 知识 转化率。"已分析"= sys_comp/rdp/tbp/sip/pdp */
    public Map<String, Object> fetchProblemConversionStats(long startMs, long endMs, boolean saOnly) {
        String analyzedSql = """
            SELECT p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   COUNT(*) AS cnt
            FROM t_problem p
            WHERE p.type = 'sys'
              AND p.status IN ('sys_comp','sys_rdp','sys_tbp','sys_sip','sys_pdp')
              AND p.created_date BETWEEN ? AND ?
            """ + (saOnly ? SA_EXISTS : "") + """
            GROUP BY p.status
            ORDER BY cnt DESC
            """;
        List<Map<String, Object>> byStatusRaw = jdbc.queryForList(analyzedSql, startMs, endMs);

        long analyzed = byStatusRaw.stream()
            .mapToLong(r -> ((Number) r.get("cnt")).longValue())
            .sum();

        String knowledgeSql = "SELECT COUNT(*) FROM t_knowledge "
            + "WHERE source_type = 'PROBLEM' "
            + "  AND state <> 'TRASH' "
            + "  AND created_date BETWEEN ? AND ?";
        Long knowledge = jdbc.queryForObject(knowledgeSql, Long.class, startMs, endMs);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("analyzedProblems", analyzed);
        result.put("knowledgeFromProblem", knowledge != null ? knowledge : 0L);
        result.put("byStatus", byStatusRaw);
        return result;
    }

    public List<Map<String, Object>> fetchProblemList(
            Long startMs, Long endMs, String supportLevel, boolean saOnly,
            String pic, String status, String projectName, boolean activeOnly) {
        StringBuilder sql = new StringBuilder("""
            SELECT p.id, p.no, p.title, p.status,
                   (SELECT l.zh_cn FROM t_code_table c
                    LEFT JOIN t_language l ON l.langitem_code = c.description
                    WHERE c.code = p.status LIMIT 1) AS statusLabel,
                   u.user_name AS pic,
                   GROUP_CONCAT(DISTINCT pb.project_name ORDER BY pb.project_name SEPARATOR ', ') AS projectNames,
                   FROM_UNIXTIME(p.created_date/1000, '%Y-%m-%d') AS createdDate
            FROM t_problem p
            LEFT JOIN t_user u ON p.pic = u.id
            LEFT JOIN t_problem_ticket pt ON pt.problem_id = p.id
            LEFT JOIN t_project_base pb ON pb.id = pt.project_id
            WHERE p.type = 'sys'
            """);
        List<Object> params = new ArrayList<>();
        if (!"%".equals(supportLevel)) {
            sql.append(" AND u.job_title LIKE ?");
            params.add(supportLevel + "%");
        }
        if (startMs != null && endMs != null) {
            sql.append(" AND p.created_date BETWEEN ? AND ?");
            params.add(startMs);
            params.add(endMs);
        }
        if (activeOnly) {
            sql.append(" AND p.status IN ('sys_tbp','sys_rdp','sys_sip','sys_tsp','sys_pdp')");
        }
        if (pic != null && !pic.isBlank()) {
            sql.append(" AND u.user_name = ?");
            params.add(pic);
        }
        if (status != null && !status.isBlank()) {
            sql.append(" AND p.status = ?");
            params.add(status);
        }
        if (projectName != null && !projectName.isBlank()) {
            sql.append(" AND EXISTS (SELECT 1 FROM t_problem_ticket pt2 JOIN t_project_base pb2 ON pb2.id = pt2.project_id WHERE pt2.problem_id = p.id AND pb2.project_name = ?)");
            params.add(projectName);
        }
        if (saOnly) {
            sql.append(SA_EXISTS);
        }
        sql.append(" GROUP BY p.id ORDER BY p.created_date DESC");
        return jdbc.queryForList(sql.toString(), params.toArray());
    }

    /** 按邮箱和周查询该成员本周自己操作过的问题单（用于周报导入，基于活动记录而非 last_modified_date） */
    public List<Map<String, Object>> fetchProblemsByEmailAndWeek(String email, long startMs, long endMs) {
        String sql = """
            SELECT p.no, p.title, p.status, p.jira_no,
                   GROUP_CONCAT(DISTINCT c.NO ORDER BY c.NO SEPARATOR ', ') AS ticket_nos,
                   GROUP_CONCAT(DISTINCT pb.project_name ORDER BY pb.project_name SEPARATOR ', ') AS projects,
                   (
                     SELECT GROUP_CONCAT(
                       DISTINCT CONCAT(FROM_UNIXTIME(d2.created_date/1000,'%m/%d'), ' ', u2.user_name)
                       SEPARATOR ', '
                     )
                     FROM t_problem_activities d2
                     JOIN t_user u2 ON d2.created_by = u2.id
                     WHERE d2.problem_id = p.id
                       AND d2.created_date >= ?
                       AND d2.created_date < ?
                   ) AS operations
            FROM t_problem p
            JOIN t_problem_activities d ON d.problem_id = p.id
            JOIN t_user u ON d.created_by = u.id
            LEFT JOIN t_problem_ticket pt ON pt.problem_id = p.id
            LEFT JOIN t_ticket c ON c.id = pt.ticket_id
            LEFT JOIN t_project_base pb ON pb.id = pt.project_id
            WHERE p.type = 'sys'
              AND u.user_email = ?
              AND d.created_date >= ?
              AND d.created_date < ?
            GROUP BY p.id
            ORDER BY MAX(d.created_date) DESC
            """;
        return jdbc.queryForList(sql, startMs, endMs, email, startMs, endMs);
    }

    /** 最近活动记录（前40条） */
    public List<Map<String, Object>> fetchRecentUpgradeActivity() {
        String sql = """
            SELECT a.sys_upgrade_ticket_id, a.stage, a.action,
              a.action_date,
              FROM_UNIXTIME(a.action_date/1000, '%Y-%m-%d %T') as action_date_str,
              t.no, t.title,
              p.project_name
            FROM t_sys_upgrade_ticket_activity a
            JOIN t_sys_upgrade_ticket t ON a.sys_upgrade_ticket_id = t.id
            LEFT JOIN t_project_base p ON t.project_base_id = p.id
            WHERE a.action_date IS NOT NULL
            ORDER BY a.action_date DESC
            LIMIT 40
            """;
        return jdbc.queryForList(sql);
    }

    /**
     * 按月统计服务项目数与工单率（按产品线/大区拆解）
     * year: 如 2026，只返回该年12个月数据，按月升序
     */
    public List<Map<String, Object>> fetchTicketRateData(int months, String type) {
        String projectFilter = "sa".equals(type)
            ? "\n                      AND pb.id IN (SELECT project_id FROM v_project_customer_info WHERE customer_classification = 'SA')"
            : "nsa".equals(type)
            ? "\n                      AND pb.id NOT IN (SELECT project_id FROM v_project_customer_info WHERE customer_classification = 'SA' AND project_id IS NOT NULL)"
            : "";
        String ticketFilter = "sa".equals(type)
            ? "\n                  AND pb.id IN (SELECT project_id FROM v_project_customer_info WHERE customer_classification = 'SA')"
            : "nsa".equals(type)
            ? "\n                  AND pb.id NOT IN (SELECT project_id FROM v_project_customer_info WHERE customer_classification = 'SA' AND project_id IS NOT NULL)"
            : "";
        String sql = """
            WITH RECURSIVE date_range AS (
                SELECT '2017-01-01' AS month_start
                UNION ALL
                SELECT DATE_ADD(month_start, INTERVAL 1 MONTH)
                FROM date_range
                WHERE DATE_ADD(month_start, INTERVAL 1 MONTH) <= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01')
            ),
            normal_projects AS (
                SELECT
                    DATE_FORMAT(handover_service_date, '%Y-%m-01') AS month,
                    COUNT(1) AS handover_project_num,
                    COUNT(CASE WHEN product_line = 'P' THEN 1 END) AS p_projects_num,
                    COUNT(CASE WHEN product_line = 'R' THEN 1 END) AS r_projects_num,
                    COUNT(CASE WHEN product_line = 'O' THEN 1 END) AS o_projects_num,
                    COUNT(CASE WHEN product_line = 'X' THEN 1 END) AS x_projects_num,
                    COUNT(CASE WHEN product_line = 'S' THEN 1 END) AS s_projects_num,
                    COUNT(CASE WHEN product_line = 'M' THEN 1 END) AS m_projects_num,
                    COUNT(CASE WHEN region = 'CN' THEN 1 END) AS cn_projects_num,
                    COUNT(CASE WHEN region = 'AP' THEN 1 END) AS ap_projects_num,
                    COUNT(CASE WHEN region = 'EU' THEN 1 END) AS eu_projects_num,
                    COUNT(CASE WHEN region = 'US' THEN 1 END) AS us_projects_num
                FROM (
                    SELECT
                        pb.region, pb.project_code, pb.product_line, pb.isu_status,
                        IFNULL(MIN(FROM_UNIXTIME(pha.complete_date/1000,'%Y-%m-%d')),
                               FROM_UNIXTIME(pb.handover_service_date/1000,'%Y-%m-%d')) AS handover_service_date,
                        DATE_FORMAT(FROM_UNIXTIME(tpbe.withdrawal_time/1000), '%Y-%m-%d') AS withdraw_date,
                        DATE_FORMAT(FROM_UNIXTIME(tpbe.suspend_sys_suport_time/1000), '%Y-%m-%d') AS suspend_date
                    FROM t_project_base pb
                    LEFT JOIN t_project_base_ext tpbe ON pb.id = tpbe.project_id
                    LEFT JOIN t_project_handover_application pha
                        ON pb.project_code = pha.project_code AND pha.application_status = '9'
                    WHERE pb.isu_status in('Normal')
                      AND (pb.handover_service_status = 'Y' OR pha.project_code IS NOT NULL)
                      AND pb.cycle = 1
                    /*PROJECT_FILTER*/
                    GROUP BY pb.project_code
                ) a
                GROUP BY DATE_FORMAT(handover_service_date, '%Y-%m-01')
            ),
            withdraw_projects AS (
                SELECT
                    DATE_FORMAT(FROM_UNIXTIME(tpbe.withdrawal_time/1000), '%Y-%m-01') AS month,
                    COUNT(1) AS withdraw_project_num
                FROM t_project_base pb
                JOIN t_project_base_ext tpbe ON pb.id = tpbe.project_id
                LEFT JOIN t_project_handover_application pha
                    ON pb.project_code = pha.project_code AND pha.application_status = '9'
                WHERE pb.isu_status = 'WITHDRAW'
                  AND (pb.handover_service_status = 'Y' OR pha.project_code IS NOT NULL)
                  AND pb.cycle = 1
                /*PROJECT_FILTER*/
                GROUP BY DATE_FORMAT(FROM_UNIXTIME(tpbe.withdrawal_time/1000), '%Y-%m-01')
            ),
            suspend_suport_projects AS (
                SELECT
                    DATE_FORMAT(FROM_UNIXTIME(tpbe.suspend_sys_suport_time/1000), '%Y-%m-01') AS month,
                    COUNT(1) AS suspend_suport_project_num
                FROM t_project_base pb
                JOIN t_project_base_ext tpbe ON pb.id = tpbe.project_id
                LEFT JOIN t_project_handover_application pha
                    ON pb.project_code = pha.project_code AND pha.application_status = '9'
                WHERE pb.isu_status = 'SUSPEND_SYS'
                  AND (pb.handover_service_status = 'Y' OR pha.project_code IS NOT NULL)
                  AND pb.cycle = 1
                /*PROJECT_FILTER*/
                GROUP BY DATE_FORMAT(FROM_UNIXTIME(tpbe.suspend_sys_suport_time/1000), '%Y-%m-01')
            ),
            ticket_data AS (
                SELECT
                    DATE_FORMAT(FROM_UNIXTIME(a.created_date/1000), '%Y-%m-01') AS mon,
                    COUNT(*) AS total_tickets,
                    COUNT(CASE WHEN b.sub_type = 'sys_fault' THEN 1 END) AS fault_tickets,
                    COUNT(CASE WHEN b.sub_type = 'sys_req' THEN 1 END) AS req_tickets,
                    COUNT(CASE WHEN pb.product_line = 'P' THEN 1 END) AS p_tickets,
                    COUNT(CASE WHEN pb.product_line = 'R' THEN 1 END) AS r_tickets,
                    COUNT(CASE WHEN pb.product_line = 'O' THEN 1 END) AS o_tickets,
                    COUNT(CASE WHEN pb.product_line = 'X' THEN 1 END) AS x_tickets,
                    COUNT(CASE WHEN pb.product_line = 'S' THEN 1 END) AS s_tickets,
                    COUNT(CASE WHEN pb.product_line = 'M' THEN 1 END) AS m_tickets,
                    COUNT(CASE WHEN pb.product_line = 'P' AND b.sub_type = 'sys_fault' THEN 1 END) AS p_fault_tickets,
                    COUNT(CASE WHEN pb.product_line = 'R' AND b.sub_type = 'sys_fault' THEN 1 END) AS r_fault_tickets,
                    COUNT(CASE WHEN pb.product_line = 'O' AND b.sub_type = 'sys_fault' THEN 1 END) AS o_fault_tickets,
                    COUNT(CASE WHEN pb.product_line = 'X' AND b.sub_type = 'sys_fault' THEN 1 END) AS x_fault_tickets,
                    COUNT(CASE WHEN pb.product_line = 'S' AND b.sub_type = 'sys_fault' THEN 1 END) AS s_fault_tickets,
                    COUNT(CASE WHEN pb.product_line = 'M' AND b.sub_type = 'sys_fault' THEN 1 END) AS m_fault_tickets,
                    COUNT(CASE WHEN pb.product_line = 'P' AND b.sub_type = 'sys_req' THEN 1 END) AS p_req_tickets,
                    COUNT(CASE WHEN pb.product_line = 'R' AND b.sub_type = 'sys_req' THEN 1 END) AS r_req_tickets,
                    COUNT(CASE WHEN pb.product_line = 'O' AND b.sub_type = 'sys_req' THEN 1 END) AS o_req_tickets,
                    COUNT(CASE WHEN pb.product_line = 'X' AND b.sub_type = 'sys_req' THEN 1 END) AS x_req_tickets,
                    COUNT(CASE WHEN pb.product_line = 'S' AND b.sub_type = 'sys_req' THEN 1 END) AS s_req_tickets,
                    COUNT(CASE WHEN pb.product_line = 'M' AND b.sub_type = 'sys_req' THEN 1 END) AS m_req_tickets,
                    COUNT(CASE WHEN pb.region = 'CN' THEN 1 END) AS cn_tickets,
                    COUNT(CASE WHEN pb.region = 'AP' THEN 1 END) AS ap_tickets,
                    COUNT(CASE WHEN pb.region = 'EU' THEN 1 END) AS eu_tickets,
                    COUNT(CASE WHEN pb.region = 'US' THEN 1 END) AS us_tickets,
                    COUNT(CASE WHEN pb.region = 'CN' AND b.sub_type = 'sys_fault' THEN 1 END) AS cn_fault_tickets,
                    COUNT(CASE WHEN pb.region = 'AP' AND b.sub_type = 'sys_fault' THEN 1 END) AS ap_fault_tickets,
                    COUNT(CASE WHEN pb.region = 'EU' AND b.sub_type = 'sys_fault' THEN 1 END) AS eu_fault_tickets,
                    COUNT(CASE WHEN pb.region = 'US' AND b.sub_type = 'sys_fault' THEN 1 END) AS us_fault_tickets,
                    COUNT(CASE WHEN pb.region = 'CN' AND b.sub_type = 'sys_req' THEN 1 END) AS cn_req_tickets,
                    COUNT(CASE WHEN pb.region = 'AP' AND b.sub_type = 'sys_req' THEN 1 END) AS ap_req_tickets,
                    COUNT(CASE WHEN pb.region = 'EU' AND b.sub_type = 'sys_req' THEN 1 END) AS eu_req_tickets,
                    COUNT(CASE WHEN pb.region = 'US' AND b.sub_type = 'sys_req' THEN 1 END) AS us_req_tickets
                FROM t_ticket a
                JOIN t_user u ON a.pic = u.id AND u.job_title LIKE '%系统技术支持%'
                LEFT JOIN t_ticket_ext b ON a.id = b.ticket_id
                LEFT JOIN t_project_base pb ON a.project_id = pb.id
                WHERE a.type = 'system-f'
                  AND a.`status` IN ('wip','completed','closed')
                  AND a.created_date >= ?
                /*TICKET_FILTER*/
                GROUP BY DATE_FORMAT(FROM_UNIXTIME(a.created_date/1000), '%Y-%m-01')
            ),
            final_data AS (
            SELECT
                dr.month_start AS month,
                COALESCE(np.handover_project_num, 0) AS handover_project_num,
                COALESCE(wp.withdraw_project_num, 0) AS withdraw_project_num,
                COALESCE(ssp.suspend_suport_project_num, 0) AS suspend_suport_project_num,
                SUM(COALESCE(np.handover_project_num, 0)) OVER (ORDER BY dr.month_start) AS service_project_num,
                SUM(COALESCE(wp.withdraw_project_num, 0)) OVER (ORDER BY dr.month_start) AS total_withdraw_num,
                SUM(COALESCE(ssp.suspend_suport_project_num, 0)) OVER (ORDER BY dr.month_start) AS total_suspend_num,
                COALESCE(td.total_tickets, 0) AS total_tickets,
                COALESCE(td.fault_tickets, 0) AS fault_tickets,
                COALESCE(td.req_tickets, 0) AS req_tickets,
                CASE WHEN SUM(COALESCE(np.handover_project_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.total_tickets,0)/SUM(COALESCE(np.handover_project_num,0)) OVER (ORDER BY dr.month_start) END AS ticket_rate,
                CASE WHEN SUM(COALESCE(np.handover_project_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.fault_tickets,0)/SUM(COALESCE(np.handover_project_num,0)) OVER (ORDER BY dr.month_start) END AS fault_rate,
                CASE WHEN SUM(COALESCE(np.handover_project_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.req_tickets,0)/SUM(COALESCE(np.handover_project_num,0)) OVER (ORDER BY dr.month_start) END AS req_rate,
                SUM(COALESCE(np.p_projects_num,0)) OVER (ORDER BY dr.month_start) AS p_projects,
                SUM(COALESCE(np.r_projects_num,0)) OVER (ORDER BY dr.month_start) AS r_projects,
                SUM(COALESCE(np.o_projects_num,0)) OVER (ORDER BY dr.month_start) AS o_projects,
                SUM(COALESCE(np.x_projects_num,0)) OVER (ORDER BY dr.month_start) AS x_projects,
                SUM(COALESCE(np.s_projects_num,0)) OVER (ORDER BY dr.month_start) AS s_projects,
                SUM(COALESCE(np.m_projects_num,0)) OVER (ORDER BY dr.month_start) AS m_projects,
                COALESCE(td.p_tickets,0) AS p_tickets,
                COALESCE(td.r_tickets,0) AS r_tickets,
                COALESCE(td.o_tickets,0) AS o_tickets,
                COALESCE(td.x_tickets,0) AS x_tickets,
                COALESCE(td.s_tickets,0) AS s_tickets,
                COALESCE(td.m_tickets,0) AS m_tickets,
                CASE WHEN SUM(COALESCE(np.p_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.p_tickets,0)/SUM(COALESCE(np.p_projects_num,0)) OVER (ORDER BY dr.month_start) END AS p_ticket_rate,
                CASE WHEN SUM(COALESCE(np.r_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.r_tickets,0)/SUM(COALESCE(np.r_projects_num,0)) OVER (ORDER BY dr.month_start) END AS r_ticket_rate,
                CASE WHEN SUM(COALESCE(np.o_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.o_tickets,0)/SUM(COALESCE(np.o_projects_num,0)) OVER (ORDER BY dr.month_start) END AS o_ticket_rate,
                CASE WHEN SUM(COALESCE(np.x_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.x_tickets,0)/SUM(COALESCE(np.x_projects_num,0)) OVER (ORDER BY dr.month_start) END AS x_ticket_rate,
                CASE WHEN SUM(COALESCE(np.s_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.s_tickets,0)/SUM(COALESCE(np.s_projects_num,0)) OVER (ORDER BY dr.month_start) END AS s_ticket_rate,
                CASE WHEN SUM(COALESCE(np.m_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.m_tickets,0)/SUM(COALESCE(np.m_projects_num,0)) OVER (ORDER BY dr.month_start) END AS m_ticket_rate,
                CASE WHEN SUM(COALESCE(np.p_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.p_fault_tickets,0)/SUM(COALESCE(np.p_projects_num,0)) OVER (ORDER BY dr.month_start) END AS p_fault_rate,
                CASE WHEN SUM(COALESCE(np.r_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.r_fault_tickets,0)/SUM(COALESCE(np.r_projects_num,0)) OVER (ORDER BY dr.month_start) END AS r_fault_rate,
                CASE WHEN SUM(COALESCE(np.x_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.x_fault_tickets,0)/SUM(COALESCE(np.x_projects_num,0)) OVER (ORDER BY dr.month_start) END AS x_fault_rate,
                CASE WHEN SUM(COALESCE(np.s_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.s_fault_tickets,0)/SUM(COALESCE(np.s_projects_num,0)) OVER (ORDER BY dr.month_start) END AS s_fault_rate,
                CASE WHEN SUM(COALESCE(np.m_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.m_fault_tickets,0)/SUM(COALESCE(np.m_projects_num,0)) OVER (ORDER BY dr.month_start) END AS m_fault_rate,
                SUM(COALESCE(np.cn_projects_num,0)) OVER (ORDER BY dr.month_start) AS cn_projects,
                SUM(COALESCE(np.ap_projects_num,0)) OVER (ORDER BY dr.month_start) AS ap_projects,
                SUM(COALESCE(np.eu_projects_num,0)) OVER (ORDER BY dr.month_start) AS eu_projects,
                SUM(COALESCE(np.us_projects_num,0)) OVER (ORDER BY dr.month_start) AS us_projects,
                COALESCE(td.cn_tickets,0) AS cn_tickets,
                COALESCE(td.ap_tickets,0) AS ap_tickets,
                COALESCE(td.eu_tickets,0) AS eu_tickets,
                COALESCE(td.us_tickets,0) AS us_tickets,
                CASE WHEN SUM(COALESCE(np.cn_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.cn_tickets,0)/SUM(COALESCE(np.cn_projects_num,0)) OVER (ORDER BY dr.month_start) END AS cn_ticket_rate,
                CASE WHEN SUM(COALESCE(np.ap_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.ap_tickets,0)/SUM(COALESCE(np.ap_projects_num,0)) OVER (ORDER BY dr.month_start) END AS ap_ticket_rate,
                CASE WHEN SUM(COALESCE(np.eu_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.eu_tickets,0)/SUM(COALESCE(np.eu_projects_num,0)) OVER (ORDER BY dr.month_start) END AS eu_ticket_rate,
                CASE WHEN SUM(COALESCE(np.us_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.us_tickets,0)/SUM(COALESCE(np.us_projects_num,0)) OVER (ORDER BY dr.month_start) END AS us_ticket_rate,
                CASE WHEN SUM(COALESCE(np.cn_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.cn_fault_tickets,0)/SUM(COALESCE(np.cn_projects_num,0)) OVER (ORDER BY dr.month_start) END AS cn_fault_rate,
                CASE WHEN SUM(COALESCE(np.ap_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.ap_fault_tickets,0)/SUM(COALESCE(np.ap_projects_num,0)) OVER (ORDER BY dr.month_start) END AS ap_fault_rate,
                CASE WHEN SUM(COALESCE(np.eu_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.eu_fault_tickets,0)/SUM(COALESCE(np.eu_projects_num,0)) OVER (ORDER BY dr.month_start) END AS eu_fault_rate,
                CASE WHEN SUM(COALESCE(np.us_projects_num,0)) OVER (ORDER BY dr.month_start)=0 THEN 0
                     ELSE COALESCE(td.us_fault_tickets,0)/SUM(COALESCE(np.us_projects_num,0)) OVER (ORDER BY dr.month_start) END AS us_fault_rate
            FROM date_range dr
            LEFT JOIN normal_projects np ON dr.month_start = np.month
            LEFT JOIN withdraw_projects wp ON dr.month_start = wp.month
            LEFT JOIN suspend_suport_projects ssp ON dr.month_start = ssp.month
            LEFT JOIN ticket_data td ON dr.month_start = td.mon
            )
            SELECT * FROM final_data
            ORDER BY month DESC
            LIMIT ?
            """
            .replace("/*PROJECT_FILTER*/", projectFilter)
            .replace("/*TICKET_FILTER*/", ticketFilter);
        long ticketStartMs = java.time.LocalDate.now()
            .withDayOfMonth(1)
            .minusMonths(months - 1)
            .atStartOfDay(java.time.ZoneId.of("Asia/Shanghai"))
            .toInstant()
            .toEpochMilli();
        return jdbc.queryForList(sql, ticketStartMs, months);
    }

    // ── 版本管理平台 ──────────────────────────────────────────────────────────────

    public List<Map<String, Object>> fetchVmProjectVersions() {
        String sql = """
            SELECT
              pb.project_code,
              pb.gpm_project_code AS gpm_code,
              pb.project_name,
              pb.region,
              CASE pb.product_line
                WHEN 'P' THEN 'Picking-P'
                WHEN 'R' THEN 'Picking-RoboShuttle'
                WHEN 'O' THEN 'Picking-PopPick'
                WHEN 'X' THEN 'Picking-SkyPick'
                WHEN 'M' THEN 'Moving'
                WHEN 'S' THEN 'Sorting'
                ELSE COALESCE(pb.product_line, '其他')
              END AS product_line,
              MAX(CASE WHEN v.app_code='RMS'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS rms,
              MAX(CASE WHEN v.app_code='WES'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS wes,
              MAX(CASE WHEN v.app_code IN ('SKYPICK','SkyCube')
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS skycube,
              MAX(CASE WHEN v.app_code='DMP'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS dmp,
              MAX(CASE WHEN v.app_code='IPS'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS ips,
              MAX(CASE WHEN v.app_code='IOP'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS iop,
              MAX(CASE WHEN v.app_code='GMS'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS gms,
              MAX(CASE WHEN v.app_code='ARK'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS ark,
              MAX(CASE WHEN v.app_code='GSS'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS gss,
              MAX(CASE WHEN v.app_code='EMS'
                THEN SUBSTRING_INDEX(v.version_code,'-',-1) END) AS ems,
              MAX(FROM_UNIXTIME(v.last_modified_date/1000,'%Y-%m-%d')) AS last_upgrade_date
            FROM t_project_base pb
            LEFT JOIN t_project_handover_application pha
              ON pb.project_code=pha.project_code AND pha.application_status='9'
            LEFT JOIN v_sys_upgrade_version v ON v.su_code=pb.project_code
            WHERE pb.isu_status='NORMAL'
              AND (pb.handover_service_status='Y' OR pha.project_code IS NOT NULL)
              AND pb.cycle=1
            GROUP BY pb.project_code, pb.gpm_project_code, pb.project_name, pb.region, pb.product_line
            HAVING last_upgrade_date IS NOT NULL
            ORDER BY last_upgrade_date DESC
            """;
        return jdbc.queryForList(sql);
    }

    public List<Map<String, Object>> fetchVmRobotVersions() {
        String sql = """
            SELECT
              p.project_code,
              e.product_series,
              e.ver_robot,
              e.ver_upper_system AS ver_upper,
              COUNT(e.id) AS robot_count
            FROM t_project_base p
            LEFT JOIN t_equipment e ON e.project_id=p.id
            WHERE e.product_type='Rb1'
              AND p.isu_status='NORMAL'
            GROUP BY p.project_code, e.product_series, e.ver_robot, e.ver_upper_system
            ORDER BY p.project_code
            """;
        return jdbc.queryForList(sql);
    }

    public List<Map<String, Object>> fetchVmUpgradeHistory() {
        String sql = """
            SELECT
              t.project_code,
              pb.project_name,
              a.current_app_code AS app_code,
              SUBSTRING_INDEX(a.current_version_code,'-',-1) AS from_ver,
              SUBSTRING_INDEX(a.target_version_code,'-',-1)  AS to_ver,
              a.compatible_apps,
              t.upgrade_reason,
              FROM_UNIXTIME(t.last_modified_date/1000,'%Y-%m-%d') AS upgraded_at
            FROM t_sys_upgrade_ticket t
            JOIN t_sys_upgrade_ticket_application a ON a.sys_upgrade_ticket_id=t.id
            LEFT JOIN t_project_base pb ON pb.project_code=t.project_code
            WHERE t.stage='Completed'
              AND a.current_app_code IN ('RMS','WES','SKYPICK','DMP','IPS','IOP','GMS','ARK','GSS','EMS')
            ORDER BY t.last_modified_date DESC
            """;
        return jdbc.queryForList(sql);
    }

    public List<Map<String, Object>> fetchVmVersionNotes() {
        String sql = """
            SELECT
              rn.app_code,
              SUBSTRING_INDEX(rn.version_code,'-',-1) AS version,
              rn.type,
              rn.content,
              rn.update_desc
            FROM t_sys_upgrade_ticket_release_note rn
            WHERE rn.app_code IN ('RMS','WES','SKYPICK','DMP','IPS','IOP','GMS','ARK','GSS','EMS')
              AND rn.version_code IS NOT NULL
              AND LENGTH(rn.content) > 30
            ORDER BY rn.app_code, rn.version_code
            """;
        return jdbc.queryForList(sql);
    }
}
