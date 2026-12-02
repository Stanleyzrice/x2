import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, CalendarDaysIcon, RefreshCwIcon, SearchIcon, Settings2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "../../api.ts";
import { errorOf } from "../../lib/state.ts";
import { readCache } from "../../read-cache.ts";
import { type ProductTrafficReport, productTrafficReportSchema, type TrafficRange } from "./schema.ts";
import { adviceLabels, defaultAdviceSettings, isTrafficCandidate, trafficAdvice, trafficAdviceSettings } from "./traffic-advice.ts";
import { type AdviceEditor, TrafficAdviceDialog } from "./traffic-advice-dialog.tsx";
import { trafficMetrics, trafficSummary } from "./traffic-metrics.ts";

const ranges: Record<TrafficRange, string> = { yesterday: "昨天", past7days: "近 7 个完整日", past30days: "近 30 个完整日" };
const cache = readCache<ProductTrafficReport>(5 * 60_000, 24);
const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const integer = new Intl.NumberFormat("zh-CN");
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const stamp = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Taipei", dateStyle: "short", timeStyle: "short", hourCycle: "h23" });
const count = (n: number) => integer.format(n);
const money = (n: number) => `NT$${decimal.format(n)}`;
const ratio = (n: number) => percent.format(n);
const display = (n: number | null, format: (n: number) => string) => (n === null ? "—" : format(n));

const columns = [
	{ key: "impressions", title: "曝光次数", format: count },
	{ key: "clicks", title: "点击次数", format: count },
	{ key: "ctr", title: "点击率", format: ratio },
	{ key: "conversion", title: "商品转化率", format: ratio },
	{ key: "spend", title: "广告花费", format: money },
	{ key: "cpc", title: "CPC", format: money },
	{ key: "costPerUnit", title: "每件广告成本", format: money },
	{ key: "roas", title: "ROAS", format: (n: number) => `${decimal.format(n)}×` },
	{ key: "roi", title: "利润 ROI", format: ratio },
] as const;
type SortKey = (typeof columns)[number]["key"];
type Result = { key: string; data: ProductTrafficReport | null; busy: boolean; error: string | null };

function savedAdviceSettings(key: string) {
	try {
		return trafficAdviceSettings.safeParse(JSON.parse(localStorage.getItem(key) ?? "null")).data ?? defaultAdviceSettings;
	} catch {
		return defaultAdviceSettings;
	}
}

export function ProductTraffic({ itemId }: { itemId: string }) {
	const [range, setRange] = useState<TrafficRange>("past7days");
	const [query, setQuery] = useState("");
	const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: "conversion", ascending: false });
	const [refresh, setRefresh] = useState(0);
	const [result, setResult] = useState<Result>();
	const settingsKey = `x2:traffic-advice:${itemId}`;
	const [settings, setSettings] = useState(() => savedAdviceSettings(settingsKey));
	const [editor, setEditor] = useState<AdviceEditor>();
	const [saveWarning, setSaveWarning] = useState(false);
	const [candidatesOnly, setCandidatesOnly] = useState(false);
	const key = `${itemId}:${range}`;
	useEffect(() => {
		let active = true;
		setResult((previous) => ({ key, data: previous?.key === key ? previous.data : cache.peek(key), busy: true, error: null }));
		void cache
			.read(key, async () => productTrafficReportSchema.parse(await api.act(itemId, "traffic", { range })), refresh > 0)
			.then(
				(data) => active && setResult({ key, data, busy: false, error: null }),
				(error: unknown) =>
					active && setResult((previous) => ({ key, data: previous?.key === key ? previous.data : null, busy: false, error: errorOf(error) })),
			);
		return () => {
			active = false;
		};
	}, [itemId, key, range, refresh]);
	const current = result?.key === key ? result : undefined;
	const data = current?.data;
	const busy = current?.busy ?? true;
	const summary = data ? trafficSummary(data.rows) : null;
	const queryText = query.trim().toLowerCase();
	const products = data?.rows.map((row) => {
		const profit = settings.profits[row.id] ?? null;
		return { row, profit, metrics: trafficMetrics(row), advice: trafficAdvice(row, settings.rules, profit, data.adError !== null) };
	});
	const candidateCount = products?.filter(({ advice }) => isTrafficCandidate(advice)).length ?? 0;
	const rows = products
		?.filter(({ advice, row }) => (!candidatesOnly || isTrafficCandidate(advice)) && (row.name.toLowerCase().includes(queryText) || row.id.includes(queryText)))
		.sort((a, b) => {
			const left = a.metrics[sort.key],
				right = b.metrics[sort.key];
			if (left === null) return right === null ? 0 : 1;
			if (right === null) return -1;
			return sort.ascending ? left - right : right - left;
		});

	return (
		<section className="mx-auto grid max-w-321 min-w-0 gap-4 px-4 py-5 sm:px-6 lg:px-8" aria-busy={busy}>
			<header className="space-y-1">
				<h2 className="text-3xl font-semibold tracking-tight">在售商品流量</h2>
				<p className="text-sm text-muted-foreground">商品卡数据 · 台湾时间</p>
			</header>
			<div className="flex flex-wrap items-center gap-2.5 text-sm text-muted-foreground">
				<Select<TrafficRange>
					value={range}
					onValueChange={(value) => {
						if (!value || value === range) return;
						setRefresh(0);
						setRange(value);
					}}
				>
					<SelectTrigger aria-label="统计期间">
						<CalendarDaysIcon aria-hidden="true" />
						<SelectValue>
							{ranges[range]}
							{data && ` · ${data.start.slice(5)} 至 ${data.end.slice(5)}`}
						</SelectValue>
					</SelectTrigger>
					<SelectContent>
						{(Object.keys(ranges) as TrafficRange[]).map((option) => (
							<SelectItem key={option} value={option}>
								{ranges[option]}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{data && <time dateTime={data.capturedAt}>更新于 {stamp.format(new Date(data.capturedAt))}</time>}
				<Button size="sm" disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
					<RefreshCwIcon aria-hidden="true" className={busy ? "animate-spin" : undefined} />
					{busy ? "读取中…" : "刷新数据"}
				</Button>
				<Button size="sm" variant="outline" onClick={() => setEditor("rules")}>
					<Settings2Icon aria-hidden="true" />
					推流设置
				</Button>
			</div>
			{editor && (
				<TrafficAdviceDialog
					editor={editor}
					settings={settings}
					onClose={() => setEditor(undefined)}
					onSave={(next) => {
						setSettings(next);
						setEditor(undefined);
						try {
							localStorage.setItem(settingsKey, JSON.stringify(next));
							setSaveWarning(false);
						} catch {
							setSaveWarning(true);
						}
					}}
				/>
			)}
			{saveWarning && (
				<p role="status" className="text-sm text-muted-foreground">
					浏览器存储不可用，本次修改只在当前页面生效。
				</p>
			)}
			{current?.error && (
				<p role="status" className="text-sm text-destructive">
					{data && "刷新失败，显示上次数据。"}
					{current.error}
				</p>
			)}
			{!data && busy && <Skeleton className="h-84" />}
			{data && summary && rows && (
				<>
					<div className="grid gap-3 sm:grid-cols-3">
						{[
							["曝光次数", display(summary.impressions, count)],
							["点击次数", display(summary.clicks, count)],
							["CTR 点击率", display(summary.ctr, ratio)],
						].map(([label, value]) => (
							<Card key={label} className="gap-1.5 [--card-spacing:--spacing(4)]">
								<CardHeader>
									<CardTitle className="text-sm text-muted-foreground">{label}</CardTitle>
								</CardHeader>
								<CardContent className="text-3xl font-semibold tabular-nums">{value}</CardContent>
							</Card>
						))}
					</div>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="relative w-full sm:w-82">
							<SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
							<Input
								type="search"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								placeholder="搜索商品名称或 ID"
								aria-label="搜索商品名称或 ID"
								className="pl-8"
							/>
						</div>
						<div className="flex flex-wrap items-center gap-3">
							<Button
								size="sm"
								variant={candidatesOnly ? "default" : "outline"}
								aria-pressed={candidatesOnly}
								onClick={() => setCandidatesOnly(!candidatesOnly)}
							>
								只看推流候选（{count(candidateCount)}）
							</Button>
							<p className="text-sm text-muted-foreground" title="曝光和点击均有报表数据的在售商品">
								采集覆盖 {count(summary.reported)} / {count(data.rows.length)} 款
							</p>
						</div>
					</div>
					{data.adError && (
						<p role="status" className="text-sm text-muted-foreground">
							广告数据暂不可用。{data.adError}
						</p>
					)}
					<div className="min-w-0 overflow-hidden rounded-lg border bg-card">
						<Table className="min-w-240 table-fixed" aria-label="在售商品流量与广告表现">
							<colgroup>
								<col className="w-[22%]" />
								<col span={2} className="w-[8%]" />
								<col className="w-[7%]" />
								<col className="w-[9%]" />
							</colgroup>
							<colgroup>
								<col className="w-[9%]" />
								<col className="w-[7%]" />
								<col className="w-[11%]" />
								<col className="w-[8%]" />
								<col className="w-[11%]" />
							</colgroup>
							<TableHeader className="bg-muted/45">
								<TableRow>
									<TableHead colSpan={5} scope="colgroup" className="h-9 text-center">
										商品表现
									</TableHead>
									<TableHead colSpan={5} scope="colgroup" className="h-9 border-l text-center">
										本商品广告表现
									</TableHead>
								</TableRow>
								<TableRow>
									<TableHead scope="col" className="w-50 pl-3">
										在售商品 · 推流建议
									</TableHead>
									{columns.map(({ key: column, title }) => {
										const selected = sort.key === column;
										const Icon = selected ? (sort.ascending ? ArrowUpIcon : ArrowDownIcon) : ArrowUpDownIcon;
										return (
											<TableHead
												key={column}
												scope="col"
												aria-sort={selected ? (sort.ascending ? "ascending" : "descending") : undefined}
												className={`px-1 text-right ${column === "spend" ? "border-l" : ""}`}
											>
												<Button
													size="xs"
													variant="ghost"
													className="gap-1 px-1 font-medium"
													onClick={() => setSort({ key: column, ascending: selected && !sort.ascending })}
												>
													{title}
													<Icon aria-hidden="true" className="size-3 text-muted-foreground" />
												</Button>
											</TableHead>
										);
									})}
								</TableRow>
							</TableHeader>
							<TableBody>
								{rows.map(({ row, metrics, profit, advice }) => (
									<TableRow key={row.id}>
										<TableCell className="max-w-68 py-2.5 pl-3">
											<a
												className="block truncate font-medium hover:underline"
												href={`https://shopee.tw/product/${data.shopId}/${row.id}`}
												target="_blank"
												rel="noreferrer"
												title={row.name}
											>
												{row.name}
											</a>
											<span className="text-xs text-muted-foreground tabular-nums">{row.id}</span>
											<div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
												<Badge variant={advice.status === "scale" || advice.status === "test" ? "default" : "secondary"}>{adviceLabels[advice.status]}</Badge>
												<Button
													variant="ghost"
													size="xs"
													className="h-5 px-1 text-xs text-muted-foreground"
													aria-label={`设置商品 ${row.id} 的广告前单件利润`}
													onClick={() => setEditor(row)}
												>
													{profit === null ? "填写利润" : money(profit)}
												</Button>
											</div>
											<p className="mt-0.5 whitespace-normal text-xs text-muted-foreground">{advice.reason}</p>
										</TableCell>
										{columns.map(({ key: column, format }) => (
											<TableCell key={column} className={`text-right tabular-nums ${column === "spend" ? "border-l" : ""}`}>
												{display(metrics[column], format)}
												{column === "conversion" && row.buyers !== null && row.visitors !== null && (
													<span className="block text-xs text-muted-foreground">
														{count(row.buyers)} / {count(row.visitors)} 人
													</span>
												)}
												{column === "cpc" && row.ad?.clicks != null && (
													<span className="block text-xs text-muted-foreground">广告点击 {count(row.ad.clicks)}</span>
												)}
												{column === "roi" && metrics.roi === null && !!row.ad?.spendTwd && row.ad.salesTwd !== null && (
													<span className="block text-xs text-muted-foreground">待补成本</span>
												)}
											</TableCell>
										))}
									</TableRow>
								))}
								{!rows.length && (
									<TableRow>
										<TableCell colSpan={10} className="h-20 text-center text-muted-foreground">
											{candidatesOnly ? "没有符合当前条件的推流候选" : queryText ? "没有符合搜索的商品" : "暂无在售商品"}
										</TableCell>
									</TableRow>
								)}
							</TableBody>
						</Table>
					</div>
					<div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
						<p>商品转化率 = 付款买家 ÷ 商品访客。CPC = 广告花费 ÷ 广告点击次数。</p>
						<p>每件广告成本 = 广告花费 ÷ 本商品直接归因销量。ROAS = 本商品直接归因销售额 ÷ 广告花费。</p>
						<p>— 表示缺少数据或无法计算。有归因销售的利润 ROI 暂缺对应订单的实际成本。</p>
						<p>推流候选包含达标但待核利润的商品。加预算建议使用本期归因销量与平均广告成本，执行前可复核已完成订单。</p>
					</div>
				</>
			)}
		</section>
	);
}
