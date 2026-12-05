// 采集 Chanboss 待处理订单；加购前另行核对订单与采购记录。
import { z } from "zod";
import { OrderSn } from "../../connectors/sites/shopee/seller.ts";
import type { Sql } from "../../platform/db/index.ts";
import { Usage } from "../../platform/errors.ts";
import { parseJson } from "../../platform/tool.ts";
import type { Monitor, PendingOrders, PurchaseResult } from "../../platform/web/procurement.ts";
import type { Outcome, Ran } from "../../platform/writes.ts";
import { refreshAccount } from "../reimbursement/index.ts";
import { checkOrders } from "./check.ts";
import {
	assertProcurementAvailable,
	type EvidenceListing,
	type EvidenceSource,
	procurementTarget,
	readPurchaseEvidence,
	summarizePurchase,
} from "./procurement-evidence.ts";
import { type EvidenceCatalog, type ProcurementItem, procurementDemand, procurementImage, procurementLines } from "./procurement-items.ts";
import { type MatchNeed, matchProcurement } from "./procurement-matches.ts";
import { purchaseState, samePurchase, selectPurchase } from "./purchase.ts";
import { buyAccount, readAll, readPendingOrders, reuse } from "./read.ts";
import { type OrderDateRange, orderDateRange } from "./shopee.ts";
import { snapshot } from "./status.ts";
import { cartParams } from "./writes.ts";

export const monitorParams = z.object({
	dateRange: z.preprocess(parseJson, orderDateRange).optional().describe("下单日期范围 {from,to}，起止日均含，UTC+8"),
	shops: z
		.preprocess(parseJson, z.array(z.string().min(1)).min(1).max(100))
		.default(["cheeroutdoor"])
		.describe("店铺数组，命令行用 JSON"),
});
export const selectionParams = monitorParams.extend({
	orders: z.preprocess(parseJson, z.array(OrderSn).min(1).max(200)).describe("所选 Shopee 订单号数组，命令行用 JSON"),
	requestId: z.string().uuid(),
});
export const purchaseParams = selectionParams.extend({
	items: z.preprocess(parseJson, z.array(cartParams).min(1)).describe("采购预览返回的规格和数量，命令行用 JSON"),
});

type MonitorRow = {
	sn: string;
	shop: string;
	shop_id: string;
	created_at: Date | null;
	ship_by: Date | null;
	items_text: string | null;
	platform_status: string;
	items: ProcurementItem[];
	cart_pending: string[];
	cart_done: string[];
};
type StoredRow = (MonitorRow | { sn: null }) & { checked_at: Date };
const scopeKey = (shops: string[], range?: OrderDateRange, account?: string) =>
	JSON.stringify([[...new Set(shops)].sort(), range?.from, range?.to, ...(account ? [account] : [])]);
async function refreshPurchases(sql: Sql): Promise<void> {
	const account = await buyAccount(sql);
	if (!account) throw new Usage("请先配置 1688 采购账号");
	const result = await refreshAccount(sql, { id: account.userId, name: account.loginId });
	if (result.status !== "succeeded") throw new Error(result.error ?? "1688 采购订单仍在同步，保留上次成功快照");
}

export async function monitor(sql: Sql, shops: string[], range?: OrderDateRange, unreadSince?: number | null, error: string | null = null) {
	const [saved, historical, evidence] = await Promise.all([
		sql<StoredRow[]>`select s.checked_at, o.*,
		array(select distinct l->>'modelId' from writes w, jsonb_array_elements(w.params->'lines') l where w.op = '加购'
			and w.status in ('待执行', '已提交', '结果未知', '不一致') and l->>'sn' = o.sn) as cart_pending,
		array(select distinct l->>'modelId' from writes w, jsonb_array_elements(w.params->'lines') l where w.op = '加购'
			and w.status in ('成功', '已核对') and l->>'sn' = o.sn) as cart_done
		from procurement_order_snapshots s left join lateral jsonb_to_recordset(s.orders) as o(
			sn text, shop text, shop_id text, created_at timestamptz, ship_by timestamptz, items jsonb, items_text text, platform_status text
		) on true where s.scope = ${scopeKey(shops, range)} order by o.created_at desc nulls last, o.sn desc`,
		// 其他店铺及已履约需求一起分配数量，不能把以前已购买的件数重新分给当前待采购订单。
		sql<MonitorRow[]>`select o.sn, o.shop, o.shop_id, o.created_at, o.ship_by, o.items, o.items_text, o.platform_status,
		array[]::text[] as cart_pending, array[]::text[] as cart_done from orders o where o.order_source = 'shopee'
		and o.platform_status in ('待出货', '已出货', '已完成', '退货退款', '取消中', '状态待核对', '包裹状态待核对')`,
		readPurchaseEvidence(sql),
	]);
	const rows = saved.filter((row) => row.sn !== null);
	const pending = new Set(rows.map((row) => row.sn));
	const demands = [...new Map([...historical, ...rows].map((row) => [row.sn, row])).values()];
	const itemIds = [...new Set(demands.flatMap((row) => row.items.map((item) => item.itemId)))];
	const demandShops = [...new Set(demands.map((row) => row.shop))];
	const [sources, listings, catalog] = await Promise.all([
		itemIds.length
			? sql<EvidenceSource[]>`select item_id as "itemId", offer_id as "offerId", title, item_image as "itemImage", broken, skus, sku_exceptions as exceptions
			from sources where site = '1688' and chosen and item_id in ${sql(itemIds)}`
			: [],
		itemIds.length
			? sql<EvidenceListing[]>`select l.shop, s.shop_id as "shopId", l.product_id as "productId", l.offer_id as "offerId", l.title, l.variants,
			jsonb_build_object('offerId', l.offer->'offerId', 'skus', l.offer->'skus') as offer
			from listings l join shop_settings s on s.shop = l.shop
			where l.shop in ${sql(demandShops)} and l.product_id in ${sql(itemIds)} and not l.cancelled`
			: [],
		itemIds.length
			? sql<EvidenceCatalog[]>`select p.shop, p.shop_id as "shopId", p.product_id as "productId", p.models
			from catalog_products p join catalog_heads h on h.shop = p.shop and h.shop_id = p.shop_id and h.revision = p.revision
			where p.shop in ${sql(demandShops)} and p.product_id in ${sql(itemIds)}`
			: [],
	]);
	const needs: MatchNeed[] = demands.flatMap((row) =>
		row.items.map((item) => ({
			sn: row.sn,
			modelId: item.modelId,
			qty: item.qty,
			heldStatus:
				["取消中", "状态待核对", "包裹状态待核对"].includes(row.platform_status) || (pending.has(row.sn) && row.platform_status !== "待出货")
					? row.platform_status || "平台状态待核对"
					: undefined,
			createdAt: row.created_at?.toISOString() ?? null,
			offerIds: [
				...new Set([
					...sources.filter((source) => source.itemId === item.itemId).map((source) => source.offerId),
					...listings
						.filter((listing) => listing.shop === row.shop && listing.shopId === row.shop_id && listing.productId === item.itemId)
						.map((listing) => listing.offerId),
				]),
			].filter((offerId) => /^\d+$/.test(offerId)),
			...procurementTarget({ shop: row.shop, shopId: row.shop_id }, item, sources, listings, catalog),
		})),
	);
	const targets = new Map(needs.map((need) => [`${need.sn}:${need.modelId}`, need.target]));
	const purchases = evidence.coverage;
	const matches = matchProcurement(needs, evidence.records, purchases, unreadSince);
	const orders = rows.map((r) => {
		const lines = procurementLines({ shop: r.shop, shopId: r.shop_id, items: r.items }, sources, listings, catalog).map((line) => ({
			...line,
			cartRecorded: r.cart_pending.includes(line.modelId) || r.cart_done.includes(line.modelId),
			target: targets.get(`${r.sn}:${line.modelId}`) ?? null,
			purchase: matches.get(`${r.sn}:${line.modelId}`)!,
		}));
		const purchase = summarizePurchase(lines.map((line) => line.purchase));
		return {
			sn: r.sn,
			shop: r.shop,
			shopId: r.shop_id,
			createdAt: r.created_at?.toISOString() ?? null,
			shipBy: r.ship_by?.toISOString() ?? null,
			items: r.items_text ?? "",
			lines,
			purchase,
			step: purchase.label,
			cartPending: r.cart_pending.length > 0,
			cartDone: r.cart_done.length > 0,
		};
	});
	return {
		checkedAt: saved[0]?.checked_at.toISOString() ?? null,
		excluded: [],
		error,
		purchases,
		orders,
		demand: procurementDemand(orders),
	} satisfies Monitor;
}

async function refreshPendingSnapshot(sql: Sql, key: string, shops: string[], force: boolean, range?: OrderDateRange, account?: string) {
	try {
		const { at, orders } = await reuse(
			`procurement-monitor:${key}`,
			async () => {
				const at = new Date();
				return { at, orders: await readPendingOrders(sql, shops, range, account) };
			},
			force ? 0 : 60_000,
		);
		await sql`insert into procurement_order_snapshots (scope, orders, checked_at) values (${key}, ${sql.json(orders)}, ${at})
			on conflict (scope) do update set orders = excluded.orders, checked_at = excluded.checked_at
			where procurement_order_snapshots.checked_at < excluded.checked_at`;
		return null;
	} catch (e) {
		return (e as Error).message;
	}
}

export async function syncMonitor(sql: Sql, shops: string[], force = false, range?: OrderDateRange, unreadSince?: number | null) {
	const error = await refreshPendingSnapshot(sql, scopeKey(shops, range), shops, force, range);
	return monitor(sql, shops, range, unreadSince, error);
}

export async function syncPendingOrders(sql: Sql, shops: string[], account: string, range?: OrderDateRange): Promise<PendingOrders> {
	const key = scopeKey(shops, range, account);
	const error = await refreshPendingSnapshot(sql, key, shops, true, range, account);
	const saved = await sql<
		((Pick<MonitorRow, "sn" | "shop" | "created_at" | "ship_by" | "items"> | { sn: null }) & { checked_at: Date })[]
	>`select s.checked_at, o.* from procurement_order_snapshots s left join lateral jsonb_to_recordset(s.orders) as o(
		sn text, shop text, created_at timestamptz, ship_by timestamptz, items jsonb
	) on true where s.scope = ${key} order by o.created_at desc nulls last, o.sn desc`;
	return {
		checkedAt: saved[0]?.checked_at.toISOString() ?? null,
		error,
		orders: saved
			.filter((row) => row.sn !== null)
			.map((row) => ({
				sn: row.sn,
				shop: row.shop,
				createdAt: row.created_at?.toISOString() ?? null,
				shipBy: row.ship_by?.toISOString() ?? null,
				lines: row.items.map(({ itemId, modelId, name, spec, qty, image }) => ({ itemId, modelId, name, spec, qty, image: procurementImage(image) })),
			})),
	};
}

async function selected(sql: Sql, p: z.infer<typeof selectionParams>) {
	await refreshPurchases(sql);
	const reads = await readAll(sql, undefined, p.shops, p.dateRange, true);
	const bad = reads.results.find((r) => !r.ok);
	if (bad) throw new Usage(`${bad.what}读取失败，停止采购以避免重复：${bad.error ?? "未知原因"}`);
	const latest = await syncMonitor(sql, p.shops, true, p.dateRange, reads.unreadSince);
	if (latest.error) throw new Usage(`Chanboss 待处理订单读取失败：${latest.error}`);
	assertProcurementAvailable(latest.orders, p.orders);
	const state = await snapshot(sql, reads);
	const expected = new Map(latest.orders.flatMap((order) => order.lines.map((line) => [`${order.sn}:${line.modelId}`, line] as const)));
	return selectPurchase(state, checkOrders(state), p.orders, p.shops, expected);
}

export async function purchasePreview(sql: Sql, p: z.infer<typeof selectionParams>) {
	const items = await selected(sql, p);
	const total = items.reduce((sum, row) => sum + (row.price ?? Number.NaN) * row.qty, 0);
	return {
		params: { ...p, items },
		display: [
			`向 1688 采购账号 ${items[0]!.account} 的购物车加入以下商品：`,
			...items.map(
				(row) =>
					`${row.title} / ${row.sku} × ${row.qty}（${row.price === null ? "单价未知" : `¥${row.price}`}；订单 ${row.lines.map((l) => `${l.sn} × ${l.qty}`).join("、")}）`,
			),
			Number.isNaN(total) ? "商品金额未知" : `预计商品金额 ¥${total.toFixed(2)}（不含运费，以 1688 为准）`,
			"加入购物车后，由你在 1688 核对并付款下单。",
		].join("\n"),
	};
}

export async function planPurchase(sql: Sql, p: z.infer<typeof purchaseParams>) {
	const items = await selected(sql, p);
	if (!samePurchase(items, p.items)) throw new Usage("订单数量、货源、价格或采购账号已变化，请重新查看采购预览");
	return [p.items.map((params) => ({ op: "加购", params }))];
}

export async function purchaseResult(sql: Sql, shops: string[], requestId: string): Promise<PurchaseResult> {
	const [r] = await sql<
		{ state: string; outcome: Outcome | null; params: z.infer<typeof purchaseParams>; created_at: Date; expires_at: Date }[]
	>`select state, outcome, params, created_at, expires_at from web_confirmations
		where tool = 'orders.purchase' and params->>'requestId' = ${requestId} order by created_at desc limit 1`;
	if (!r) return { state: "not-found", outcome: null };
	if (JSON.stringify(r.params.shops) !== JSON.stringify(shops)) throw new Usage("采购请求不在当前店铺范围");
	if (r.state === "prepared") return { state: r.expires_at <= new Date() ? "expired" : "prepared", outcome: null };
	// 读回只查此预览之后、精确规格和订单行对应的写入；核对完成后能解除页面等待，不会重新提交。
	const writes = await Promise.all(
		r.params.items.map(async (item) => {
			const [row] = await sql<(Ran & { error: string | null })[]>`select id::text, batch::text, op, display, status, error from writes
			where op = '加购' and created_at >= ${r.created_at} and params->>'offerId' = ${item.offerId} and params->>'skuId' = ${item.skuId}
			and params->'lines' = ${sql.json(item.lines)} and params->>'account' is not distinct from ${item.account ?? null}
			and params->>'qty' = ${String(item.qty)} order by id desc limit 1`;
			return row;
		}),
	);
	const ran = writes.flatMap((row) =>
		row ? [{ id: row.id, batch: row.batch, op: row.op, display: row.display, status: row.status, ...(row.error ? { why: row.error } : {}) }] : [],
	);
	const state = purchaseState(
		r.state,
		writes.map((row) => row?.status),
	);
	return { state, outcome: { ran, unknown: state !== "completed", blocked: r.outcome?.blocked ?? null } };
}
