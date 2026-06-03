package com.geekplus.ticket;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class TicketAnalysisApplication {
    public static void main(String[] args) {
        SpringApplication.run(TicketAnalysisApplication.class, args);
    }
}
