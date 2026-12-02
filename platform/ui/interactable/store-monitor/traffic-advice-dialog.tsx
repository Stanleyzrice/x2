import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { TrafficAdviceSettings } from "./traffic-advice.ts";

export type AdviceEditor = "rules" | { id: string; name: string };

export function TrafficAdviceDialog({
	editor,
	settings,
	onClose,
	onSave,
}: {
	editor: AdviceEditor;
	settings: TrafficAdviceSettings;
	onClose: () => void;
	onSave: (next: TrafficAdviceSettings) => void;
}) {
	const rules = editor === "rules";
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{rules ? "推流设置" : "广告前单件利润"}</DialogTitle>
					<DialogDescription className="whitespace-normal break-words">{rules ? "门槛按所选统计期间计算，保存在本浏览器。" : editor.name}</DialogDescription>
				</DialogHeader>
				<form
					className="grid gap-4"
					onSubmit={(event) => {
						event.preventDefault();
						const fields = new FormData(event.currentTarget);
						if (rules) {
							onSave({
								...settings,
								rules: {
									visitors: Number(fields.get("visitors")),
									buyers: Number(fields.get("buyers")),
									conversion: Number(fields.get("conversion")),
									adUnits: Number(fields.get("adUnits")),
								},
							});
						} else {
							const value = fields.get("profit");
							onSave({ ...settings, profits: { ...settings.profits, [editor.id]: value === "" ? null : Number(value) } });
						}
					}}
				>
					{rules ? (
						<div className="grid grid-cols-2 gap-3">
							<label htmlFor="traffic-min-visitors" className="grid gap-1.5">
								最低商品访客数
								<Input id="traffic-min-visitors" name="visitors" type="number" required min={1} defaultValue={settings.rules.visitors} />
							</label>
							<label htmlFor="traffic-min-buyers" className="grid gap-1.5">
								最低付款买家数
								<Input id="traffic-min-buyers" name="buyers" type="number" required min={1} defaultValue={settings.rules.buyers} />
							</label>
							<label htmlFor="traffic-min-conversion" className="grid gap-1.5">
								最低付款转化率（%）
								<Input
									id="traffic-min-conversion"
									name="conversion"
									type="number"
									required
									min={0}
									max={100}
									step="0.01"
									defaultValue={settings.rules.conversion}
								/>
							</label>
							<label htmlFor="traffic-min-ad-units" className="grid gap-1.5">
								加预算最低归因销量
								<Input id="traffic-min-ad-units" name="adUnits" type="number" required min={1} defaultValue={settings.rules.adUnits} />
							</label>
						</div>
					) : (
						<label htmlFor="traffic-profit" className="grid gap-1.5">
							每件（NT$）
							<Input
								id="traffic-profit"
								name="profit"
								type="number"
								step="0.01"
								defaultValue={settings.profits[editor.id] ?? ""}
								aria-describedby="traffic-profit-help"
							/>
							<span id="traffic-profit-help" className="text-xs text-muted-foreground">
								用扣除平台费后的每件商品收入，减去进货及自付运费等成本。该数值仅作推流参考，清空可删除。
							</span>
						</label>
					)}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							取消
						</Button>
						<Button type="submit">保存</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
