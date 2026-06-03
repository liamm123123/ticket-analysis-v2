package com.geekplus.ticket.model;

import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TicketClassification {
    private String no;          // ticket_no / NO
    private String ticketId;    // MySQL 数字主键 id (用于跳转链接)
    private String projectName;
    private String region;
    private String productLine;
    private String mon;         // YYYY-MM
    private String title;
    private String createdDate;
    private String status;
    private String main;
    private String sub;
    private String method;      // keyword | llm | NEW
    private String hitKw;
    private String caseAnalysis;
    private String resolveMethod;
    private String createdBy;
    private String picName;
    private String problemNo;
    private String source;      // sa | nsa (not stored in DB, used in service layer)
    // v2-only fields
    private Integer completenessScore;  // 1-5, from skill_v2 LLM
    private String confidence;          // 高/中/低, from skill_v2 LLM
    private String affectedSystems;     // comma-separated, e.g. "WES,RMS"
    // deepseek-only fields
    private Boolean needsReview;
    private String reviewReason;
}
