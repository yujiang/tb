import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as tb from '../../../src';
const summonSkill = 452;
const otherSkill = 453;
function setup(
	t: import('node:test').TestContext,
	Loop:
		| typeof tb.FightLoopWest
		| typeof tb.FightLoopPC
		| typeof tb.FightLoopYanYu = tb.FightLoopWest,
	reverse = false,
) {
	const global = { ...tb.getFightGlobalData() };
	t.after(() => tb.setFightGlobalData(global));
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	tb.initSkills([
		{
			id: summonSkill,
			name: '临时召唤测试',
			magic: true,
			nomove: 1,
			rand: 1,
			func: 'tempSummon',
			tempSummon: 322,
			sel: { target: tb.TargetSelectEnum.self },
			attack: {},
			final: {},
			cost: { mp: 3 },
			cd: 0,
		},
		{
			id: otherSkill,
			name: '非攻击测试',
			magic: true,
			nomove: 1,
			rand: 1,
			func: 'nohurt',
			sel: { target: tb.TargetSelectEnum.self },
			attack: {},
			final: {},
		},
	]);
	tb.setFightGlobalData({
		allShieldBreak: false,
		jiqi: false,
		defaultAttackSkill: 198,
		defaultProtectSkill: 199,
		defaultFBackSkill: 193,
	});
	const fight = new tb.Fight(
		451,
		{ name: '测试战斗', id: 1, runaway: false, runawayGrade: 0, deathPenalty: 0, winRecover: 0, winReward: 0 },
		0,
	);
	tb.initFightXls(tables, () => fight.random());
	let users, enemies;
	if (reverse) {
		enemies = tb.createSideByXls(352);
		users = tb.createSideByXls(354);
	} else {
		users = tb.createSideByXls(354);
		enemies = tb.createSideByXls(352);
	}
	fight.createSide(users, enemies);
	const owner = users.units[0],
		old = users.units[1];
	owner.addSkill(summonSkill, 0);
	owner.addSkill(otherSkill, 0);
	(owner as tb.FightUnitUser).summons.delete(322);
	const loop = new Loop(fight),
		client = new tb.FightClient();
	loop.onMsg((msgs) => client.onMsg(structuredClone(msgs)));
	loop.start();
	loop.nextTurn();
	t.after(() => loop.end());
	function summon() {
		const input = { cmd: tb.FightCmdEnum.skill, skill: summonSkill };
		assert.equal(fight.checkPC(owner, input), true);
		const ctx = fight.processUnit(owner, input);
		loop['refreshActionOrder'](ctx);
		loop.bcMsg(ctx.msgs);
		const pet = fight.getSideUnits(0).find((u) => u !== owner && u !== old);
		assert.ok(pet, '应从summon表创建独立临时宠物');
		return { pet, ctx };
	}
	return { tables, fight, owner, old, loop, client, enemies: enemies.units, summon };
}

// 表内宠物无需在身上，临时召唤可重复替换自身，普通出战宠物及备用列表保持独立。
test('temp summon: table skill creates and replaces only its own temporary pet', (t) => {
	const s = setup(t);
	const mp = s.owner.attr.point.mp;
	const first = s.summon();
	assert.equal(first.pet.constructor.name, 'FightUnitTempSummon');
	assert.equal((first.pet as tb.FightUnitSummon).user, s.owner.uid);
	assert.equal(first.pet.needInput(), false);
	assert.equal(s.fight.getFightSummon(s.owner), s.old);
	assert.equal(first.pet.pos, 11);
	assert.equal(s.owner.attr.point.mp, mp - 3);
	assert.ok(!s.loop.actions.some((a) => a.unit === first.pet));
	assert.ok(s.loop.nextActions.some((a) => a.unit === first.pet));
	const second = s.summon();
	assert.notEqual(second.pet, first.pet);
	assert.equal(second.pet.pos, first.pet.pos);
	assert.ok(!s.fight.hasUnit(first.pet.uid));
	assert.ok(s.fight.hasUnit(s.old.uid));
	assert.ok(!(s.owner as tb.FightUnitUser).summons.has(322));
	assert.ok(second.ctx.msgs.some((m) => m[0] === 'dismiss' && m[2] === first.pet.uid));
	assert.ok(!s.client.nextSort.includes(first.pet.uid));
	assert.ok(s.client.checkSame(s.fight));
});

// 玩家上轮攻击后本轮使用非攻击技能，临时宠物仍跟随原目标，新的实际攻击再更新。
test('temp summon: remembers owner attacks across turns and non-attack actions', (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	const a = s.enemies[0],
		b = s.enemies[1];
	s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.attack, target: a.uid });
	assert.equal(pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target, a.uid);
	s.loop.nextTurn();
	s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.skill, skill: otherSkill });
	assert.equal(pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target, a.uid);
	s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.skill, skill: 101, target: b.uid });
	assert.equal(pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target, b.uid);
});

// 运行UID为0的攻击目标也必须保留；目标死亡后退回none，由普通战斗流程处理。
test('temp summon: target zero is valid and dead targets fall back to random enemies', (t) => {
	const s = setup(t, tb.FightLoopWest, true);
	const { pet } = s.summon();
	const a = s.enemies[0];
	assert.equal(a.dataId, 301);
	s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.attack, target: a.uid });
	assert.equal(
		pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target,
		s.enemies[0].uid,
	);
	a.die();
	const input = pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight));
	assert.deepEqual(input, { cmd: tb.FightCmdEnum.none });
});

for (const Loop of [tb.FightLoopPC, tb.FightLoopWest, tb.FightLoopYanYu]) {
	// 三种循环均自动驱动临时宠物，整轮收指令后主人的新攻击目标必须在实际出手时生效。
	test(`temp summon: ${Loop.name} attacks the owner's latest target without waiting for input`, async (t) => {
		const s = setup(t, Loop);
		const { pet } = s.summon();
		s.loop.nextTurn();
		s.owner.lastAttackTarget = s.enemies[0].uid;
		pet.inputStart(s.fight.turn, tb.initFightContex(s.fight));
		s.owner.lastAttackTarget = s.enemies[1].uid;
		s.loop.processUnits = [pet];
		if (Loop === tb.FightLoopYanYu)
			await s.loop.waitInput(s.fight.turn, tb.initFightContex(s.fight));
		const messages: any[] = [];
		s.loop.onMsg((msgs) => messages.push(...(typeof msgs[0] === 'string' ? [msgs] : msgs)));
		await s.loop.processOneTurn(s.fight.turn);
		const attack = messages.find(
			(m) => m[0] === 'skill' && m[2] === pet.uid && m[4] === undefined,
		);
		assert.ok(attack);
		assert.equal(attack[3], s.enemies[1].uid);
		assert.ok(s.client.checkSame(s.fight));
	});
}

// 临时宠物存在时正常召唤仍替换普通宠物，不触碰临时槽。
test('temp summon: normal pet replacement leaves the temporary slot intact', (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	(s.owner as tb.FightUnitUser).summons.set(322, () => {
		const normal = new tb.FightUnitSummon(
			90000,
			Object.assign(new tb.FightAttr(), structuredClone(s.old.attrOri)),
			{ name: '普通替补' },
		);
		return normal;
	});
	const ctx = s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.summon, summon: 322 });
	s.loop.bcMsg(ctx.msgs);
	assert.ok(s.fight.hasUnit(pet.uid));
	assert.equal(s.fight.getTempSummon(s.owner), pet);
	assert.notEqual(s.fight.getFightSummon(s.owner), s.old);
});

// 四邻被占用后使用战斗随机源选择其他空位，普通宠物位置仍被视为占用。
test('temp summon: crowded adjacent cells fall back to a random free position', (t) => {
	const s = setup(t);
	s.owner.setPos(12);
	s.old.setPos(7);
	for (const [i, pos] of [11, 13, 17].entries()) {
		const unit = new tb.FightUnitSummon(
			100 + i,
			Object.assign(new tb.FightAttr(), structuredClone(s.old.attrOri)),
			{ name: '占位' },
		);
		unit.setPos(pos);
		unit.setFight(s.fight, 0);
		(s.fight.getSideUnits(0) as tb.FightUnit[]).push(unit);
	}
	s.fight.random = () => 0.5;
	const free = Array.from({ length: 25 }, (_, i) => i).filter(
		(i) => ![12, 7, 11, 13, 17].includes(i),
	);
	const ctx = s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.skill, skill: summonSkill });
	assert.ok(ctx);
	assert.equal(s.fight.getTempSummon(s.owner).pos, free[Math.floor(free.length * 0.5)]);
});

// 无场地或不存在的模板在扣费前拒绝，预检不分配UID也不生成宠物。
test('temp summon: invalid templates and full battlefield reject before costs', (t) => {
	const s = setup(t);
	const invalid = {
		id: 454,
		name: '无效召唤',
		magic: true,
		nomove: 1,
		rand: 1,
		func: 'tempSummon',
		tempSummon: 999,
		sel: { target: tb.TargetSelectEnum.self },
		attack: {},
		final: {},
		cost: { mp: 5 },
		cd: 2,
	};
	tb.initSkills([invalid as tb.SkillData]);
	s.owner.addSkill(invalid.id, 0);
	const mp = s.owner.attr.point.mp;
	assert.equal(
		s.fight.checkPC(s.owner, { cmd: tb.FightCmdEnum.skill, skill: invalid.id }),
		false,
	);
	s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.skill, skill: invalid.id });
	assert.equal(s.owner.attr.point.mp, mp);
	assert.equal(s.owner.getSkillCd(invalid.id), 0);
	for (let pos = 0; pos < 25; pos++) {
		if (s.fight.getSideUnits(0).some((u) => u.pos === pos)) continue;
		const unit = new tb.FightUnitSummon(
			100 + pos,
			Object.assign(new tb.FightAttr(), structuredClone(s.old.attrOri)),
			{ name: '占位' },
		);
		unit.setPos(pos);
		unit.setFight(s.fight, 0);
		(s.fight.getSideUnits(0) as tb.FightUnit[]).push(unit);
	}
	assert.equal(
		s.fight.checkPC(s.owner, { cmd: tb.FightCmdEnum.skill, skill: summonSkill }),
		false,
	);
	assert.equal(s.fight.getTempSummon(s.owner), undefined);
});

// 新战斗清空玩家攻击记忆，无目标时只返回none，不在AI中重复抽取随机目标。
test('temp summon: random fallback is seeded and attack memory resets for a new battle', (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	let draws = 0;
	s.fight.random = () => {
		draws++;
		return 0.99;
	};
	assert.deepEqual(pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)), {
		cmd: tb.FightCmdEnum.none,
	});
	assert.equal(draws, 0);
	s.owner.lastAttackTarget = s.enemies[0].uid;
	const other = new tb.Fight(461, s.fight.xls, 0);
	s.owner.setFight(other, 0);
	assert.equal(s.owner.lastAttackTarget, undefined);
});

// 导出的示例技能可直接学习施放，费用与冷却走技能流程，未配置发动或不发动时不创建实例。
test('temp summon: exported sample skill works and failed activation does not create a pet', (t) => {
	const s = setup(t);
	const sample = s.tables.skill[157];
	assert.equal(sample.func, 'tempSummon');
	assert.equal(sample.tempSummon, 322);
	s.owner.addSkill(sample.id, 0);
	const mp = s.owner.attr.point.mp;
	const ctx = s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.skill, skill: sample.id });
	assert.ok(s.fight.getTempSummon(s.owner));
	assert.equal(s.owner.attr.point.mp, mp - 5);
	s.loop.bcMsg(ctx.msgs);
	tb.initSkills([{ ...sample, id: 455, rand: 0 }]);
	s.owner.addSkill(455, 0);
	const pet = s.fight.getTempSummon(s.owner);
	const failed = s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.skill, skill: 455 });
	assert.equal(s.fight.getTempSummon(s.owner), pet);
	assert.ok(failed.msgs.some((m) => m[0] === 'skillFailed'));
});

// 多名玩家分别拥有自己的临时宠物槽，互不替换；模板工厂只共享定义、不共享属性实例。
test('temp summon: owners have separate slots and independent template instances', (t) => {
	const s = setup(t);
	const { pet: first } = s.summon();
	const other = new tb.FightUnitUser(
		90000,
		Object.assign(new tb.FightAttr(), structuredClone(s.owner.attrOri)),
		{ name: '另一玩家' },
	);
	other.setPos(20);
	other.setFight(s.fight, 0);
	(s.fight.getSideUnits(0) as tb.FightUnit[]).push(other);
	for (const [id, factory] of (s.owner as tb.FightUnitUser).tempSummons)
		other.tempSummons.set(id, factory);
	other.addSkill(summonSkill, 0);
	s.fight.processUnit(other, { cmd: tb.FightCmdEnum.skill, skill: summonSkill });
	const second = s.fight.getTempSummon(other);
	assert.ok(second);
	assert.equal(s.fight.getTempSummon(s.owner), first);
	assert.notEqual(first.uid, second.uid);
	assert.notEqual(first.attr, second.attr);
	assert.notEqual(first.attrOri, second.attrOri);
	assert.equal((first as tb.FightUnitSummon).user, s.owner.uid);
	assert.equal(second.user, other.uid);
});

// 复用召唤入场流程仍须在旧宠离场回调前消耗普通备用宠物，避免监听重入重复使用同一配置。
test('temp summon: shared placement preserves normal reserve consumption before dismissal callbacks', (t) => {
	const s = setup(t);
	(s.owner as tb.FightUnitUser).summons.set(
		322,
		() =>
			new tb.FightUnitSummon(
				400,
				Object.assign(new tb.FightAttr(), structuredClone(s.old.attrOri)),
				{ name: '普通替补' },
			),
	);
	let accepted;
	s.old.onContex('dismiss', () => {
		accepted = s.fight.checkPC(s.owner, { cmd: tb.FightCmdEnum.summon, summon: 322 });
	});
	s.fight.processUnit(s.owner, { cmd: tb.FightCmdEnum.summon, summon: 322 });
	assert.equal(accepted, false);
});

for (const cmd of [tb.FightCmdEnum.attack, tb.FightCmdEnum.skill]) {
	// 临时宠物先手时优先玩家当前攻击输入，不等待玩家实际命中才改变目标。
	test(`temp summon: current attacking input ${cmd} takes priority over remembered target`, (t) => {
		const s = setup(t);
		const { pet } = s.summon();
		s.owner.lastAttackTarget = s.enemies[0].uid;
		s.owner.input = {
			cmd,
			skill: cmd === tb.FightCmdEnum.skill ? 101 : undefined,
			target: s.enemies[1].uid,
			turn: s.fight.turn,
		};
		assert.equal(
			pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target,
			s.enemies[1].uid,
		);
		assert.equal(s.owner.lastAttackTarget, s.enemies[0].uid);
	});
}

// 非攻击输入、旧回合输入与失效输入目标不覆盖记忆，当前输入目标UID为0也有效。
test('temp summon: only current valid attacking inputs override memory, including target zero', (t) => {
	const s = setup(t, tb.FightLoopWest, true);
	const { pet } = s.summon();
	s.owner.lastAttackTarget = s.enemies[1].uid;
	s.owner.input = {
		cmd: tb.FightCmdEnum.skill,
		skill: 101,
		target: s.enemies[0].uid,
		turn: s.fight.turn,
	};
	assert.equal(
		pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target,
		s.enemies[0].uid,
	);
	for (const input of [
		{ cmd: tb.FightCmdEnum.skill, skill: otherSkill, target: s.enemies[0].uid },
		{ cmd: tb.FightCmdEnum.defend, target: s.enemies[0].uid },
		{ cmd: tb.FightCmdEnum.attack, target: s.enemies[0].uid, turn: s.fight.turn - 1 },
		{ cmd: tb.FightCmdEnum.attack, target: 999 },
	]) {
		s.owner.input = input;
		assert.equal(
			pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target,
			s.enemies[1].uid,
		);
	}
});

for (const temp of [false, true]) {
	// 普通宠物与临时宠物dieStay=false死亡离场，true保留尸体，离场取消当前及下轮行动并通知客户端。
	test(`summon death: temp=${temp} respects dieStay and synchronizes dismissal`, (t) => {
		const s = setup(t);
		const pet = temp ? s.summon().pet : s.old;
		pet.dieStay = false;
		s.loop.nextTurn();
		const ctx = tb.initFightContex(s.fight);
		ctx.defend = pet;
		s.fight.resolveAction(() =>
			pet.onHurt(s.enemies[0], 'test', pet.getHp(), ctx, { source: 'buff' }),
		);
		assert.ok(!s.fight.hasUnit(pet.uid));
		assert.equal(ctx.defend, pet);
		s.loop.bcMsg(ctx.msgs);
		assert.ok(ctx.msgs.some((m) => m[0] === 'die' && m[1] === pet.uid));
		assert.ok(ctx.msgs.some((m) => m[0] === 'dismiss' && m[2] === pet.uid));
		assert.ok(!s.loop.actions.some((a) => a.unit === pet));
		assert.ok(!s.loop.nextActions.some((a) => a.unit === pet));
		assert.equal(s.client.getUnitById(pet.uid), undefined);
		const retained = temp
			? s.summon().pet
			: new tb.FightUnitSummon(
					513,
					Object.assign(new tb.FightAttr(), structuredClone(s.old.attrOri)),
					{ name: '留尸宠物', dieStay: true },
				);
		if (!temp) {
			retained.setPos(pet.pos);
			retained.setFight(s.fight, 0);
			(s.fight.getSideUnits(0) as tb.FightUnit[]).push(retained);
		}
		retained.dieStay = true;
		const next = tb.initFightContex(s.fight);
		s.fight.resolveAction(() =>
			retained.onHurt(s.enemies[0], 'test', retained.getHp(), next, { source: 'buff' }),
		);
		assert.ok(s.fight.hasUnit(retained.uid));
		assert.ok(retained.isDied());
		assert.ok(!next.msgs.some((m) => m[0] === 'dismiss' && m[2] === retained.uid));
	});
}

// 西游收齐本轮指令后临时宠物先手，必须攻击玩家尚未出手的新目标，而非旧记忆。
test('temp summon: faster pet follows the owner submitted attack before the owner acts', async (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	s.loop.nextTurn();
	pet.attr.speed = 10000;
	s.owner.lastAttackTarget = s.enemies[0].uid;
	s.loop.processUnits = [pet, s.owner, s.old];
	const waiting = s.loop.waitInput(s.fight.turn, tb.initFightContex(s.fight));
	s.loop.onInput(s.owner.uid, {
		cmd: tb.FightCmdEnum.skill,
		skill: 101,
		target: s.enemies[1].uid,
		turn: s.fight.turn,
	});
	s.loop.onInput(s.old.uid, { cmd: tb.FightCmdEnum.defend, turn: s.fight.turn });
	await waiting;
	assert.equal(s.owner.lastAttackTarget, s.enemies[0].uid);
	const messages: any[] = [];
	s.loop.onMsg((msgs) => messages.push(...(typeof msgs[0] === 'string' ? [msgs] : msgs)));
	await s.loop.processOneTurn(s.fight.turn);
	const first = messages.find((m) => m[0] === 'actor');
	assert.equal(first[1], pet.uid);
	const attack = messages.find((m) => m[0] === 'skill' && m[2] === pet.uid && m[4] === undefined);
	assert.equal(attack[3], s.enemies[1].uid);
});

// summon表的dieStay进入普通及临时宠物实例，默认false不影响玩家保留尸体。
test('summon death: table dieStay reaches both pet kinds and players still stay', (t) => {
	const s = setup(t);
	assert.equal(s.tables.summon[321].dieStay, false);
	assert.equal(s.old.dieStay, false);
	s.tables.summon[322].dieStay = true;
	assert.equal(s.summon().pet.dieStay, true);
	s.tables.summon[321].dieStay = true;
	const side = tb.createSideByXls(354);
	assert.equal(side.units[1].dieStay, true);
	s.owner.dieStay = false;
	const ctx = tb.initFightContex(s.fight);
	s.fight.resolveAction(() =>
		s.owner.onHurt(s.enemies[0], 'test', s.owner.getHp(), ctx, { source: 'buff' }),
	);
	assert.ok(s.fight.hasUnit(s.owner.uid));
});

// 本地指令可省略turn，但上一轮残留的输入不能在临时宠物先手时被误认为本轮新指令。
test('temp summon: prior local input without a turn does not override newer attack memory', (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	s.owner.input = { cmd: tb.FightCmdEnum.skill, skill: 101, target: s.enemies[0].uid };
	s.loop.nextTurn();
	s.owner.lastAttackTarget = s.enemies[1].uid;
	assert.equal(
		pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target,
		s.enemies[1].uid,
	);
});

// 临时宠物默认绑定独立的专用FightAI实例，选目标确实委托给AI而不是留在单位派生类。
test('temp summon AI: default ownerAttack AI owns the targeting decision', (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	assert.ok(pet.ai instanceof tb.FightAI);
	assert.equal(pet.ai.getType(), 'ownerAttack');
	s.owner.lastAttackTarget = s.enemies[0].uid;
	t.mock.method(pet.ai, 'findTarget', () => s.enemies[1]);
	assert.equal(
		pet.getActionInput(s.fight.turn, tb.initFightContex(s.fight)).target,
		s.enemies[1].uid,
	);
	assert.equal(Object.hasOwn(tb.FightUnitTempSummon.prototype, 'getActionInput'), false);
	const ai = tb.createAI({ name: 'ownerAttack测试配置', id: 0, type: 'ownerAttack' });
	assert.ok(ai instanceof tb.FightAIOwnerAttack);
	assert.notEqual(ai, pet.ai);
});

// 临时宠物更换AI及离场时复用FightAI监听清理，不能把同一AI实例共享给第二只宠物。
test('temp summon AI: replacement and dismissal unbind AI listeners', (t) => {
	const s = setup(t);
	const { pet } = s.summon();
	let calls = 0;
	class ListeningAI extends tb.FightAI {
		constructor() {
			super({ name: 'test测试配置', id: 0, type: 'test' });
		}
		override onAdded(unit: tb.FightUnit) {
			this.listen(unit, 'hurt', () => {
				calls++;
			});
		}
		findTarget() {
			return s.enemies[0];
		}
	}
	const ai = new ListeningAI();
	pet.setAI(ai);
	pet.emitContext('hurt', tb.initFightContex(s.fight), s.enemies[0], 1, undefined);
	assert.equal(calls, 1);
	pet.setAI({ name: 'ownerAttack测试配置', id: 0, type: 'ownerAttack' });
	pet.emitContext('hurt', tb.initFightContex(s.fight), s.enemies[0], 1, undefined);
	assert.equal(calls, 1);
	pet.setAI(ai);
	const { pet: next } = s.summon();
	pet.emitContext('hurt', tb.initFightContex(s.fight), s.enemies[0], 1, undefined);
	assert.equal(calls, 1);
	next.setAI(ai);
	const spare = new tb.FightUnitTempSummon(
		564,
		Object.assign(new tb.FightAttr(), structuredClone(next.attrOri)),
		{ name: '另一临时宠物' },
	);
	assert.throws(() => spare.setAI(ai), /cannot be shared/);
});

// 攻击记忆现在由所有FightUnit共用，同场重绑保留，换新战斗必须清空，UID为0也有效。
test('unit attack memory: shared field resets only when binding another fight', (t) => {
	const s = setup(t);
	const other = new tb.Fight(462, s.fight.xls, 0);
	for (const unit of [s.owner, s.old, s.enemies[0]]) {
		unit.lastAttackTarget = 0;
		unit.setFight(s.fight, unit.side);
		assert.equal(unit.lastAttackTarget, 0);
		unit.setFight(other, unit.side);
		assert.equal(unit.lastAttackTarget, undefined);
	}
});
