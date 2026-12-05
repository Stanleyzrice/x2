import type { PendingOrder } from "../../../web/procurement.ts";

type Demand = Pick<PendingOrder["lines"][number], "name" | "spec" | "image" | "qty"> & { key: string; orders: Map<string, number> };

export function summarizeOrders(orders: PendingOrder[]): Demand[] {
	const grouped = new Map<string, Demand>();
	for (const order of orders) {
		for (const { itemId, modelId, name, spec, image, qty } of order.lines) {
			const key = JSON.stringify([order.shop, itemId, modelId]);
			const row = grouped.get(key) ?? { key, name, spec, image, qty: 0, orders: new Map() };
			row.image ??= image;
			row.qty += qty;
			row.orders.set(order.sn, (row.orders.get(order.sn) ?? 0) + qty);
			grouped.set(key, row);
		}
	}
	return [...grouped.values()];
}
