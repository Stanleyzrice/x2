import { z } from "zod";
import { adsSetup, campaigns, gmsItems, twMidnight } from "../../connectors/sites/shopee/marketing.ts";
import { allProducts, performance } from "../../connectors/sites/shopee/products.ts";
import { shop as identity } from "../../connectors/sites/shopee/seller.ts";
import { inAccount } from "../../platform/browser/browser.ts";
import { NeedsHuman } from "../../platform/errors.ts";
import { productTrafficReportSchema, type TrafficRange } from "../../platform/ui/interactable/store-monitor/schema.ts";
import { readCompleteList } from "./snapshot.ts";

const whole = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().nonnegative());
const count = (value: unknown) => whole.safeParse(value).data ?? null;
const taipeiDate = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
const windows = { yesterday: [1, "day"], past7days: [7, "past7days"], past30days: [30, "past30days"] } as const;
const itemId = whole.transform(String).pipe(z.string().regex(/^\d+$/));
const entry = z.object({
	type: z.string(),
	campaign: z.object({ campaign_id: itemId }),
	manual_product_ads: z.object({ item_id: itemId }).nullish(),
	report: z.unknown(),
});
const setup = z.object({ gms: z.object({ campaign_id: itemId.nullable() }) });
const gmsItem = z.object({ item_id: itemId, report: z.unknown() });
const metrics = z.object({ cost: z.unknown(), click: z.unknown(), direct_order_amount: z.unknown(), direct_gmv: z.unknown() }).partial();

type AdTotals = { spend: number | null; clicks: number | null; units: number | null; sales: number | null };
const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

export function mergeAd(previous: AdTotals | undefined, raw: unknown): AdTotals {
	const report = metrics.safeParse(raw).data;
	// Sum Shopee's integers first; advertising amounts are in 1/100000 TWD.
	const next = { spend: count(report?.cost), clicks: count(report?.click), units: count(report?.direct_order_amount), sales: count(report?.direct_gmv) };
	if (!previous) return next;
	return {
		spend: sum(previous.spend, next.spend),
		clicks: sum(previous.clicks, next.clicks),
		units: sum(previous.units, next.units),
		sales: sum(previous.sales, next.sales),
	};
}

async function collectAds(start: number, end: number) {
	const byItem = new Map<string, AdTotals>();
	const add = (id: string, report: unknown) => byItem.set(id, mergeAd(byItem.get(id), report));
	const plans = await readCompleteList(
		"虾皮广告计划",
		async (page) => {
			const { total, rows, reportFailed } = await campaigns(start, end, (page - 1) * 20);
			if (reportFailed) throw new Error("虾皮广告报表不完整");
			return { total, rows: entry.array().parse(rows) };
		},
		(row) => row.campaign.campaign_id,
	);
	const gmsIds = new Set<string>();
	for (const plan of plans) {
		if (plan.type === "product_gms") gmsIds.add(plan.campaign.campaign_id);
		else if (plan.manual_product_ads) add(plan.manual_product_ads.item_id, plan.report);
		else if (plan.type.startsWith("product_")) throw new Error("有商品广告计划无法按商品拆分，本期广告指标暂缺");
	}
	const gmsId = setup.parse(await adsSetup()).gms.campaign_id;
	if (gmsId) gmsIds.add(gmsId);
	for (const id of gmsIds) {
		const seen = new Set<string>();
		const items = new Set<string>();
		for (let cursor = ""; ; ) {
			if (seen.has(cursor)) throw new Error("虾皮自动选品广告的分页游标重复");
			seen.add(cursor);
			const { next, rows } = await gmsItems(id, start, end, cursor);
			for (const { item_id, report } of gmsItem.array().parse(rows)) {
				if (items.has(item_id)) throw new Error("虾皮自动选品广告的商品重复");
				items.add(item_id);
				add(item_id, report);
			}
			if (!next) break;
			cursor = next;
		}
	}
	return byItem;
}

const twd = (amount: number | null) => (amount === null ? null : amount / 100_000);

export async function collectProductTraffic(shop: string, shopId: string, range: TrafficRange) {
	return inAccount("shopee", shopId, async () => {
		const midnight = twMidnight();
		const [days, period] = windows[range];
		const start = midnight - days * 86_400;
		const end = midnight - 1;
		const catalog = await readCompleteList("虾皮商品目录", allProducts, (row) => row.productId);
		const products = await readCompleteList(
			"虾皮商品表现",
			(page) => performance(start, period === "day" ? midnight : end, period, page),
			(row) => row.id,
		);
		const reports = new Map(products.map((row) => [String(row.id), row]));
		let adError: string | null = null;
		const ads = await collectAds(start, end).catch((error: unknown) => {
			if (error instanceof NeedsHuman) throw error;
			adError = error instanceof z.ZodError ? "虾皮广告报表格式无法识别" : error instanceof Error ? error.message : "广告报表暂不可用";
			return null;
		});
		if ((await identity()).shopId !== shopId) throw new NeedsHuman(`虾皮当前登录的店铺与 ${shop} 不符，请切回对应店铺后再刷新`);
		return productTrafficReportSchema.parse({
			shopId,
			range,
			start: taipeiDate(start),
			end: taipeiDate(end),
			capturedAt: new Date().toISOString(),
			adError,
			rows: catalog
				.filter(({ status }) => status === 1)
				.map(({ productId, name }) => {
					const row = reports.get(productId);
					const ad = ads?.get(productId);
					return {
						id: productId,
						name: name.trim() || `商品 ${productId}`,
						impressions: count(row?.product_card_impressions),
						clicks: count(row?.product_card_clicks),
						visitors: count(row?.uv),
						buyers: count(row?.paid_buyers),
						ad: ad ? { spendTwd: twd(ad.spend), clicks: ad.clicks, units: ad.units, salesTwd: twd(ad.sales) } : null,
					};
				}),
		});
	});
}
