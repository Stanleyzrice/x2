import { z } from "zod";
import type { ProductTrafficReport } from "./schema.ts";
import { divide } from "./traffic-metrics.ts";

const minimumCount = z.number().int().positive();
export const trafficAdviceSettings = z.object({
	rules: z.object({ visitors: minimumCount, buyers: minimumCount, conversion: z.number().min(0).max(100), adUnits: minimumCount }),
	profits: z.record(z.string().regex(/^\d+$/), z.number().nullable()),
});
export type TrafficAdviceSettings = z.infer<typeof trafficAdviceSettings>;
export const defaultAdviceSettings: TrafficAdviceSettings = { rules: { visitors: 30, buyers: 3, conversion: 2, adUnits: 3 }, profits: {} };

export const adviceLabels = {
	scale: "可考虑加预算",
	test: "可小额试投",
	profit: "待核利润",
	sample: "样本不足",
	hold: "暂不加投",
	missing: "数据不足",
} as const;
type AdviceStatus = keyof typeof adviceLabels;
type Advice = { status: AdviceStatus; reason: string };
type Row = ProductTrafficReport["rows"][number];

export const isTrafficCandidate = ({ status }: Advice) => status === "scale" || status === "test" || status === "profit";

export function trafficAdvice({ visitors, buyers, ad }: Row, rules: TrafficAdviceSettings["rules"], profit: number | null, adsUnavailable: boolean): Advice {
	const cost = divide(ad?.spendTwd, ad?.units);
	if (profit !== null && (profit <= 0 || (cost !== null && cost >= profit))) {
		return { status: "hold", reason: profit <= 0 ? "广告前单件利润不为正" : "每件广告成本已达到或超过单件利润" };
	}
	if (visitors === null || buyers === null) return { status: "missing", reason: "缺商品访客或付款人数" };
	if (visitors < rules.visitors) return { status: "sample", reason: `商品访客 ${visitors} / ${rules.visitors} 人` };
	if (buyers * 10_000 < Math.round(rules.conversion * 100) * visitors) return { status: "hold", reason: `付款转化率低于 ${rules.conversion}%` };
	if (buyers < rules.buyers) return { status: "sample", reason: `付款买家 ${buyers} / ${rules.buyers} 人` };
	if (adsUnavailable || ad?.spendTwd === null || ad?.units === null) return { status: "missing", reason: "缺广告花费或本商品归因销量" };
	if (profit === null) return { status: "profit", reason: "转化达标，补广告前单件利润" };
	if (!ad?.spendTwd) return { status: "test", reason: "转化达标且有利润空间" };
	if (ad.units < rules.adUnits) return { status: "sample", reason: `广告归因销量 ${ad.units} / ${rules.adUnits} 件` };
	return { status: "scale", reason: "归因销量达标，每件广告成本低于单件利润" };
}
