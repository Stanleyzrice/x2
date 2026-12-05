import assert from "node:assert/strict";
import { test } from "node:test";
import type { PendingOrder } from "../../../web/procurement.ts";
import { summarizeOrders } from "./sync.ts";

test("全老板订单按店铺、商品和规格汇总，保留每张来源订单的件数", () => {
	const line = { itemId: "1", modelId: "2", name: "商品", spec: "红色", image: null, qty: 2 };
	const first: PendingOrder = { sn: "A", shop: "one", createdAt: null, shipBy: null, lines: [line, { ...line, qty: 1 }] };
	const rows = summarizeOrders([
		first,
		{ ...first, sn: "B", lines: [{ ...line, qty: 3 }] },
		{ ...first, sn: "C", shop: "two", lines: [line] },
		{ ...first, sn: "D", lines: [{ ...line, modelId: "3" }] },
		{ ...first, sn: "E", lines: [{ ...line, itemId: "4" }] },
	]);

	assert.deepEqual(
		rows.map((row) => row.qty),
		[6, 2, 2, 2],
	);
	assert.deepEqual(
		[...rows[0]!.orders],
		[
			["A", 3],
			["B", 3],
		],
	);
});
