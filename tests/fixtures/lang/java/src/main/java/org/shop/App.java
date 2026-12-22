package org.shop;

import java.util.List;
import org.shop.model.Order;
import org.shop.model.*;
import static org.shop.util.Money.format;
import static org.shop.util.Money.*;
import org.shop.service.OrderService.Result;
import org.shop.service
    .Audit;
import com.google.gson.Gson;
// import org.shop.ghost.Ghost;
/* import org.shop.ghost.Phantom; */

/** Entry point. {@link org.shop.model.Item} in a doc comment is not an import. */
public class App {
    static final String S = "import org.shop.fake.Fake;";
    static final String BLOCK = """
        import org.shop.fake.Block;
        \""" still inside
        """;
    static final char Q = '"';

    public static void main(String[] args) {
        List<Order> orders = List.of(new Order("1"));
        Result r = new Result();
        System.out.println(format(orders.size()) + S + BLOCK + Q + new Gson() + r);
        Class<?> k = App.class;
    }
}
