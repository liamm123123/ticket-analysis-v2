package com.geekplus.ticket.util;

import java.util.regex.Pattern;

public class TextCleaner {

    private static final Pattern IMG_TAG = Pattern.compile("<img[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern URL = Pattern.compile("https?://\\S+");
    private static final Pattern HTML_TAG = Pattern.compile("<[^>]+>");
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");

    public static String clean(String text) {
        if (text == null || text.isBlank() || "None".equals(text)) return "";
        String s = IMG_TAG.matcher(text).replaceAll("");
        s = URL.matcher(s).replaceAll("");
        s = HTML_TAG.matcher(s).replaceAll(" ");
        s = s.replace("&amp;", "&")
             .replace("&lt;", "<")
             .replace("&gt;", ">")
             .replace("&quot;", "\"")
             .replace("&#39;", "'")
             .replace("&nbsp;", " ");
        return WHITESPACE.matcher(s).replaceAll(" ").strip();
    }

    public static String buildTicketText(String title, String description,
                                          String caseAnalysis, String resolveMethod) {
        StringBuilder sb = new StringBuilder();
        appendIfNotBlank(sb, clean(title));
        appendIfNotBlank(sb, clean(description));
        appendIfNotBlank(sb, clean(caseAnalysis));
        appendIfNotBlank(sb, clean(resolveMethod));
        return sb.toString().strip();
    }

    private static void appendIfNotBlank(StringBuilder sb, String s) {
        if (s != null && !s.isBlank()) {
            if (!sb.isEmpty()) sb.append(" ");
            sb.append(s);
        }
    }
}
