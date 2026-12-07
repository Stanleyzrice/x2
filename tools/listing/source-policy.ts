import { z } from "zod";

export const sourceRulePath = "tools/listing/source-policy.ts";
export const sourcePolicySchema = z.strictObject({
	requireOnePieceSale: z.boolean(),
	requireShip48h: z.boolean(),
	maxMinQty: z.number().int().positive(),
	maxSkuCount: z.number().int().positive(),
	minSinglePriceTwd: z.number().positive(),
});
export type SourcePolicy = z.output<typeof sourcePolicySchema>;

export const sourceConstraints = Object.freeze(
	sourcePolicySchema.parse({ requireOnePieceSale: true, requireShip48h: true, maxMinQty: 1, maxSkuCount: 50, minSinglePriceTwd: 120 } satisfies SourcePolicy),
);

const restrictedProducts = ["电器", "带电池", "食品", "化妆品", "婴幼儿", "医疗"] as const;
export const selectionRestrictions = [
	`暂不选择需认证的${restrictedProducts.join("、")}商品。类目由人确定，沿用店铺允许类目。`,
	"鞋服可选，须核对供应商原始尺码及其与所选款色SKU的对应。保留原单位、体系及已有尺码表，不把尺码标签或建议体重当实测，不推算跨体系尺码。",
	"品牌与IP商品可研究，保留真实货源、织标和权利依据。买家素材省略可选品牌露出，平台要求公开或商品身份无法准确呈现时留稿确认。",
	"默认两店不同源。用户授权的单件跨店同步分别保存规格、图片、核价、起购和来源依据，源店下架另行确认。",
	"市场样本优先复用。可靠同组市场证据显示成本目标价带整体偏高时排除；整体偏低可验证是否有成本优势。市场未知保留未知，其他硬条件齐备时按成本模型继续。",
	"按完整采购价、运费、重量、卖家优惠和实售件数核价。已确认亏损的成交组合不能靠其他组合覆盖。发货门槛须落实为可执行的起购或固定套装，研究阶段只记方案。",
].join("\n");

export const assessmentPolicy = [
	"优先轻小及用途具体的商品，用尺寸、接口、尺码和使用条件判断购买理由与适配。缺关键适配或安全证据的方案不能声称差异成立。",
	"按用途、材质、规格、件数、原装附件、优惠与交期比较完整件到手价；分开配件、引流变体和整套，台湾现货及海外预购分列。",
	"保留已有不利证据。样本不足时记录未知；同类替代品已解决问题时，明确为何买家仍需要本方案。",
].join("\n");

export function sourceSupplyProblems(offer: { minQty: number | null; tags?: { onePsale: boolean; ship48h: boolean } | null }, policy: SourcePolicy): string[] {
	return [
		...(offer.minQty === null ? ["起订量未知，待补充"] : offer.minQty < 1 || offer.minQty > policy.maxMinQty ? [`起订量${offer.minQty}不符合当前要求`] : []),
		...(policy.requireOnePieceSale && !offer.tags?.onePsale ? ["缺符合要求的一件代发证据"] : []),
		...(policy.requireShip48h && !offer.tags?.ship48h ? ["缺48小时发货证据"] : []),
	];
}

export function sourceSkuLimitProblem(count: number, policy: SourcePolicy) {
	return count > policy.maxSkuCount ? `来源规格${count}个，超过当前上限` : null;
}
