import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
	initSkills,
	TargetSelectEnum,
	SkillData,
	initAllDatas,
	initFightXls,
	createSideByXls,
	Fight,
	FightLoopWest,
	FightCmdEnum,
	getFightGlobalData,
	setFightGlobalData,
} from '../../../src';
import * as path from 'node:path';
import { applyUnitTemplate } from '../../../src/fight/Unit/ApplyUnitTemplate';
import { setCounterChance } from '../../fixtures/default_skills';
import { setupChain } from '../../fixtures/skill_chain';

const original = 401;
const guaranteed = 402;
const replacement = 403;
const parry = 404;
const anotherParry = 405;

function setup(combo = false) {
	const s = setupChain({
		rootSelfBuff: false,
		finalReactions: true,
		change(skills) {
			for (const skill of skills) {
				skill.magic = false;
				skill.nodback = true;
				skill.nosupport = true;
			}
			if (!combo) {
				skills[0].combo = undefined;
				skills[0].nofback = false;
			}
		},
	});
	const counter = (id: number, rand: number): SkillData => ({
		id,
		name: '招架反击测试',
		magic: false,
		nomove: 1,
		rand,
		attack: {},
		final: {},
		sel: { target: TargetSelectEnum.enemy },
		nofback: true,
		nosupport: true,
		nodback: true,
	});
	const skillDatas: SkillData[] = [
		counter(original, 0),
		counter(guaranteed, 1),
		counter(replacement, 1),
		{ ...counter(parry, 1), attack: { parry: 1 }, fbackSkill: guaranteed },
		{ ...counter(anotherParry, 1), attack: { parry: 1 }, fbackSkill: replacement },
	];
	initSkills(skillDatas);
	for (const id of [original, guaranteed, replacement, parry, anotherParry])
		s.target.addSkill(id, 1);
	s.target.setFBackSkill(original);
	s.target.setParrySkill(parry);
	s.target.attr.physic.base.parry = 0;
	setCounterChance(s.actor, 1);
	return { ...s, skillDatas };
}

// 招架时替换为100%反击，受伤与延迟收尾中仍可读取临时装配；沿原反击入口执行一次，完整动作后恢复。
test('parry fback: temporary equipment lasts through action callbacks and uses the ordinary counter path', () => {
	const s = setup();
	const observed: number[] = [];
	s.target.onContex('hurt', () => {
		observed.push(s.target.fbackSkill);
		s.fight.afterAction(() => observed.push(s.target.fbackSkill));
	});
	const ctx = s.cast();
	assert.deepEqual(observed, [guaranteed, guaranteed]);
	assert.deepEqual(
		ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').map((msg) => msg[1]),
		[guaranteed],
	);
	assert.equal(ctx.fbackNum, 1);
	assert.equal(s.target.fbackSkill, original);
	assert.equal(s.actor.getSkillTypeUseCount('fback'), 0);
	assert.equal(s.target.getFBackSkill().getRand(), 0);
});

// 三段连续招架可更新临时反击，但只保存第一次替换前的原值，末段反击后恢复原装配。
test('parry fback: repeated combo parries save the original equipment only once', () => {
	const s = setup(true);
	const observed: number[] = [];
	s.target.onContex('hurt', () => {
		observed.push(s.target.fbackSkill);
		s.target.setParrySkill(anotherParry);
	});
	const ctx = s.cast();
	assert.deepEqual(observed, [guaranteed, replacement, replacement]);
	assert.deepEqual(
		ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').map((msg) => msg[1]),
		[replacement],
	);
	assert.equal(s.target.fbackSkill, original);
});

// 嵌套动作返回时不提前恢复，延迟回调里再执行动作仍使用临时装配，直到最外层action结束。
test('parry fback: nested actions and deferred effects share the outer restoration boundary', () => {
	const s = setup();
	s.fight.resolveAction(() => {
		s.cast();
		assert.equal(s.target.fbackSkill, guaranteed);
		s.fight.afterAction(() => {
			s.target.setParrySkill(anotherParry);
			s.cast();
			assert.equal(s.target.fbackSkill, replacement);
		});
	});
	assert.equal(s.target.fbackSkill, original);
});

// 未装配反击的0也必须原样恢复，临时反击不能永久覆盖默认反击入口。
test('parry fback: an unequipped original counter is restored as zero', () => {
	const s = setup();
	s.target.setFBackSkill(0);
	assert.equal(s.cast().fbackNum, 1);
	assert.equal(s.target.fbackSkill, 0);
});

// action内已经离场的单位不再出现在getAllUnits中，但之前临时换装的反击仍须在根动作收尾归还。
test('parry fback: units dismissed during an action still restore their original equipment', () => {
	const s = setup();
	s.fight.resolveAction(() => {
		const ctx = s.cast();
		assert.equal(s.target.fbackSkill, guaranteed);
		s.fight.exeDismiss(s.actor, s.target.uid, ctx);
		assert.ok(!s.fight.getAllUnits().includes(s.target));
	});
	assert.equal(s.target.fbackSkill, original);
});

for (const mode of ['missedParry', 'noConfiguration', 'incomingNoFback'] as const) {
	// 未招架或未配置时维持原反击；招架替换也不能绕过来袭技能的nofback，且最终均恢复原值。
	test(`parry fback: ${mode} preserves the existing reaction restrictions`, () => {
		const s = setup();
		if (mode === 'missedParry') s.target.setParrySkill(0);
		if (mode === 'noConfiguration') delete s.skillDatas.find((data) => data.id === parry)!.fbackSkill;
		if (mode === 'incomingNoFback') s.skills[0].nofback = true;
		const ctx = s.cast();
		assert.equal(
			ctx.msgs.some((msg) => msg[0] === 'skill' && msg[4] === 'fback'),
			false,
		);
		assert.equal(s.target.fbackSkill, original);
	});
}

// 共用模板装配入口必须支持已有parrySkill字段，否则原生和XLS怪物填表后仍无法获得招架技能。
test('parry fback: unit templates equip the configured parry skill', () => {
	const s = setup();
	s.target.setParrySkill(0);
	applyUnitTemplate(s.target, {
		id: 400,
		name: '招架模板',
		dieStay: true,
		attr: s.target.attr,
		parrySkill: parry,
	});
	assert.equal(s.target.parrySkill, parry);
});

// 完整动作抛错时仍归还单位的原装配，异常继续向外抛出，不能留下临时反击污染单位配置。
test('parry fback: failed outer actions restore persistent equipment without swallowing errors', () => {
	const s = setup();
	const error = new Error('failed action');
	assert.throws(
		() =>
			s.fight.resolveAction(() => {
				s.cast();
				assert.equal(s.target.fbackSkill, guaranteed);
				throw error;
			}),
		(value) => value === error,
	);
	assert.equal(s.target.fbackSkill, original);
});

// 对方也招架反击时仍遵守反击技能nofback，双方临时装配各自保存并在同一根动作结束恢复。
test('parry fback: parrying a counter does not start a second counter sequence', () => {
	const s = setup();
	s.actor.addSkill(parry, 1);
	s.actor.addSkill(guaranteed, 1);
	s.actor.setParrySkill(parry);
	const old = s.actor.fbackSkill;
	const ctx = s.cast();
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'block').length, 2);
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').length, 1);
	assert.equal(s.target.fbackSkill, original);
	assert.equal(s.actor.fbackSkill, old);
});

// 实际XLS导出示例通过parrySkill装配招架，读取SkillData.fbackSkill发动161反击，结束后恢复默认装配。
test('parry fback: exported example equips parry and restores default counter after a real attack', (t) => {
	const tables = initAllDatas(path.resolve(__dirname, '../../../../resource/assets/json'));
	assert.equal(tables.skill[160].fbackSkill, 161);
	assert.equal(tables.skill[161].rand, 1);
	assert.equal(tables.skill[161].nofback, true);
	assert.equal(tables.monster[304].parrySkill, 160);
	const oldGlobal = { ...getFightGlobalData() };
	t.after(() => setFightGlobalData(oldGlobal));
	setFightGlobalData(tables.fight_global[371]);
	const fight = new Fight(361, tables.fight[361], 0);
	fight.random = () => 0;
	let uid = 0;
	initFightXls(
		tables,
		() => uid++,
		() => fight.random(),
	);
	const players = createSideByXls(354);
	const enemies = createSideByXls(358);
	fight.createSide(players, enemies);
	const loop = new FightLoopWest(fight);
	t.after(() => loop.end());
	loop.start();
	loop.nextTurn();
	const target = enemies.units[0];
	assert.equal(target.parrySkill, 160);
	const oldCounter = target.fbackSkill;
	const ctx = fight.processUnit(players.units[0], {
		cmd: FightCmdEnum.skill,
		skill: 101,
		target: target.uid,
	});
	assert.ok(ctx.msgs.some((msg) => msg[0] === 'block' && msg[1] === target.uid));
	assert.deepEqual(
		ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').map((msg) => msg[1]),
		[161],
	);
	assert.equal(target.fbackSkill, oldCounter);
});
