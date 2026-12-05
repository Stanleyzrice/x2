import { ArrowUpRightIcon, BellIcon, PackageIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { useLightbox } from "@/components/lightbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorOf } from "@/lib/state";
import type { PendingOrder, PendingOrders } from "../../../web/procurement.ts";
import { api, type Item as PageItem } from "../../api.ts";
import { BrowserConnection } from "../../browser-connection.tsx";
import type { Props } from "./schema.ts";
import { summarizeOrders } from "./sync.ts";

const time = (value: string | null) => (value ? new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "未知");

export function View({ props, item }: { props: Props; item: PageItem }) {
	return <Procurement key={item.id} props={props} item={item} />;
}

function Procurement({ props, item }: { props: Props; item: PageItem }) {
	const [dateRange, setDateRange] = useState({ from: "", to: "" });
	const [data, setData] = useState<PendingOrders | null>(null);
	const [account, setAccount] = useState<string | null>(null);
	const [connecting, setConnecting] = useState(false);
	const [syncing, setSyncing] = useState(false);
	const [syncError, setSyncError] = useState<string | null>(null);
	const validRange = Boolean(dateRange.from && dateRange.to && dateRange.from <= dateRange.to);
	const error = syncError ?? data?.error;
	const changeDate = (field: "from" | "to", value: string) => {
		setDateRange({ ...dateRange, [field]: value });
		setData(null);
		setSyncError(null);
	};
	const read = async () => {
		if (!validRange || !account || syncing || connecting) return;
		setSyncing(true);
		setSyncError(null);
		try {
			setData(await api.readProcurement(item.id, dateRange, account));
		} catch (e) {
			setSyncError(errorOf(e));
		} finally {
			setSyncing(false);
		}
	};
	return (
		<div className="mx-auto w-full max-w-6xl space-y-6 p-5 md:p-8">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div className="space-y-2">
					<p className="flex items-center gap-2 text-xs text-muted-foreground">
						<BellIcon className="size-4" /> CHANBOSS ORDERS
					</p>
					<h2 className="text-2xl font-semibold">订单采购</h2>
					<p className="text-sm text-muted-foreground">{props.shops.join("、")} · 按下单日期采集 Chanboss 待处理订单。</p>
				</div>
			</header>
			<div className="flex flex-wrap items-end gap-3">
				<div className="space-y-1.5">
					<Label htmlFor={`order-from-${item.id}`}>下单起始日</Label>
					<Input
						id={`order-from-${item.id}`}
						type="date"
						className="w-44"
						disabled={syncing || connecting}
						value={dateRange.from}
						onChange={(e) => changeDate("from", e.target.value)}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor={`order-to-${item.id}`}>下单截止日</Label>
					<Input
						id={`order-to-${item.id}`}
						type="date"
						className="w-44"
						disabled={syncing || connecting}
						value={dateRange.to}
						min={dateRange.from || undefined}
						onChange={(e) => changeDate("to", e.target.value)}
					/>
				</div>
				<Button variant="outline" disabled={!account || !validRange || syncing || connecting} onClick={() => void read()}>
					<RefreshCwIcon />
					{syncing ? "正在读取订单…" : "开始采集"}
				</Button>
				{dateRange.from && dateRange.to && !validRange && (
					<span role="alert" className="text-sm text-destructive">
						截止日不能早于起始日
					</span>
				)}
			</div>
			<div className="flex flex-wrap items-center gap-3 text-sm">
				{data?.checkedAt && <Badge variant="secondary">待处理订单 {data.orders.length}</Badge>}
				<span className="text-muted-foreground">Chanboss 最近读取：{data?.checkedAt ? time(data.checkedAt) : "尚未读取"}</span>
				{data?.checkedAt && (
					<span className="text-xs text-muted-foreground">
						下单日期 {dateRange.from} 至 {dateRange.to}（UTC+8）
					</span>
				)}
				<a
					className="ml-auto inline-flex items-center gap-1 underline underline-offset-4"
					href="https://c.chanboss.com/order/orderList"
					target="_blank"
					rel="noreferrer"
				>
					打开 Chanboss 订单
					<ArrowUpRightIcon className="size-4" />
				</a>
			</div>
			<div className="grid gap-3 md:grid-cols-2">
				<Card>
					<CardContent className="space-y-3 p-4">
						<h3 className="text-sm font-medium">Chanboss 账号授权</h3>
						<BrowserConnection
							site="chanboss"
							disabled={syncing}
							onCheckingChange={(checking) => {
								setConnecting(checking);
								if (checking) {
									setAccount(null);
									setData(null);
									setSyncError(null);
								}
							}}
							onConnected={(identity) => setAccount(identity.id)}
						/>
					</CardContent>
				</Card>
			</div>
			{error && (
				<p role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive">
					{error}
				</p>
			)}
			<Card className="overflow-hidden">
				<CardContent className="p-0">
					<div className="flex flex-wrap items-center gap-3 border-b p-4">
						<h3 className="text-sm font-medium">按 SKU（商品规格）汇总</h3>
					</div>
					{syncing && !data ? (
						<Skeleton className="m-4 h-48" />
					) : data?.orders.length ? (
						<SkuDemandTable orders={data.orders} stale={Boolean(error)} />
					) : (
						<p className="p-12 text-center text-sm text-muted-foreground">
							{error
								? "采集未完成，请查看读取错误后重试。"
								: data?.checkedAt
									? "所选日期内没有待处理订单。"
									: account
										? "选择下单起始日和截止日后，点击「开始采集」。"
										: "授权 Chanboss 后，选择下单日期并开始采集。"}
						</p>
					)}
				</CardContent>
			</Card>
		</div>
	);
}

function SkuDemandTable({ orders, stale }: { orders: PendingOrder[]; stale: boolean }) {
	const [detailSn, setDetailSn] = useState<string | null>(null);
	const detail = orders.find((order) => order.sn === detailSn);
	const rows = summarizeOrders(orders);
	const showOrder = ([sn, qty]: [string, number]) => (
		<div key={sn} className="mt-2 flex items-center gap-2">
			<button type="button" className="underline underline-offset-2" onClick={() => setDetailSn(sn)}>
				{sn}
			</button>
			<span>× {qty}</span>
		</div>
	);
	return (
		<div className="space-y-3 p-4">
			<p className="text-sm">
				{stale && "上次成功读取的快照 · "}
				{rows.length} 个规格，订单需求 {rows.reduce((sum, row) => sum + row.qty, 0)} 件。
			</p>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>商品规格</TableHead>
						<TableHead className="text-right">需求件数</TableHead>
						<TableHead>来源订单</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((row) => {
						const sources = [...row.orders];
						return (
							<TableRow key={row.key}>
								<TableCell className="min-w-56 max-w-md whitespace-normal align-top">
									<ProductLine image={row.image} name={row.name} spec={row.spec} />
								</TableCell>
								<TableCell className="text-right align-top tabular-nums">{row.qty}</TableCell>
								<TableCell className="align-top text-xs">
									{sources.slice(0, 2).map(showOrder)}
									{sources.length > 2 && (
										<details>
											<summary className="cursor-pointer">另有 {sources.length - 2} 张订单</summary>
											{sources.slice(2).map(showOrder)}
										</details>
									)}
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
			<Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetailSn(null)}>
				<DialogContent className="max-h-[85vh] overflow-auto">
					<DialogHeader>
						<DialogTitle>来源订单 {detail?.sn}</DialogTitle>
						<DialogDescription>
							{detail?.shop} · 下单 {time(detail?.createdAt ?? null)} · 出货期限 {time(detail?.shipBy ?? null)}
						</DialogDescription>
					</DialogHeader>
					{detail &&
						summarizeOrders([detail]).map(({ key, image, name, spec, qty }) => <ProductLine key={key} image={image} name={name} spec={spec} qty={qty} />)}
				</DialogContent>
			</Dialog>
		</div>
	);
}

function ProductLine({ image, name, spec, qty }: { image: string | null; name: string; spec: string; qty?: number }) {
	return (
		<div className="flex items-start gap-3">
			<ProductPicture key={image ?? "missing"} image={image} name={name} spec={spec} />
			<div className="min-w-0">
				<p className="break-words font-medium leading-5">{name || "未命名商品"}</p>
				<p className="break-words text-xs text-muted-foreground">
					{spec || "单规格"}
					{qty !== undefined ? ` · 数量 × ${qty}` : ""}
				</p>
			</div>
		</div>
	);
}

function ProductPicture({ image, name, spec }: { image: string | null; name: string; spec: string }) {
	const [failed, setFailed] = useState(false);
	const alt = [name, spec].filter(Boolean).join(" · ") || "订单商品";
	const lightbox = useLightbox(image ? [{ src: image, alt }] : []);
	return (
		<>
			{image && !failed ? (
				<button
					type="button"
					className="size-16 shrink-0 overflow-hidden rounded-lg border bg-muted/30 focus-visible:outline-2 focus-visible:outline-ring"
					aria-label={`查看商品图片：${alt}`}
					onClick={() => lightbox.open(0)}
				>
					<img src={image} alt={alt} loading="lazy" referrerPolicy="no-referrer" className="size-full object-contain" onError={() => setFailed(true)} />
				</button>
			) : (
				<div className="flex size-16 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border bg-muted/30 text-muted-foreground">
					<PackageIcon className="size-5" />
					<span className="text-[10px]">{failed ? "图片加载失败" : "暂无图片"}</span>
				</div>
			)}
			{lightbox.lightbox}
		</>
	);
}
