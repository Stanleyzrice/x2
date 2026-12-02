import { lazy } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Item as PageItem } from "../../api.ts";
import type { Props } from "./schema.ts";

const Dashboard = lazy(async () => ({ default: (await import("./dashboard.tsx")).View }));
const ProductTraffic = lazy(async () => ({ default: (await import("./product-traffic.tsx")).ProductTraffic }));

export function View({ props, item }: { props: Props; item: PageItem }) {
	return (
		<Tabs key={`${props.shop}:${item.id}`} defaultValue="overview" className="min-w-0 gap-0">
			<TabsList variant="line" aria-label="店铺监控视图" className="mx-auto flex w-full max-w-321 justify-start border-b px-4 sm:px-6 lg:px-8">
				<TabsTrigger value="overview" className="flex-none px-3">
					店铺概览
				</TabsTrigger>
				<TabsTrigger value="traffic" className="flex-none px-3">
					在售商品流量
				</TabsTrigger>
			</TabsList>
			<TabsContent value="overview">
				<Dashboard item={item} />
			</TabsContent>
			<TabsContent value="traffic">
				<ProductTraffic itemId={item.id} />
			</TabsContent>
		</Tabs>
	);
}
