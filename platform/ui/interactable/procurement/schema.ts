import { z } from "zod";
import { title } from "../../props.ts";

export const description = "按下单日期采集 Chanboss 待处理订单，汇总商品规格和需求件数";
export const props = z.strictObject({ title, shops: z.array(z.string().min(1)).min(1).default(["cheeroutdoor"]) });
export type Props = z.infer<typeof props>;
export const actions = { sync: "orders.pending-sync" };
export const inputs = ["account", "dateRange"];
export const examples: z.input<typeof props>[] = [{ shops: ["cheeroutdoor"] }];
