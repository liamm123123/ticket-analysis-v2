# 极智嘉系统故障知识库（业务经验梳理）

本文档为业务专家整理的极智嘉仓储机器人系统常见故障类型、排查方法与临时处置方案，供 AI 诊断时参考。

---

## P1：WMS/RMS 等页面无法访问

### E1：ssh 连接 App 服务器无法访问（联系运维/网络工程师）

**E1.1：客户端到服务器网络不通**

- **E1.1.1 客户端本地网络故障**（网线松动、WiFi 断开）
  - 现象：ssh 连接 App 服务器无法访问，ping App 服务器 IP 无响应，但 ssh 其他服务器正常
  - 排查：检查网线/WiFi → `ipconfig`（Windows）或 `ifconfig`/`ip addr show`（Linux/Mac）检查 IP/网关/DNS → ping 8.8.8.8 或内网网关测试连通性

- **E1.1.2 客户端到服务器间网络设备故障**（路由器、交换机）
  - 排查：`tracert`（Windows）或 `traceroute`（Linux/Mac）追踪到 App 服务器路径，定位丢包位置 → 联系网络管理员检查沿途设备

- **E1.1.3 防火墙/安全组规则阻断访问**
  - 现象：ssh 可连 App 服务器，应用日志有请求，但页面加载失败/超时
  - 排查：检查客户端→App 服务器防火墙（如 WMS/RMS 端口 8080）→ 检查 App→DB 服务器防火墙（MySQL 3306、Redis 6379）→ `telnet <db_ip> <db_port>` 测试连通性

**E1.2：服务器内部网络问题**

- **E1.2.1 服务器网络配置错误**（IP/网关/DNS）
  - 排查：`ip addr show` 或 `ifconfig` 确认 IP/子网掩码 → `ip route show` 确认默认网关 → `cat /etc/resolv.conf` 确认 DNS

---

### E2：服务器硬件指示灯异常（联系运维排查）

**E2.1：App 服务器硬件故障**

- **E2.1.1 App 服务器宕机**
  - 现象：ssh/ping 均无响应，服务器有黄色故障灯或不亮
  - 排查：检查物理硬盘/电源指示灯/控制台日志（BMC/iLO）

- **E2.1.2 App 服务器内存/硬盘/主板故障**
  - 现象：系统运行缓慢、随机重启、应用崩溃、系统日志有硬件错误
  - 排查：查看 `/var/log/messages`, `/var/log/syslog` → 使用 `memtest86+`, `smartctl` 诊断

**E2.2：DB 服务器硬件故障**

- **E2.2.1 DB 服务器宕机**
  - 现象：ssh/ping 均无响应，App 服务器日志出现数据库连接失败
  - 排查：检查物理指示灯/控制台日志（BMC/iLO）

- **E2.2.2 DB 服务器内存/硬盘/主板故障**
  - 现象：数据库响应缓慢、查询超时、随机重启
  - 排查：查看系统日志，使用硬件诊断工具

---

### E3：服务器系统资源耗尽

**E3.1：App 服务器资源耗尽**

- **CPU 过高**：WMS 页面加载慢，`top`/`atop` 显示 CPU 持续高
  - 排查：`top`（Shift+P 排序）找高占用进程 → 找 Java 进程 PID → `jstack <pid>` 分析线程栈
  - 临时：重启 CPU 占用过高的服务

- **内存过高**（检查：`free -m`, `cat /proc/meminfo`）
  - 排查：`free -m` 看 available → `top`/`atop` 的 RES 列找 WMS/RMS 进程内存占用
  - 临时：重启内存占用过高的服务

- **磁盘空间不足**
  - 排查：`df -h` 看挂载点使用率（>80%-90% 有风险，>95% 基本确定）→ `du -sh /usr/log/geekplus/` 找大目录
  - 临时：清理日志释放磁盘空间

- **磁盘 I/O 瓶颈**
  - 排查：`atop` 看 I/O 延时红色预警 → `iostat -x 1` 看 await 和 util 值

- **文件句柄数达上限**（检查：`lsof | wc -l`, `ulimit -n`）
  - 现象：应用日志出现"Too many open files"
  - 排查：`lsof | wc -l` → `ulimit -n` → `lsof -p <pid> | wc -l`

**E3.2：DB 服务器资源耗尽**（参考 App 服务器同类排查方法）

- CPU 过高：`show processlist;` 分析慢查询/锁等待
- 内存过高：关注 mysqld 的 RES、`innodb_buffer_pool_size` 参数
- 磁盘空间不足：重点检查 MySQL 数据目录 `/usr/local/geekplus/data/mysql` → 清理旧 binlog（`PURGE BINARY LOGS` 或设 `expire_logs_days`）
- 磁盘 I/O 瓶颈：`iostat -x 1` 看数据文件所在磁盘的 await 和 util → 检查慢查询日志
- 文件句柄上限：检查 `table_open_cache`, `max_connections` 参数

---

### E3（应用程序层）：应用程序异常

**E3.1：WMS 应用进程状态异常**

- **进程已停止**
  - 排查：`ps -ef | grep tomcat`，找不到进程则查启动日志（`catalina.out`）

- **进程假死（无响应）**
  - 现象：进程存在但页面无响应，日志长时间无更新
  - 排查：
    1. `ps -ef | grep tomcat` 确认进程存在
    2. 查应用日志，搜索 `OutOfMemoryError`、`【motan-memoryStatistic】`、`【memory】` 等关键字，观察 JVM 内存是否长期 >90%
    3. `top -p <pid>` 实时观察 CPU 和 TIME+
    4. `jstack <pid>` 获取线程快照，分析 BLOCKED/WAITING/TIMED_WAITING 状态
  - 高 CPU 假死：可能死循环/密集计算；低 CPU 假死：可能等待 DB 连接/IO/死锁

- **进程频繁重启**
  - 排查：查应用日志中 `OutOfMemoryError`、`java.lang.Error`、FATAL → 查系统日志中 oom-killer 记录 → 查 systemd/supervisor/keepalive 启动日志

**E3.2：应用代码/逻辑/配置错误**

- 业务逻辑异常：查应用日志 ERROR/EXCEPTION 级别、异常堆栈
- 配置错误：查 `catalina.out` 和 `/var/log/geekplus/` 业务日志 → 检查 `application.properties` 数据库连接 URL/端口/密码/路径/端口冲突
- 依赖库版本冲突：启动日志中 `ClassNotFoundException`、`NoSuchMethodError`、`LinkageError`
- 并发过高：日志中线程池/连接池满 → 监控 QPS/CPU/内存/线程数曲线

---

### E4：中间件异常

**E4.1：Nginx 服务异常**

- 进程停止：`ps aux | grep nginx` → `systemctl start nginx` → 查 `/var/log/nginx/error.log`
- 配置语法错误：`nginx -t` 测试语法 → 修改 `/etc/nginx/conf.d/*.conf`
- 负载均衡配置错误：检查 `upstream` 块和 `proxy_pass` 指令

**E4.2：数据库（MySQL）异常**

- 服务停止：`ps aux | grep mysql` → `systemctl status mysql` → 尝试 `systemctl start mysql` → 查 MySQL 错误日志 `/var/log/mysql/error.log`
- 连接数达上限：现象为"Too many connections"，`show status like 'Threads_connected';` 对比 `show variables like 'max_connections';` → 临时：重启 WMS 服务进程释放连接
- 慢查询：查 `/usr/log/geekplus/data/mysql/mysql-slow.log` → `show full processlist;` 找 Time 列大的查询 → 临时：重启应用或联系 DBA kill 进程
- 表损坏：`check table <table_name>;` → 联系 DBA 确认恢复方案
- 权限错误：现象为"Access denied"，用应用账号直连 MySQL → `show grants for '<user>'@'<host>';`

**E4.3：Redis 服务异常**

- 服务停止：`ps aux | grep redis` → `systemctl status redis-server` → `systemctl start redis-server` → 查 `/var/log/redis/` 日志
- 内存达上限：`redis-cli info memory` 看 `used_memory_human` 与 `maxmemory_human` → 调整 `maxmemory` 或缩短 TTL

---

### E5：其他原因

- **浏览器缓存/Cookie 问题**：特定用户/工作站访问失败，他人正常 → 清除浏览器缓存/Cookie → 无痕模式访问 → 换干净电脑测试

---

## P2：全场/大面积机器人异常

### E1：全场/大面积机器人紫灯、掉线

**E1.1：网络异常（联系网络工程师）**

- 现场网络基础设施故障：核心/汇聚/接入交换机、无线 AP 的电源/状态灯/日志异常
- RMS 服务器网络异常：检查网卡状态（`ip link show`、`ethtool ethX`）和统计信息（`cat /proc/net/dev`）→ 检查网络配置

**E1.2：RMS 服务器系统资源耗尽**（参考 P1 中 App 服务器资源排查方法）

**E1.3：RMS 服务异常**

- 进程状态异常：`ps aux | grep tomcat-rms` 检查进程 → `tail -100f /var/log/geekplus/tomcat-rms/athena.log` 查日志，grep `【motan-memoryStatistic】`/`【memory】` 观察 JVM 内存是否长期 >90% → 查 `/var/log/messages` 中 OOM Killer 记录

---

### E2：全场/大面积机器人不动

- **RMS 任务调度中心故障**：RMS 任务队列堆积，查 RMS 管理界面任务队列状态和应用日志 → 临时：重启 RMS 服务

- **RMS 日志大量空指针**：grep `java.lang.NullPointerException` → 临时：移除首次空指针日志附近的异常机器人 或 重启 RMS 服务

- **地图上未点系统恢复/任务恢复**：检查地图上系统急停/任务暂停状态 → 临时：点击"系统恢复"或"任务恢复"

- **急停设备触发急停**：
  - 排查：检查地图急停信息 → 查 `athena.t_chaos_sys_stop_log` 是否有急停未恢复 → 查 RMS 日志急停记录
  - 临时：引导客户检查现场急停设备/电柜，操作解除急停（注意 PLD 急停地图无显示，需客户现场恢复）

- **地图更新后未重启 RMS**：检查 RMS 地图管理最新地图更新时间 vs RMS 服务启动时间 → 查日志是否有加载地图异常 → 临时：重启 RMS 服务，或回滚地图再重启

- **机器人批量固件/软件故障**：排除系统侧后检查单个机器人日志，确认固件/软件版本是否近期统一更新

---

### E3：全场/大面积机器人走走停停

- **RMS 任务调度异常**：查 RMS 日志 OOM 信息 → grep `【motan-memoryStatistic】`/`【memory】` 看 JVM 内存 → grep `has been blocked for` 找耗时 >1000ms 的线程阻塞

- **网络延迟/抖动**（联系网络工程师）：查 RMS 日志大量 `robot:* disconnected`/`obotState from NORMAL to DISCONNECTED` → App 服务器 ping 机器人 IP 是否丢包 → 联系网络工程师

---

## P3：现场急停无法恢复

**58X 之前版本**：
- 系统参数 `system.stop.enabledLevel` 临时改为 `false`，从页面恢复急停

**58X 及之后版本**（已删除 `system.stop.enabledLevel`）：
- 方案一：在 `monitor.groups` 参数中加入 `SysStopLevelMonitorPoller`，通过前端页面恢复急停
- 方案二：通过 RMS 开发者工具页面的 Modbus 小工具强制恢复，默认 `-1` 为全局恢复，否则输入对应区域 id

**使用了 RMS 急停控制器按钮**：
- 系统参数 `system.stop.controller.mode` 临时改为 `0`，从页面恢复急停

---

## 关键日志路径参考

| 服务 | 日志路径 |
|---|---|
| WMS/RMS 应用 | `/var/log/geekplus/`、`catalina.out` |
| RMS | `/var/log/geekplus/tomcat-rms/athena.log` |
| MySQL 错误日志 | `/var/log/mysql/error.log` 或 `/usr/local/geekplus/data/mysql/<hostname>.err` |
| MySQL 慢查询 | `/usr/log/geekplus/data/mysql/mysql-slow.log` |
| MySQL 数据目录 | `/usr/local/geekplus/data/mysql` |
| WMS 日志目录 | `/usr/log/geekplus/` |
| Nginx 错误日志 | `/var/log/nginx/error.log` |
| Redis 日志 | `/var/log/redis/` |
| 系统日志 | `/var/log/messages`, `/var/log/syslog` |
