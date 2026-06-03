package com.geekplus.ticket.controller;

import com.geekplus.ticket.service.UpgradeService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.Map;

@RestController
@RequestMapping("/api/upgrade")
@RequiredArgsConstructor
public class UpgradeController {

    private final UpgradeService upgradeService;

    @GetMapping("/dashboard")
    public Map<String, Object> getDashboard(
            @RequestParam(required = false) Integer year) {
        int y = (year != null) ? year : LocalDate.now().getYear();
        return upgradeService.buildDashboard(y);
    }
}
