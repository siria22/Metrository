package org.shop.util;

public final class Money {
    private Money() {}

    public static String format(long cents) {
        return cents / 100 + "." + cents % 100;
    }
}
