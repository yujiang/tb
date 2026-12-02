import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type * as api from '../../../src';
import type * as xls from '../../../src/fight/Datas/XlsUnitDatas';
import type { getSideData, XlsSideData } from '../../../src/fight/Datas/XlsSideDatas';
import {
	getFightData,
	initFights,
	getSkillData,
	initSkills,
	TargetSelectEnum,
	PropEnum,
} from '../../../src';

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// 编译公共入口类型，逐个检查配置查询返回递归只读类型，防止某个入口退回可写类型。
type ReadonlyQueries = [
	Expect<Equal<ReturnType<typeof api.getFightData>, api.DeepReadonly<api.FightData>>>,
	Expect<Equal<ReturnType<typeof api.getFightGlobalData>, api.DeepReadonly<api.FightGlobalData>>>,
	Expect<
		Equal<
			ReturnType<typeof api.getYanyuGlobalData>,
			api.DeepReadonly<Partial<api.FightGlobalData>>
		>
	>,
	Expect<Equal<ReturnType<typeof api.getSkillData>, api.DeepReadonly<api.SkillData>>>,
	Expect<Equal<ReturnType<typeof api.getBuffData>, api.DeepReadonly<api.BuffData>>>,
	Expect<Equal<ReturnType<typeof api.getPassiveData>, api.DeepReadonly<api.PassiveData>>>,
	Expect<Equal<ReturnType<typeof api.getAIData>, api.DeepReadonly<api.AIData>>>,
	Expect<
		Equal<ReturnType<typeof api.getMonsterData>, api.DeepReadonly<api.MonsterData | undefined>>
	>,
	Expect<Equal<ReturnType<typeof api.getZhenData>, api.DeepReadonly<api.ZhenData | undefined>>>,
	Expect<Equal<ReturnType<typeof getSideData>, api.DeepReadonly<XlsSideData>>>,
	Expect<Equal<ReturnType<typeof xls.getMonsterData>, api.DeepReadonly<xls.XlsMonsterData>>>,
	Expect<Equal<ReturnType<typeof xls.getUserData>, api.DeepReadonly<xls.XlsUserData>>>,
	Expect<Equal<ReturnType<typeof xls.getSummonData>, api.DeepReadonly<xls.XlsSummonData>>>,
	Expect<Equal<ReturnType<typeof xls.getSoldierData>, api.DeepReadonly<xls.XlsSoldierData>>>,
];

// 仅供编译检查，不执行这些非法写入；失去只读约束时expect-error会让测试构建失败。
function checkReadonly(
	skill: ReturnType<typeof api.getSkillData>,
	buff: ReturnType<typeof api.getBuffData>,
	monster: ReturnType<typeof api.getMonsterData>,
	zhen: ReturnType<typeof api.getZhenData>,
	user: ReturnType<typeof xls.getUserData>,
) {
	// @ts-expect-error 顶层字段只读。
	skill.name = '修改';
	// @ts-expect-error 嵌套对象字段只读。
	skill.attack.attack = 10;
	// @ts-expect-error 数组不能追加。
	skill.addBuff.push([451, 1, 1]);
	// @ts-expect-error 数组内的元组成员只读。
	skill.addBuff[0][1] = 2;
	// @ts-expect-error Buff的嵌套属性数组只读。
	buff.attr.weakProp.push(PropEnum.金);
	// @ts-expect-error 怪物基础属性内的资源字段只读。
	monster.attr.point.hp = 1;
	// @ts-expect-error 可选元组也只读。
	zhen.mapsize[0] = 9;
	// @ts-expect-error 玩家宠物列表只读。
	user.summons.splice(0, 1);
	// @ts-expect-error 公共基类继承的分类标签同样只读。
	user.tags.push('修改');
}

// 查询只增加类型约束，仍返回原配置及其嵌套引用，不复制或冻结运行时数据。
test('readonly data: queries preserve configuration identity and nested references', () => {
	const fight: api.FightData = {
		name: '测试战斗',
		id: 450,
		runaway: false,
		runawayGrade: 0,
		deathPenalty: 0,
		winRecover: 0,
		winReward: 0,
	};
	const skill: api.SkillData = {
		id: 450,
		name: '只读配置',
		magic: false,
		rand: 1,
		sel: { target: TargetSelectEnum.enemy },
		attack: { attack: 5 },
		final: {},
		addBuff: [[451, 1, 1]],
	};
	initFights([fight]);
	initSkills([skill]);
	assert.equal(getFightData(fight.id), fight);
	assert.equal(getSkillData(skill.id), skill);
	assert.equal(getSkillData(skill.id).attack, skill.attack);
	assert.equal(getSkillData(skill.id).addBuff, skill.addBuff);
	assert.equal(Object.isFrozen(skill), false);
});
