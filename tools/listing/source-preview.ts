import { productImageUrl } from "../../connectors/sites/shopee/products.ts";
import type { SourceListingPreview } from "../../platform/web/listing-source.ts";
import type { Settings } from "./pricing.ts";
import { CHANNEL_NAMES, MAX_DETAIL, MAX_MAIN, usedPics } from "./product.ts";
import { purchaseLimitOf } from "./purchase-limit.ts";
import { productOf } from "./ready.ts";
import type { ListingRow } from "./row.ts";
import type { SourceProduct } from "./source-data.ts";
import { specsOf } from "./variants.ts";

const urls = (ids: string[]) => ids.map(productImageUrl).filter((url) => url !== null);

export function sourceListingPreview(
	sourceId: string,
	source: SourceProduct,
	row: ListingRow | undefined,
	settings: Settings,
	publicationHash: string | null,
): SourceListingPreview {
	const info = row && productOf(row, settings).info;
	const removed = new Set(row?.removed_images ?? []);
	const savedImages = row ? usedPics(row.images, "main", removed).map(({ pic }) => pic.imageId!) : [];
	const specs = specsOf(row?.variants);
	const detailText = row?.source_fields?.description ?? row?.description ?? source.description.text;
	const savedDetail = new Map((row ? usedPics(row.images, "detail", removed) : []).map(({ pic }) => [pic.from, productImageUrl(pic.imageId)]));
	const selectedDetail = (row?.source_fields?.detailImages ?? (savedDetail.size ? [...savedDetail.keys()] : source.description.images)).slice(0, MAX_DETAIL);
	const usesSourceDetailImages = !publicationHash && selectedDetail.some((url) => !savedDetail.get(url));
	const description: SourceListingPreview["description"] = info
		? (JSON.parse(info.description_info.description).field_list as { type: number; value: string }[]).flatMap<SourceListingPreview["description"][number]>(
				({ type, value }) => {
					if (type === 0) return value ? [{ type: "text" as const, value }] : [];
					const address = usesSourceDetailImages ? null : productImageUrl(value);
					return address ? [{ type: "image" as const, value: address }] : [];
				},
			)
		: detailText
			? [{ type: "text", value: detailText }]
			: [];
	if (!info || usesSourceDetailImages) {
		description.push(...selectedDetail.map((url) => ({ type: "image" as const, value: savedDetail.get(url) ?? url })));
	}
	return {
		sourceId,
		title: info?.name ?? row?.source_fields?.title ?? row?.title ?? source.title,
		category: row?.category_name ?? row?.category_path?.join(" > ") ?? null,
		images: info ? urls(info.images) : savedImages.length ? urls(savedImages) : (row?.source_fields?.mainImages ?? source.images).slice(0, MAX_MAIN),
		description,
		sizeChart: productImageUrl(info?.size_chart_info.size_chart),
		tiers: info
			? info.std_tier_variation_list.map((tier) => ({
					name: tier.custom_value,
					options: tier.value_list.map((option) => ({ name: option.custom_value, image: productImageUrl(option.image_id) })),
				}))
			: (specs?.tiers ?? []).map((tier) => ({ name: tier.name, options: tier.options.map(({ name, image }) => ({ name, image: image ?? null })) })),
		variants: info
			? info.model_list.map((model) => ({
					options: model.tier_index,
					priceTwd: Number(model.price),
					stock: model.stock_setting_list[0]?.sellable_stock ?? null,
				}))
			: (specs?.variants ?? []).map(({ options, priceTwd, stock }) => ({ options, priceTwd, stock })),
		minPurchase: info?.min_purchase_limit ?? purchaseLimitOf({ min_purchase: row?.min_purchase }, settings.minPurchase),
		daysToShip: info?.pre_order_info.days_to_ship ?? row?.days_to_ship ?? null,
		preOrder: info?.pre_order_info.pre_order ?? settings.preOrder,
		channels: (info?.logistics_channels ?? [])
			.filter((channel) => channel.enabled)
			.map((channel) => ({ name: CHANNEL_NAMES[String(channel.channelid)] ?? String(channel.channelid), priceTwd: Number(channel.price) })),
		usesSourceImages: !info && savedImages.length === 0,
		usesSourceDetailImages,
		publicationHash: info ? publicationHash : null,
	};
}
