package com.geekplus.ticket.controller;

import com.geekplus.ticket.repository.MySQLRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.Collections;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/ticket-rate")
@RequiredArgsConstructor
public class TicketRateController {

    private final MySQLRepository mysqlRepo;

    /**
     * GET /api/ticket-rate/dashboard?year=2026
     * 返回指定年份按月统计的服务项目数与工单率数据
     */
    @GetMapping("/dashboard")
    public Map<String, Object> getDashboard(
            @RequestParam(required = false) Integer months,
            @RequestParam(required = false, defaultValue = "all") String type) {
        int m = (months != null) ? months : 13;
        List<Map<String, Object>> rows = mysqlRepo.fetchTicketRateData(m, type);
        Collections.reverse(rows);
        return Map.of("rows", rows);
    }
}
