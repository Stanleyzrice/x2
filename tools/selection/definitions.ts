import { z } from "zod";
import type { Sql } from "../../platform/db/index.ts";
import { Usage } from "../../platform/errors.ts";
import type { HermesModel } from "../../platform/ui/hermes-schema.ts";
import { socialDiscoveryStrategy, strategyIds } from "../../platform/ui/interactable/selection/types.ts";
import {
	assessmentPolicy,
	currentPricingTemplate,
	selectionRestrictions,
	sourceConstraints,
	sourcePolicySchema,
	type TemplateParams,
	templateParams,
} from "../listing/index.ts";
import { strategyExecution, trendPolicySchema } from "./strategy-execution.ts";
import { researchBoundary, strategyNotes, workbenchDefaults, workbenchPolicyPath } from "./workbench-policy.ts";

export const selectionStrategyId = z.enum(strategyIds);
export const workflowStepsSchema = z.array(z.string().trim().min(1).max(1000)).min(1).max(12);
const configuredStrategies = strategyIds.filter((id) => id !== socialDiscoveryStrategy);
const strategySchema = z
	.strictObject({
		id: selectionStrategyId,
		name: z.string().trim().min(1),
		description: z.string().trim().min(1),
		kind: z.enum(["discovery", "sales-unit"]),
		purchaseReason: z.string().trim().min(1),
		evidenceNeeded: z.array(z.string().trim().min(1)).min(1),
		rejectWhen: z.array(z.string().trim().min(1)).min(1),
		researchVersion: z.literal(1),
		steps: workflowStepsSchema,
	})
	.refine((strategy) => strategy.kind === strategyExecution[strategy.id].kind, { path: ["kind"], message: "策略分类与执行契约不符" });

const socialDefinition = {
	id: socialDiscoveryStrategy,
	name: "小红书选品发现",
	description: "从近期讨论台湾虾皮具体商品的笔记寻找选题，逐品核实台湾近期购买后再查货源。",
	kind: strategyExecution[socialDiscoveryStrategy].kind,
	purchaseReason: "从原帖里的具体商品或使用场景发现可面向台湾买家的商品。",
	evidenceNeeded: ["可定位到原帖正文或图片的台湾站与商品场景依据。", "候选本身在台湾站有带日期的近期购买样本。"],
	rejectWhen: ["找不到近期原帖、无法绑定使用场景，或者没有匹配该商品的近期购买证据。"],
	researchVersion: 1,
	steps: ["搜索近 30 天的台湾虾皮笔记。", "绑定原帖，提取直接商品或从明确场景延伸一次。", "逐品验证台湾近期购买、货源与成本，保存合格备选。"],
} satisfies z.output<typeof strategySchema>;
export const workbenchPolicySchema = z.strictObject({
	targetShop: z.string().trim().min(1),
	marketSiteId: z.number().int().positive(),
	methodology: z.strictObject({
		summary: z.string().trim().min(1),
		commonChecks: z.array(z.string().trim().min(1)).min(1),
		evidenceRules: z.array(z.string().trim().min(1)).min(1),
		deferred: z.array(z.strictObject({ name: z.string().trim().min(1), reason: z.string().trim().min(1) })),
	}),
	constraints: sourcePolicySchema,
	strategies: z.array(strategySchema).length(configuredStrategies.length),
});
export type WorkbenchPolicy = z.output<typeof workbenchPolicySchema>;
export type StrategyDefinition = z.output<typeof strategySchema> & { policyPath: string; instructions: string; isCustomized: boolean; trend?: TrendParameters };
export type TrendParameters = z.output<typeof trendPolicySchema>;
export type SelectionRunConfig = {
	shop: string;
	strategy: Pick<StrategyDefinition, "id" | "name" | "description" | "steps" | "policyPath" | "instructions"> &
		Partial<Pick<StrategyDefinition, "researchVersion" | "trend">>;
	limit: number;
	brief: string;
	policyText: string;
	assessmentPolicy?: string;
	pricingTemplate: TemplateParams;
	constraints: WorkbenchPolicy["constraints"];
	allowedCategories: string[] | null;
	marketSiteId?: number;
	sellerDiscountTwd: number | null;
	existingOfferIds: string[];
	agent?: { model: string; reasoningEffort: string };
	deepSeekModel?: HermesModel;
};

export function withWorkflow(definition: StrategyDefinition, steps: unknown): StrategyDefinition {
	return steps === undefined ? definition : { ...definition, steps: workflowStepsSchema.parse(steps), isCustomized: true };
}

export function validateWorkbenchPolicy(input: unknown) {
	const policy = workbenchPolicySchema.parse(input);
	const ids = new Set(policy.strategies.map((s) => s.id));
	if (ids.size !== configuredStrategies.length || configuredStrategies.some((id) => !ids.has(id)))
		throw new Usage("每个已登记的策略必须各有一个定义，不能重复");
	return policy;
}

export function researchPolicyText({ methodology, constraints }: WorkbenchPolicy): string {
	return [
		selectionRestrictions,
		`供货与单卖参数：${JSON.stringify(constraints)}`,
		methodology.summary,
		`共用检查：\n${methodology.commonChecks.map((check) => `- ${check}`).join("\n")}`,
		`证据口径：\n${methodology.evidenceRules.map((rule) => `- ${rule}`).join("\n")}`,
		researchBoundary,
		`当前定价输入：${JSON.stringify(currentPricingTemplate)}。金额与可行价格由 listing.calculator-preview 计算。`,
	].join("\n\n");
}

export function loadSelectionPolicy() {
	const policy = validateWorkbenchPolicy({ ...workbenchDefaults, constraints: sourceConstraints });
	return { ...policy, targetShop: process.env.X2_DEFAULT_SHOP?.trim() || policy.targetShop };
}

export async function loadStrategyDefinitions(sql?: Sql, shop?: string): Promise<StrategyDefinition[]> {
	const policy = loadSelectionPolicy();
	const saved =
		sql && shop ? await sql<{ strategy_id: string; steps: unknown }[]>`select strategy_id, steps from selection_workflows where shop = ${shop}` : [];
	return [...policy.strategies, socialDefinition].map((s) => {
		const execution = strategyExecution[s.id];
		return withWorkflow(
			{
				...s,
				...(execution.market === "trend" ? { trend: trendPolicySchema.parse(execution.trend) } : {}),
				policyPath: workbenchPolicyPath,
				instructions: [
					s.id === socialDiscoveryStrategy ? s.description : strategyNotes[s.id],
					`购买理由：${s.purchaseReason}`,
					`所需证据：\n${s.evidenceNeeded.map((requirement) => `- ${requirement}`).join("\n")}`,
					`排除或停止条件：\n${s.rejectWhen.map((condition) => `- ${condition}`).join("\n")}`,
				].join("\n\n"),
				isCustomized: false,
			},
			saved.find((row) => row.strategy_id === s.id)?.steps,
		);
	});
}

export async function saveWorkflow(sql: Sql, input: { shop: string; strategyId: string; steps?: string[] }): Promise<StrategyDefinition> {
	const policy = loadSelectionPolicy();
	if (input.shop !== policy.targetShop) throw new Usage(`当前新增选品目标是「${policy.targetShop}」`);
	const definition = (await loadStrategyDefinitions()).find((strategy) => strategy.id === input.strategyId);
	if (!definition) throw new Usage("请选择当前研究方法");
	if (input.steps === undefined) await sql`delete from selection_workflows where shop = ${input.shop} and strategy_id = ${input.strategyId}`;
	else {
		const steps = workflowStepsSchema.parse(input.steps);
		await sql`insert into selection_workflows (shop,strategy_id,steps) values (${input.shop},${input.strategyId},${sql.json(steps)})
			on conflict (shop,strategy_id) do update set steps=excluded.steps,updated_at=now()`;
	}
	return withWorkflow(definition, input.steps);
}

export async function loadRunConfig(sql: Sql, input: { shop: string; strategyId: string; limit: number; brief: string }): Promise<SelectionRunConfig> {
	const policy = loadSelectionPolicy();
	if (input.shop !== policy.targetShop) throw new Usage(`当前新增选品目标是「${policy.targetShop}」`);
	const definition = (await loadStrategyDefinitions(sql, input.shop)).find((s) => s.id === input.strategyId);
	if (!definition) throw new Usage("请选择当前选品研究流程；本店成交延伸尚未启用");
	const [settings] = await sql<{ categories: unknown; pricing_template: unknown }[]>`
		select categories, pricing_template from shop_settings where shop = ${input.shop}`;
	if (!settings) throw new Usage(`没有「${input.shop}」这家店`);
	const template = currentPricingTemplate;
	if (settings.pricing_template) {
		const stored = templateParams.parse(settings.pricing_template);
		if (Object.keys(template).some((key) => template[key as keyof typeof template] !== stored[key as keyof typeof stored]))
			throw new Usage("店铺定价输入与当前规则不一致，请先核对定价模板");
	}
	const sources = await sql<{ offer_id: string }[]>`select distinct offer_id from listings where not cancelled`;
	return {
		...input,
		marketSiteId: definition.id === socialDiscoveryStrategy ? 1 : policy.marketSiteId,
		strategy: definition,
		policyText: researchPolicyText(policy),
		assessmentPolicy,
		pricingTemplate: template,
		constraints: policy.constraints,
		allowedCategories: Array.isArray(settings.categories) && settings.categories.length ? settings.categories.map(String) : null,
		sellerDiscountTwd: null,
		existingOfferIds: sources.map((row) => row.offer_id),
	};
}
