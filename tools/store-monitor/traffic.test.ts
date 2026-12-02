import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultAdviceSettings, isTrafficCandidate, trafficAdvice } from "../../platform/ui/interactable/store-monitor/traffic-advice.ts";
import { trafficMetrics, trafficSummary } from "../../platform/ui/interactable/store-monitor/traffic-metrics.ts";
import { mergeAd } from "./traffic.ts";

test("自动选品和单品广告合并本商品指标，不使用跨商品归因", () => {
	const first = mergeAd(undefined, { cost: 1_000_000, click: 4, direct_order_amount: 2, direct_gmv: 19_900_000, broad_gmv: 39_800_000 });
	assert.deepEqual(mergeAd(first, { cost: "500000", click: 1, direct_order_amount: 0, direct_gmv: 0 }), {
		spend: 1_500_000,
		clicks: 5,
		units: 2,
		sales: 19_900_000,
	});
	assert.deepEqual(mergeAd(first, { cost: 500_000, click: 1, direct_gmv: 0 }), {
		spend: 1_500_000,
		clicks: 5,
		units: null,
		sales: 19_900_000,
	});
});

const product = { id: "53462713192", name: "地垫", impressions: 100, clicks: 10, visitors: 20, buyers: 2 };

test("CPC、每件成本和 ROAS 使用广告口径，利润未知留空", () => {
	assert.deepEqual(trafficMetrics({ ...product, ad: { spendTwd: 30, clicks: 3, units: 2, salesTwd: 120 } }), {
		impressions: 100,
		clicks: 10,
		ctr: 0.1,
		conversion: 0.1,
		spend: 30,
		cpc: 10,
		costPerUnit: 15,
		roas: 4,
		roi: null,
	});
	const zero = trafficMetrics({ ...product, ad: { spendTwd: 3, clicks: 0, units: 0, salesTwd: 0 } });
	assert.equal(zero.cpc, null);
	assert.equal(zero.costPerUnit, null);
	assert.equal(zero.roas, 0);
	assert.equal(zero.roi, -1);
});

test("总点击率只使用曝光和点击同时可得的商品，区分零和缺值", () => {
	assert.deepEqual(
		trafficSummary([
			{ ...product, ad: null },
			{ ...product, impressions: 200, clicks: null, ad: null },
		]),
		{
			reported: 1,
			impressions: 100,
			clicks: 10,
			ctr: 0.1,
		},
	);
	assert.deepEqual(trafficSummary([{ ...product, impressions: 0, clicks: 0, ad: null }]), { reported: 1, impressions: 0, clicks: 0, ctr: null });
});

test("推流候选需要足够访客、付款买家和转化率，利润待核单独显示", () => {
	const { rules } = defaultAdviceSettings;
	const row = { ...product, visitors: 100, buyers: 3, ad: null };
	assert.equal(trafficAdvice({ ...row, visitors: 4, buyers: 0 }, rules, null, false).status, "sample");
	assert.equal(trafficAdvice({ ...row, buyers: null }, rules, null, false).status, "missing");
	assert.equal(trafficAdvice({ ...row, visitors: 500 }, rules, 40, false).status, "hold");
	assert.equal(trafficAdvice(row, { ...rules, buyers: 4 }, 40, false).status, "sample");
	const pending = trafficAdvice(row, rules, null, false);
	assert.equal(pending.status, "profit");
	assert.equal(isTrafficCandidate(pending), true);
	assert.equal(trafficAdvice(row, rules, 40, false).status, "test");
	assert.equal(trafficAdvice({ ...row, buyers: 29 }, { ...rules, conversion: 29 }, 40, false).status, "test");
	assert.equal(trafficAdvice(row, rules, 40, true).status, "missing");
});

test("加预算需要归因销量达标且单件广告成本严格低于利润", () => {
	const { rules } = defaultAdviceSettings;
	const ad = { spendTwd: 120, clicks: 10, units: 3, salesTwd: 300 };
	const row = { ...product, visitors: 100, buyers: 5, ad };
	assert.equal(trafficAdvice(row, rules, 40, false).status, "hold");
	assert.equal(trafficAdvice(row, rules, 41, false).status, "scale");
	assert.equal(trafficAdvice({ ...row, ad: { ...ad, spendTwd: 5, units: 1 } }, rules, 41, false).status, "sample");
	assert.equal(trafficAdvice({ ...row, ad: { ...ad, units: 0 } }, rules, 41, false).status, "sample");
	assert.equal(trafficAdvice({ ...row, ad: { ...ad, spendTwd: null } }, rules, 41, false).status, "missing");
});
