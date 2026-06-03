#!/bin/bash
# 只把本地分析结果同步到服务器，不碰 users / rules / pending / ticket_classifications 等表
# 同步范围：voc_explore_tags, app_state(skill_voc)
# ticket_classifications / ticket_classifications_non_sa 不受影响

set -e

LOCAL_DB="/Users/liama/ticket_analysis_v2/backend/data/ticket_analysis.db"
REMOTE="root@172.16.2.148"
REMOTE_DB="/opt/ticket_analysis_v2/backend/data/ticket_analysis.db"
PASS="KqaEJPgpG3CwT%P3"
TMP_DUMP="/tmp/analysis_data_$(date +%Y%m%d_%H%M%S).sql"

echo "=== 导出本地 VOC 数据 ==="

# VOC 探索标注结果
echo "DELETE FROM voc_explore_tags;" > "$TMP_DUMP"
sqlite3 "$LOCAL_DB" ".mode insert voc_explore_tags" \
  "SELECT * FROM voc_explore_tags;" >> "$TMP_DUMP" 2>/dev/null || true

# VOC skill 草稿（仅 skill_voc key，不碰其他 app_state）
echo "DELETE FROM app_state WHERE key='skill_voc';" >> "$TMP_DUMP"
sqlite3 "$LOCAL_DB" ".mode insert app_state" \
  "SELECT * FROM app_state WHERE key='skill_voc';" >> "$TMP_DUMP" 2>/dev/null || true

echo "导出完成：$TMP_DUMP"
echo ""

echo "=== 上传并写入服务器 ==="
sshpass -p "$PASS" scp "$TMP_DUMP" "$REMOTE:/tmp/analysis_import.sql"
sshpass -p "$PASS" ssh "$REMOTE" "
  sqlite3 $REMOTE_DB < /tmp/analysis_import.sql && echo '导入成功'
  echo '--- 数据量 ---'
  sqlite3 $REMOTE_DB 'SELECT count(*) || \" 条VOC探索标注\" FROM voc_explore_tags;' 2>/dev/null || echo '0 条VOC（表不存在，等重启后再试）'
  sqlite3 $REMOTE_DB 'SELECT \"skill_voc: \" || length(value) || \" chars\" FROM app_state WHERE key=\"skill_voc\";' 2>/dev/null || true
"

rm -f "$TMP_DUMP"
echo "=== 完成（ticket_classifications / users / rules 等表未受影响） ==="
