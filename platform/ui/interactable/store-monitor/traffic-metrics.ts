import type { ProductTrafficReport } from "./schema.ts";

type Row = ProductTrafficReport["rows"][number];

export function divide(numerator?: number | null, denominator?: number | null) {
	return numerator == null || denominator == null || denominator <= 0 ? null : numerator / denominator;
}

export function trafficMetrics(row: Row) {
	const { ad } = row;
	return {
		impressions: row.impressions,
		clicks: row.clicks,
		ctr: divide(row.clicks, row.impressions),
		conversion: divide(row.buyers, row.visitors),
		spend: ad?.spendTwd ?? null,
		cpc: divide(ad?.spendTwd, ad?.clicks),
		costPerUnit: divide(ad?.spendTwd, ad?.units),
		roas: divide(ad?.salesTwd, ad?.spendTwd),
		roi: ad?.spendTwd && ad.salesTwd === 0 && ad.units === 0 ? -1 : null,
	};
}

export function trafficSummary(rows: Row[]) {
	let reported = 0;
	let impressions = 0;
	let clicks = 0;
	for (const row of rows) {
		if (row.impressions === null || row.clicks === null) continue;
		reported++;
		impressions += row.impressions;
		clicks += row.clicks;
	}
	const hasTotals = reported > 0 || rows.length === 0;
	return { reported, impressions: hasTotals ? impressions : null, clicks: hasTotals ? clicks : null, ctr: divide(clicks, impressions) };
}
