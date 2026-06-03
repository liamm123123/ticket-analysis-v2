package com.geekplus.ticket.model;

import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class VocClassification {
    private String no;
    private Long vocId;             // MySQL t_voc.id，用于生成跳转 URL
    private String type;           // VOC / RCA
    private String vocType;        // S1/S2 等子类型
    private String level;          // 事件等级
    private String title;
    private String region;
    private String projectName;
    private String productLine;
    private String receiveMon;     // YYYY-MM
    private String receiveWeek;    // YYYY-Www
    private String receiveDate;    // YYYY-MM-DD
    private String status;

    // 现象分类（阶段二）
    private String phenomenonMain;
    private String phenomenonSub;
    private String phenomenonFields;       // 逗号分隔，如 "标题,问题描述,事件说明"
    private Integer phenomenonCompleteness; // 现象字段数量 1-4

    // 根因分类（阶段二）
    private String rootCauseMain;
    private String rootCauseSub;
    private String rootCauseFields;        // 逗号分隔，如 "原因分析,进展措施"
    private Integer rootCauseCompleteness; // 根因字段数量 0-4
    private Boolean rootCausePending;      // true = 根因待补充

    private String method;         // llm_voc_explore / llm_voc / llm_voc_failed
    private String createdAt;
}
