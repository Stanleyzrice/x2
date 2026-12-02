import { ImageOffIcon, LoaderCircleIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SourceListingPreview } from "../../../web/listing-source.ts";
import { DetailsContent } from "./details-content.tsx";
import type { SourcePreparation } from "./source-types.ts";

const twd = new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", currencyDisplay: "code", maximumFractionDigits: 0 });

export function SourceListingPreviewDialog({
	open,
	shop,
	preparation,
	busy,
	blocked,
	error,
	close,
	edit,
	publish,
}: {
	open: boolean;
	shop: string;
	preparation: SourcePreparation;
	busy: boolean;
	blocked: boolean;
	error: string | null;
	close: () => void;
	edit: (sourceId: string) => void;
	publish: (sourceId: string, hash: string) => void;
}) {
	const [active, setActive] = useState<string>();
	const preview = preparation.previews.find((entry) => entry.sourceId === active) ?? preparation.previews[0];
	const source = preparation.items.find((entry) => entry.id === preview?.sourceId);
	const hash = preview?.publicationHash;
	return (
		<Dialog open={open} onOpenChange={(open) => !open && !busy && close()}>
			<DialogContent className="grid max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-5xl" showCloseButton={!busy}>
				<DialogHeader className="px-5 py-4 pr-12">
					<DialogTitle>Shopee（虾皮）上架预览</DialogTitle>
					<DialogDescription>
						{shop} · {preparation.previews.length} 件转换结果
					</DialogDescription>
				</DialogHeader>
				<div className="min-h-0 overflow-y-auto border-y bg-muted/20 p-4 sm:p-5">
					{preparation.previews.length > 1 && (
						<label className="mb-4 flex items-center gap-3 font-medium">
							<span className="shrink-0">商品</span>
							<select
								className="min-w-0 flex-1 rounded-lg border bg-background p-2"
								value={preview?.sourceId}
								onChange={(e) => setActive(e.target.value)}
								disabled={busy}
							>
								{preparation.previews.map((entry) => (
									<option key={entry.sourceId} value={entry.sourceId}>
										{entry.title}
									</option>
								))}
							</select>
						</label>
					)}
					{preview && <ProductPreview key={preview.sourceId} product={preview} />}
					{Boolean(source?.problems.length || source?.errors.length) && (
						<section className="mt-4 rounded-xl border bg-background p-4">
							<h3 className="font-semibold">上架前待补充</h3>
							<ul className="mt-2 list-disc space-y-1 pl-4 text-muted-foreground">
								{[...new Set([...(source?.errors ?? []), ...(source?.problems ?? [])])].map((issue) => (
									<li key={issue}>{issue}</li>
								))}
							</ul>
						</section>
					)}
					{error && (
						<p role="alert" className="mt-4 rounded-lg border bg-background p-3 text-destructive">
							{error}
						</p>
					)}
				</div>
				<DialogFooter className="m-0 items-center px-5 py-4 sm:justify-between">
					<span className="text-xs text-muted-foreground">{hash ? "确认上架将提交当前预览的商品资料" : "补齐资料并重新转换后可上架"}</span>
					<div className="flex flex-wrap justify-end gap-2">
						<Button variant="outline" disabled={busy} onClick={close}>
							返回备选区
						</Button>
						{source && !source.productId && (
							<Button variant="outline" disabled={busy} onClick={() => edit(source.id)}>
								修改上架资料
							</Button>
						)}
						<Button disabled={busy || blocked || !hash} onClick={() => preview && hash && publish(preview.sourceId, hash)}>
							{busy && <LoaderCircleIcon className="animate-spin" />}
							{busy ? "正在上架…" : "确认上架这件商品"}
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function ProductPreview({ product }: { product: SourceListingPreview }) {
	const [image, setImage] = useState(product.images[0]);
	const [selected, setSelected] = useState<Record<number, number>>({});
	const [failedImage, setFailedImage] = useState<string>();
	const prices = product.variants.flatMap(({ priceTwd }) => (priceTwd === null ? [] : [priceTwd]));
	const min = Math.min(...prices);
	const max = Math.max(...prices);
	const matches = product.variants.filter((variant) => Object.entries(selected).every(([tier, option]) => variant.options[Number(tier)] === option));
	const model = matches.length === 1 ? matches[0] : undefined;
	const price =
		model?.priceTwd != null
			? twd.format(model.priceTwd)
			: prices.length
				? min === max
					? twd.format(min)
					: `${twd.format(min)} – ${twd.format(max)}`
				: "售价待核";
	return (
		<div className="space-y-4">
			<div className="grid gap-5 rounded-xl border bg-background p-4 sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] sm:p-5">
				<div className="min-w-0 space-y-2">
					<div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl border bg-muted/30">
						{image && image !== failedImage ? (
							<img
								src={image}
								alt={product.title}
								className="h-full w-full object-contain"
								referrerPolicy="no-referrer"
								onError={() => setFailedImage(image)}
							/>
						) : (
							<div className="space-y-2 text-center text-muted-foreground">
								<ImageOffIcon className="mx-auto size-6" />
								<p>{image ? "图片暂时无法加载" : "图片待补充"}</p>
							</div>
						)}
					</div>
					<fieldset className="flex min-w-0 gap-2 overflow-x-auto" aria-label="商品图片">
						{[...new Set(product.images)].map((url, i) => (
							<button
								type="button"
								key={url}
								onClick={() => setImage(url)}
								aria-label={`查看第 ${i + 1} 张商品图`}
								aria-pressed={image === url}
								className="size-14 shrink-0 overflow-hidden rounded-lg border bg-background focus-visible:outline-primary aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary"
							>
								<img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-contain" />
							</button>
						))}
					</fieldset>
					{product.usesSourceImages && product.images.length > 0 && <p className="text-xs text-muted-foreground">货源图参考，待导入正式上架图片</p>}
				</div>
				<div className="min-w-0 space-y-4">
					<div className="space-y-2">
						{product.category && <p className="text-xs text-muted-foreground">{product.category}</p>}
						<h3 className="break-words text-lg font-semibold leading-snug">{product.title || "商品标题待补充"}</h3>
						<Badge variant={product.publicationHash ? "secondary" : "outline"}>{product.publicationHash ? "可提交上架" : "草稿预览"}</Badge>
					</div>
					<p className="rounded-lg bg-muted px-3 py-2 text-xl font-semibold tabular-nums" aria-live="polite">
						{price}
					</p>
					{product.tiers.map(
						(tier, i) =>
							tier.name && (
								<fieldset key={tier.name} className="min-w-0 space-y-2">
									<legend className="font-medium">{tier.name}</legend>
									<div className="flex flex-wrap gap-2">
										{tier.options.map((opt, j) => (
											<Button
												key={opt.name}
												type="button"
												variant={selected[i] === j ? "default" : "outline"}
												size="sm"
												aria-pressed={selected[i] === j}
												onClick={() => {
													setSelected((before) => ({ ...before, [i]: j }));
													if (opt.image) setImage(opt.image);
												}}
											>
												{opt.name}
											</Button>
										))}
									</div>
								</fieldset>
							),
					)}
					<div className="space-y-1 border-t pt-3 text-sm">
						{product.variants.length > 0 && (
							<p aria-live="polite">{matches.length === 0 ? "此规格组合未提供" : model?.stock != null ? `库存 ${model.stock} 件` : "选择规格查看库存"}</p>
						)}
						{product.minPurchase != null && <p>最低购买 {product.minPurchase} 件</p>}
						{product.daysToShip != null && (
							<p>
								{product.preOrder ? "较长备货 · " : ""}备货 {product.daysToShip} 天
							</p>
						)}
						{product.channels.map((channel) => (
							<p key={channel.name}>
								{channel.name} · {twd.format(channel.priceTwd)}
							</p>
						))}
					</div>
				</div>
			</div>
			{(product.description.length > 0 || product.sizeChart) && (
				<section className="space-y-4 rounded-xl border bg-background p-4 sm:p-5">
					{product.usesSourceDetailImages && <p className="text-xs text-muted-foreground">含货源详情图，待导入正式上架图片</p>}
					<DetailsContent
						product={{
							description: {
								blocks: product.description.map(({ type, value }) => (type === "text" ? { type, text: value } : { type, src: value })),
								error: null,
							},
							sizeChartImage: product.sizeChart,
						}}
						reading={false}
						detailImageLoading="eager"
					/>
				</section>
			)}
		</div>
	);
}
