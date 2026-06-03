package com.geekplus.ticket.util;

public final class TokenUsageHolder {

    private static final ThreadLocal<long[]> HOLDER = new ThreadLocal<>();

    private TokenUsageHolder() {}

    public static void add(long tokens) {
        long[] b = HOLDER.get();
        if (b == null) HOLDER.set(new long[]{tokens});
        else b[0] += tokens;
    }

    public static long get() {
        long[] b = HOLDER.get();
        return b != null ? b[0] : 0L;
    }

    // Must use remove() — not set(0) — to avoid memory leaks in Tomcat thread pool
    public static void clear() {
        HOLDER.remove();
    }
}
