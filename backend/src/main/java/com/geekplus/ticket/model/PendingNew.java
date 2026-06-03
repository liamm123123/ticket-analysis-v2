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
public class PendingNew {
    private Integer id;
    private String no;
    private String ticketId;
    private String title;
    private String sub;
    private String text;
    private String projectName;
    private List<String> suggestedKws;
    private String source; // sa | nsa
    private String createdAt;
}
