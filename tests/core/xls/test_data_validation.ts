import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
	initSkills,
	getSkillData,
	SkillData,
	TargetSelectEnum,
	initBuffs,
	getBuffData,
	BuffData,
	OverlapEnum,
	initAIs,
	getAIData,
	initMonsters,
	FightAttr,
	RuleData,
	initAllDatas,
	checkSkillData,
	checkBuffData,
	checkAIData,
	checkRuleData,
	InsertActionPos,
} from '../../../src';

const skill: SkillData = {
	id: 480,
	name: '注册校验',
	magic: false,
	rand: 1,
	sel: { target: TargetSelectEnum.enemy },
	attack: {},
	final: {},
};
const buff: BuffData = {
	id: 481,
	name: '注册校验',
	desc: '',
	magic: false,
	attackType: 'base',
	attack: {},
	final: {},
	status: [],
	tags: [],
	overlap: OverlapEnum.REPLACE,
	lastTurn: 0,
	times: 0,
	event: 'hurt',
};

for (const data of [{ nomove: 2 }, { cd: -1 }, { cd: 0.5 }, { cd: NaN }]) {
	// 非法技能移动/CD配置在注册时立即报错，不等到创建技能实例。
	test(`data validation: skill registration rejects ${JSON.stringify(data)}`, () => {
		assert.throws(() => initSkills([{ ...skill, ...data } as SkillData]), /nomove|cd/);
		assert.equal(getSkillData(skill.id), undefined);
	});
}

// 原生怪物内嵌AI与独立AI表共用技能编号检查，注册阶段即可发现错误。
test('data validation: monster registration validates embedded AI', () => {
	assert.throws(
		() =>
			initMonsters([
				{
					id: 484,
					name: 'AI校验',
					dieStay: true,
					attr: new FightAttr(),
					ai: { id: 1, name: '无效技能AI', type: 'target', skill: 0 },
				},
			]),
		/AI skill/,
	);
});

// 批量配置只要有一条非法就不写入，避免加载失败后留下半批技能或覆盖原配置。
test('data validation: invalid batches leave the skill registry unchanged', () => {
	const original = { ...skill, id: 485 };
	initSkills([original]);
	assert.throws(
		() =>
			initSkills([
				{ ...original, name: '不应覆盖' },
				{ ...skill, id: 486 },
				{ ...skill, id: 487, cd: -1 },
			]),
		/cd/,
	);
	assert.equal(getSkillData(485), original);
	assert.equal(getSkillData(486), undefined);
	assert.equal(getSkillData(487), undefined);
});

// 校验函数只检查传入配置，不注册、不补默认字段，也不修改原对象。
test('data validation: check functions preserve valid configuration definitions', () => {
	const data = { ...skill, id: 488 };
	const before = structuredClone(data);
	checkSkillData(data);
	checkBuffData({ ...buff, class: 'damageByUse', damageUse: { rate: 0, max: 0 } });
	checkBuffData({ ...buff, class: 'relife', relifeRatio: 1 });
	checkAIData({ name: 'target测试配置', id: 1, type: 'target' });
	checkRuleData({ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 1, buff: [481, 0] }] });
	checkRuleData({ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 1 });
	checkRuleData({ id: 0, name: 'shieldAdd测试配置', type: 'shieldAdd', shieldAdd: 1 });
	checkRuleData({
		id: 0,
		name: 'turn测试配置',
		type: 'turn',
		everyTurn: 1,
		skill: 480,
		pos: InsertActionPos.first,
		speedRate: NaN,
	});
	assert.deepEqual(data, before);
	assert.equal(getSkillData(488), undefined);
});

// XLS规则表在导入阶段统一校验，无需创建单位或实例化规则就能报告非法数据。
test('data validation: XLS loading checks the rule table before instantiation', (t) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-check-rule-data-'));
	t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
	fs.cpSync(path.resolve(__dirname, '../../../../resource/assets/json'), folder, {
		recursive: true,
	});
	fs.writeFileSync(
		path.join(folder, 'rule_xls.json'),
		JSON.stringify({
			489: { id: 489, type: 'turn', everyTurn: 0, skill: 480 },
		}),
	);
	assert.throws(() => initAllDatas(folder), /everyTurn/);
});

for (const data of [
	{ class: 'damageByUse', damageUse: { rate: -1 } },
	{ class: 'damageByUse', damageUse: { max: NaN } },
	{ class: 'relife', relifeRatio: 0 },
	{ class: 'relife', relifeRatio: 2 },
]) {
	// 特殊Buff的增长参数及复活比例在注册时校验，失败不能留下无效配置。
	test(`data validation: buff registration rejects ${JSON.stringify(data)}`, () => {
		assert.throws(() => initBuffs([{ ...buff, ...data }]), /damageUse|relifeRatio/);
		assert.equal(getBuffData(buff.id), undefined);
	});
}

// AI表中的技能编号在注册时验证，而不是在创建AI实例时才报错。
test('data validation: AI registration rejects invalid skill IDs', () => {
	assert.throws(() => initAIs([{ name: 'target测试配置', id: 482, type: 'target', skill: 0 }]), /AI skill/);
	assert.equal(getAIData(482), undefined);
});

for (const rule of [
	{ type: 'hp', lines: [{ hp: 0, buff: [481, 1] }] },
	{ type: 'turn', everyTurn: 0, skill: 480 },
	{ type: 'hurt', everyHurt: 0 },
	{ type: 'shieldAdd', shieldAdd: 0 },
] as RuleData[]) {
	// 原生怪物的内嵌规则同样在注册阶段校验，不延迟到组队实例化。
	test(`data validation: monster registration validates embedded ${rule.type} rules`, () => {
		assert.throws(
			() =>
				initMonsters([
					{
						id: 483,
						name: '规则校验',
						dieStay: true,
						attr: new FightAttr(),
						rules: [rule],
					},
				]),
			/hp|everyTurn|everyHurt|shieldAdd/,
		);
	});
}
