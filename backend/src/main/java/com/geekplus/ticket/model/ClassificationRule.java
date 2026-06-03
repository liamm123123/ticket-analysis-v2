package com.geekplus.ticket.model;

import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ClassificationRule {
    private Long id;
    private String main;
    private String sub;
    private String desc;
    private List<String> keywords;
}
