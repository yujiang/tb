import type { DeepReadonly } from '../../public/DeepReadonly';
import { strict as assert } from 'node:assert';
import { XlsData } from '../struct';

// 阵型定义站位与被动；XLS入口同时使用站位和被动，旧MonsterSide入口仍只消费pos。
export interface ZhenData extends XlsData {
	/** 阵型 ID，0 有效；由宿主预定义，生成阵营时通过此 ID 查位置。 */
	id: number;
	/** 地图尺寸[宽,高]，均为正整数，如[5,5]；XLS组队必填，旧MonsterSide入口可省略。 */
	mapsize?: [number, number];
	/** 槽位对应的地图平面位置，pos=y*nx+x，从0开始；XLS入口按zhenPos选择槽位，默认依次使用，已用位置需非负整数且不重复。 */
	pos: number[];
	/** 各槽位的额外被动技能ID，与pos下标对应，固定1级；省略、空槽或0无被动。仅XLS主阵位单位使用，宠物不继承。 */
	posSkills?: number[];
	/** 阵法公共被动技能ID，省略或0无被动；仅XLS占主阵位的玩家、战士和怪物使用，与模板被动叠加。 */
	zhenSkill?: number;
	/** 阵法公共被动等级，省略为1，非负整数，0级有效；只影响zhenSkill，位置被动固定1级。 */
	zhenLevel?: number;
}

const zhens = new Map<number, DeepReadonly<ZhenData>>();
export function initZhens(datas: readonly DeepReadonly<ZhenData>[]) {
	for (const data of datas) zhens.set(data.id, data);
}
export function getZhenData(id: number): DeepReadonly<ZhenData | undefined> {
	return zhens.get(id);
}
export function getZhenPos(zhen: number): number[] {
	const data = getZhenData(zhen);
	assert.ok(data, `Unknown formation: ${zhen}`);
	return [...data.pos];
}
