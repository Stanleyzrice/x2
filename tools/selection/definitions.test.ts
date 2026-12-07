// 策略定义测试覆盖用户停用老品延伸、参数与步骤的数据契约，避免旧方法悄悄恢复。
import assert from "node:assert/strict";
import { test } from "node:test";
import { currentPricingTemplate, selectionRestrictions, sourceConstraints } from "../listing/index.ts";
import { loadStrategyDefinitions, researchPolicyText, selectionStrategyId, validateWorkbenchPolicy, withWorkflow, workflowStepsSchema } from "./definitions.ts";
import { researchBoundary, workbenchDefaults } from "./workbench-policy.ts";

const policyFixture = () => validateWorkbenchPolicy({ ...workbenchDefaults, constraints: sourceConstraints });

test("模型规则输入保留现行限制、执行边界和定价参数，只传当次方法说明", () => {
	const policy = policyFixture();
	const compact = researchPolicyText(policy);
	for (const phrase of [selectionRestrictions, researchBoundary, JSON.stringify(policy.constraints), JSON.stringify(currentPricingTemplate)])
		assert.ok(compact.includes(phrase));
	for (const strategy of policy.strategies) assert.ok(!compact.includes(strategy.purchaseReason));
});

test("工作台只提供现有四条与新增近期趋势流程并有完整执行步骤", async () => {
	const policy = policyFixture();
	assert.deepEqual(
		policy.strategies.map((s) => s.name),
		["竞品对标", "爆款周边", "细分需求", "组合销售", "近期趋势攀升"],
	);
	assert.equal(policy.targetShop, "cheeroutdoor");
	assert.equal(policy.marketSiteId, 1);
	for (const strategy of await loadStrategyDefinitions()) assert.ok(strategy.instructions.length > 50);
	assert.equal(selectionStrategyId.safeParse("old-product-extension").success, false);
	assert.equal(selectionStrategyId.safeParse("地垫近亲").success, false);
});

test("缺少方法或重复策略不能创建研究任务", () => {
	const policy = policyFixture();
	assert.throws(() => validateWorkbenchPolicy({ ...policy, strategies: policy.strategies.slice(1) }));
	policy.strategies[1] = policy.strategies[0]!;
	assert.throws(() => validateWorkbenchPolicy(policy), /不能重复/);
});

test("策略说明不能改变执行契约中的商品发现或销售单位类型", () => {
	const policy = policyFixture();
	policy.strategies[0]!.kind = "sales-unit";
	assert.throws(() => validateWorkbenchPolicy(policy), /策略分类与执行契约不符/);
});

test("用户研究步骤只覆盖运行配置并保留规则；拒绝空步骤、过长或超量输入", async () => {
	const definition = (await loadStrategyDefinitions())[0]!;
	const previous = structuredClone(definition);
	const customized = withWorkflow(definition, ["  先研究长柄工具的实际收纳场景  ", "核对规格后记录未知"]);
	assert.deepEqual(customized.steps, ["先研究长柄工具的实际收纳场景", "核对规格后记录未知"]);
	assert.equal(customized.isCustomized, true);
	assert.equal(customized.instructions, definition.instructions);
	assert.equal(customized.policyPath, definition.policyPath);
	assert.deepEqual(definition, previous);
	assert.equal(withWorkflow(definition, undefined).isCustomized, false);
	for (const steps of [[], [" "], ["x".repeat(1001)], Array.from({ length: 13 }, () => "读取需求")])
		assert.equal(workflowStepsSchema.safeParse(steps).success, false);
});

test("方法区分四条商品发现与一条销售单位设计，具备购买理由、证据及停止条件", () => {
	const policy = policyFixture();
	assert.equal(policy.strategies.filter((strategy) => strategy.kind === "discovery").length, 4);
	assert.equal(policy.strategies.filter((strategy) => strategy.kind === "sales-unit").length, 1);
	assert.ok(policy.methodology.deferred.some((method) => method.name.includes("成交") && method.reason.includes("归因")));
	for (const strategy of policy.strategies) {
		assert.equal(strategy.researchVersion, 1);
		assert.ok(strategy.purchaseReason.length > 20);
		assert.ok(strategy.evidenceNeeded.length >= 3);
		assert.ok(strategy.rejectWhen.length >= 3);
		assert.ok(workflowStepsSchema.safeParse(strategy.steps).success);
	}
});

test("模型接收当前方法的购买理由和证据边界，自定义步骤不能删掉这些条件", async () => {
	for (const definition of await loadStrategyDefinitions()) {
		assert.ok(definition.instructions.includes(definition.purchaseReason));
		for (const requirement of [...definition.evidenceNeeded, ...definition.rejectWhen]) assert.ok(definition.instructions.includes(requirement));
		const custom = withWorkflow(definition, ["只研究一款有明确规格的来源"]);
		assert.equal(custom.instructions, definition.instructions);
		assert.equal(custom.researchVersion, 1);
		assert.deepEqual(custom.evidenceNeeded, definition.evidenceNeeded);
	}
});

test("缺少购买理由、所需证据或淘汰条件不能发布为完整研究方法", () => {
	for (const patch of [{ purchaseReason: " " }, { evidenceNeeded: [] }, { rejectWhen: [] }]) {
		const policy = policyFixture();
		Object.assign(policy.strategies[0]!, patch);
		assert.throws(() => validateWorkbenchPolicy(policy));
	}
});

test("趋势门槛来自执行契约，自定义步骤和方法不能改变参数；小红书策略由代码注册", async () => {
	const definition = (await loadStrategyDefinitions()).find((s) => s.id === "rising-demand")!;
	assert.ok(definition);
	assert.deepEqual(definition.trend, {
		windowDays: 7,
		minPoints: 7,
		maxLagDays: 3,
		minGrowthRate: 0.03,
		minPreviousGrowthRate: 0.01,
		minRobustGrowthRate: 0.02,
		minBaselineMean: 10,
		maxQueriesPerRound: 12,
	});
	assert.deepEqual(withWorkflow(definition, ["先查毛帽"]).trend, definition.trend);
	const policy = policyFixture();
	assert.throws(() =>
		validateWorkbenchPolicy({
			...policy,
			strategies: policy.strategies.map((strategy) => (strategy.id === "rising-demand" ? { ...strategy, trend: { windowDays: 1 } } : strategy)),
		}),
	);
	assert.ok((await loadStrategyDefinitions()).some((strategy) => strategy.id === "xiaohongshu-discovery" && strategy.kind === "discovery"));
});
