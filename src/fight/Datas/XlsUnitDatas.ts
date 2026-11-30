import type { DeepReadonly } from '../../public/DeepReadonly';
import { MonsterData } from './MonsterDatas';

/** 整数闭区间[min,max]，min<=max；两端相同不消耗随机数。 */
export type GradeFloat = [number, number];

/** 玩家、战士、宠物及怪物共用的表格模板；原生MonsterData仍接收完整attr。 */
export interface XlsUnitData extends Omit<MonsterData, 'attr' | 'ai' | 'rules'> {
	/** 显式attr表ID，0有效；省略才按type+grade+diff查找，填错ID不回退。 */
	attr?: number;
	/** 动态等级来源，avg取参考玩家平均等级（宿主向下取整），max取最高等级；由createMonsterByGrade传入，省略按grade，配置后不抽样grade；显式attr优先并忽略本项，缺少参考参数时报错。 */
	gradeType?: 'avg' | 'max';
	/** 目标等级，省略attr时必填非负安全整数或闭区间[min,max]；创建实例时先用战斗随机源抽等级，再抽难度，按同类型/难度最高基准档及levelXls展开；显式attr时忽略且不抽样。 */
	grade?: number | GradeFloat;
	/** 难度，省略attr时必填1～5整数或范围在1～5的整数闭区间[min,max]；只查抽中的难度，不跨档回退；显式attr时忽略且不抽样。 */
	diff?: number | GradeFloat;
	/** 怪物或战士AI表ID，省略无AI并按原普通行动回退；不是运行AI实例，其他单位忽略。 */
	aiId?: number;
	/** 怪物rule表ID数组，省略空；按此顺序创建独立实例。 */
	ruleIds?: number[];
}

/** 玩家表不提供普攻/反击/协战/大招装配字段；被动技能仍可装配。 */
export interface XlsUserData extends Omit<
	XlsUnitData,
	'attackSkill' | 'fbackSkill' | 'supportSkill' | 'ultimateSkill'
> {
	/** 出战宠物的summon表ID，省略不出战；0有效，可同时列于summons，但本场不再作为备用宠物。 */
	fightSummon?: number;
	/** 可替换宠物的summon表ID数组，省略空；除初始fightSummon外按需创建，每个配置本场只可召唤一次。 */
	summons?: number[];

	/** 初始出战的soldier表ID列表，省略空，0有效，可重复且生成独立实例；仅单人user队伍使用，多人队伍忽略。 */
	fightSoldiers?: number[];
	/** 单人队玩家及fightSoldiers依次使用的阵法槽位下标，非负整数且在实际zhen.pos范围内；省略为[0,1,2,...]，填写时须覆盖人数，已用位置不能重复；多人队忽略。 */
	zhenPos?: number[];
	/** 单人玩家及fightSoldiers共用的zhen表ID，0有效；首位给玩家，后续依列表排战士，宠物再选邻位；省略沿用side.zhen，多人队伍忽略。 */
	zhen?: number;
}

export type XlsMonsterData = XlsUnitData;
export type XlsSummonData = XlsUnitData;
export type XlsSoldierData = XlsUnitData;

const monsters = new Map<number, DeepReadonly<XlsMonsterData>>();

export function initMonsters(datas: readonly DeepReadonly<XlsMonsterData>[]) {
	for (const data of datas) {
		monsters.set(data.id, data);
	}
}

export function getMonsterData(id: number): DeepReadonly<XlsMonsterData> {
	if (!id) return;

	return monsters.get(id);
}

const users = new Map<number, DeepReadonly<XlsUserData>>();

export function initUsers(datas: readonly DeepReadonly<XlsUserData>[]) {
	for (const data of datas) {
		users.set(data.id, data);
	}
}

export function getUserData(id: number): DeepReadonly<XlsUserData> {
	if (!id) return;

	return users.get(id);
}

const summons = new Map<number, DeepReadonly<XlsSummonData>>();

export function initSummons(datas: readonly DeepReadonly<XlsSummonData>[]) {
	for (const data of datas) {
		summons.set(data.id, data);
	}
}

export function getSummonData(id: number): DeepReadonly<XlsSummonData> {
	if (!id) return;

	return summons.get(id);
}

const soldiers = new Map<number, DeepReadonly<XlsSoldierData>>();

export function initSoldiers(datas: readonly DeepReadonly<XlsSoldierData>[]) {
	for (const data of datas) {
		soldiers.set(data.id, data);
	}
}

export function getSoldierData(id: number): DeepReadonly<XlsSoldierData> {
	return soldiers.get(id);
}
