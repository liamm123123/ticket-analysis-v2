package com.geekplus.ticket.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WeeklyReportItem {
    private Long id;
    private Long reportId;
    private String category;
    private String content;
    private String status;
    private int sortOrder;
}
