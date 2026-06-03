package com.geekplus.ticket.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WeeklyReport {
    private Long id;
    private Long userId;
    private String userName;
    private String userEmail;
    private String yearWeek;
    private String nextWeekPlan;
    private String updatedAt;
    private List<WeeklyReportItem> items;
}
