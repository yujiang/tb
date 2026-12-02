/** 资源展示统一向下取整，省略值显示0；只生成文案，不修改结算及协议中的原始精度。 */
export function formatFightResource(value: number | undefined): string {
	return String(Math.floor(value ?? 0));
}
