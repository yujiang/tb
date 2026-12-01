import type { DeepReadonly } from '../../public/DeepReadonly';
export interface XlsSideData {
	/** 队伍模板ID，不是实际阵营0/1，0有效。 */
	id: number;
	/** 编辑用名称，不参与战斗。 */
	name?: string;
	/** 队伍类型，user的unitAttrs只查user表，monster的unitAttrs只查monster表。 */
	type: 'user' | 'monster';
	/** 对应类型的模板ID列表，可重复；每次生成分配独立运行UID。 */
	unitAttrs: number[];
	/** 各unitAttrs成员使用的阵法槽位下标，非负整数且在zhen.pos范围内；省略为[0,1,2,...]，填写时须覆盖成员数，已用位置不能重复；单人user使用user.zhenPos。 */
	zhenPos?: number[];
	/** zhen表ID，按unitAttrs顺序分配玩家/怪物的位置；单人user可被user.zhen覆盖，首位放玩家、后续放fightSoldiers；宠物避开保留阵位，按前、左、右、后再随机选空位。 */
	zhen: number;

	/** 全灭后生成的下一波side表ID，正整数；省略或0表示末波。沿用建队依赖与参考等级，新单位下一回合行动。 */
	nextBo?: number;
}

const sides = new Map<number, DeepReadonly<XlsSideData>>();

export function initSides(datas: readonly DeepReadonly<XlsSideData>[]) {
	for (const data of datas) {
		sides.set(data.id, data);
	}
}

export function getSideData(id: number): DeepReadonly<XlsSideData> {
	if (!id) return;

	return sides.get(id);
}
