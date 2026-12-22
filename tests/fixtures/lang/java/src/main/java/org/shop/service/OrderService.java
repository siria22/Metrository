package org.shop.service;

import org.shop.model.Order;
import org.shop.util.Money;

@Audit
public class OrderService {
    public static class Result {}

    public String total(Order o) {
        return Money.format(o.id().length());
    }
}
