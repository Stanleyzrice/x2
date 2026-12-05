import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "../../platform/db/index.ts";
import { monitor, selectionParams, syncMonitor, syncPendingOrders } from "./procurement.ts";

const checkedAt = new Date("2026-12-03T04:00:00.000Z");
const savedOrder = {
	checked_at: checkedAt,
	sn: "order-1",
	shop: "one",
	shop_id: "10",
	created_at: null,
	ship_by: null,
	items_text: "商品",
	platform_status: "待出货",
	items: [{ itemId: "11", modelId: "12", name: "商品", spec: "大号", qty: 1, image: "" }],
	cart_pending: ["12"],
	cart_done: ["12"],
};

test("采购预览的 CLI 与网页复用订单号数组校验并保留长编号", () => {
	const requestId = "11111111-1111-4111-8111-111111111111";
	const orders = ["12345678901234567890"];
	assert.deepEqual(selectionParams.parse({ shops: '["cheeroutdoor"]', orders: JSON.stringify(orders), requestId }), {
		shops: ["cheeroutdoor"],
		orders,
		requestId,
	});
	assert.equal(selectionParams.safeParse({ orders: "[12345678901234567890]", requestId }).success, false);
});

test("采购快照以全老板保存时间显示订单，并并行读取已有货源索引", async () => {
	const wait = Promise.withResolvers<void>();
	const queries: string[] = [];
	const sql = ((strings: TemplateStringsArray | string[]) => {
		if (!("raw" in strings)) return {};
		const query = strings.join("?");
		queries.push(query);
		if (query.includes("from procurement_order_snapshots")) return Promise.resolve([savedOrder]);
		if (query.includes("from orders o")) return Promise.resolve([{ ...savedOrder, sn: "historical-order" }]);
		if (query.includes("from sources") || query.includes("from listings")) return wait.promise.then(() => []);
		if (query.includes("from order_settings s") || query.includes("from catalog_products p")) return Promise.resolve([]);
		throw new Error(`非预期查询：${query}`);
	}) as unknown as Sql;
	const reading = monitor(sql, ["one"]);
	await new Promise((resolve) => setImmediate(resolve));
	try {
		assert.equal(queries.length, 6, "账号/历史需求及三类规格索引只读，索引须在等待首条响应前发出");
		assert.ok(queries.every((query) => query.startsWith("select")));
	} finally {
		wait.resolve();
	}
	const result = await reading;
	assert.equal(result.checkedAt, checkedAt.toISOString());
	assert.equal(result.error, null);
	assert.deepEqual(
		result.orders.map((order) => order.sn),
		[savedOrder.sn],
	);
	assert.equal(result.orders[0]?.cartPending, true);
	assert.equal(result.orders[0]?.step, "采购状态待核对");
	assert.equal(result.orders[0]?.purchase.canPurchase, false);
	assert.equal(result.orders[0]?.lines[0]?.sources.length, 0);
	assert.equal(result.purchases.selected, null);
	assert.equal(result.purchases.error, "尚未选择采购账号");
	assert.deepEqual(result.demand[0]?.orders, [{ sn: "order-1", shop: "one", qty: 1, paidQty: 0, unpaidQty: 0, buyQty: 0, reviewQty: 1 }]);
	assert.equal(result.demand[0]?.reviewQty, 1);
});

for (const hasSnapshot of [true, false]) {
	test(hasSnapshot ? "全老板采集失败时保留上次订单快照" : "全老板首次采集失败时报告错误且没有快照", async () => {
		const queries: string[] = [];
		const sql = (async (strings: TemplateStringsArray | string[]) => {
			if (!("raw" in strings)) return {};
			const query = strings.join("?");
			queries.push(query);
			if (query.includes("from shop_settings")) throw new Error("采购店铺读取失败");
			if (query.includes("from procurement_order_snapshots")) return hasSnapshot ? [savedOrder] : [];
			if (query.includes("from order_settings s")) return [{ selected: "fixture", account: null }];
			if (query.includes("from orders o")) return [];
			if (query.includes("from sources") || query.includes("from listings") || query.includes("from catalog_products p")) return [];
			throw new Error(`非预期查询：${query}`);
		}) as unknown as Sql;
		const result = await syncMonitor(sql, ["one"], true);
		assert.equal(result.checkedAt, hasSnapshot ? checkedAt.toISOString() : null);
		assert.deepEqual(
			result.orders.map((order) => order.sn),
			hasSnapshot ? [savedOrder.sn] : [],
		);
		assert.equal(result.error, "采购店铺读取失败");
		assert.equal(result.purchases.complete, false);
		assert.equal(result.purchases.error, "当前采购账号尚无已保存的 1688 订单记录");
		assert.ok(queries.every((query) => query.startsWith("select") && !query.startsWith("select buy_account")));
	});
}

test("全老板订单采集只读同一授权账号的快照，不加载采购记录", async () => {
	const range = { from: "2026-12-01", to: "2026-12-03" };
	const scope = JSON.stringify([["one"], range.from, range.to, "100"]);
	const sql = (async (strings: TemplateStringsArray | string[], ...values: unknown[]) => {
		if (!("raw" in strings)) return {};
		const query = strings.join("?");
		if (query.includes("from shop_settings")) throw new Error("采购店铺读取失败");
		assert.ok(query.includes("from procurement_order_snapshots"));
		return values[0] === scope ? [savedOrder] : [];
	}) as unknown as Sql;
	const saved = await syncPendingOrders(sql, ["one"], "100", range);
	assert.deepEqual(saved, {
		checkedAt: checkedAt.toISOString(),
		error: "采购店铺读取失败",
		orders: [
			{
				sn: "order-1",
				shop: "one",
				createdAt: null,
				shipBy: null,
				lines: [{ itemId: "11", modelId: "12", name: "商品", spec: "大号", qty: 1, image: null }],
			},
		],
	});
	assert.deepEqual(await syncPendingOrders(sql, ["one"], "200", range), { checkedAt: null, error: "采购店铺读取失败", orders: [] });
});
