import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as tb from '../../../src';
import { ZeroBaseAttack, ZeroFinalAttack } from '../../../src/fight/FightAttr';
import { skillFBack } from '../../../src/fight/Skills/FightBack';
import * as path from 'node:path';

function attr(shield?: any) {
	const group = () => ({
		base: { ...ZeroBaseAttack(), hit: 100, attack: 100 },
		next: ZeroBaseAttack(),
		kill: ZeroBaseAttack(),
		spread: ZeroBaseAttack(),
		fback: ZeroBaseAttack(),
		final: ZeroFinalAttack(),
	});
	return Object.assign(new tb.FightAttr(), {
		point: { hp: 1000, hpMax: 1000, mp: 100, mpMax: 100 },
		speed: 100,
		grade: 1,
		physic: group(),
		magic: group(),
		heal: ZeroBaseAttack(),
		poison: ZeroBaseAttack(),
		shield,
	});
}

function setup(
	t: import('node:test').TestContext,
	dieStay?: boolean,
	shield?: any,
	Loop:
		| typeof tb.FightLoopWest
		| typeof tb.FightLoopPC
		| typeof tb.FightLoopYanYu = tb.FightLoopWest,
) {
	const original = { ...tb.getFightGlobalData() };
	t.after(() => tb.setFightGlobalData(original));
	tb.initSkills([
		{
			id: 992000,
			name: '规则测试默认技能',
			magic: false,
			rand: 1,
			nofback: true,
			sel: { target: tb.TargetSelectEnum.enemy },
			attack: {},
			final: {},
		},
	]);
	tb.setFightGlobalData({
		allShieldBreak: false,
		jiqi: false,
		defaultAttackSkill: 992000,
		defaultProtectSkill: 992000,
		defaultFBackSkill: 992000,
	});
	const fight = new tb.Fight(
		992001,
		{ id: 1, runaway: false, runawayGrade: 0, deathPenalty: 0, winRecover: 0, winReward: 0 },
		0,
	);
	const actor = new tb.FightUnitUser(0, attr(), { name: '玩家' });
	const monster = new tb.FightUnitMonster(1, attr(shield), {
		name: '怪物',
		...(dieStay === undefined ? {} : { dieStay }),
	});
	const ally = new tb.FightUnitMonster(2, attr(), { name: '存活怪物', dieStay: true });
	const sides: [tb.FightSide, tb.FightSide] = [new tb.FightSide(), new tb.FightSide()];
	sides[0].units.push(actor);
	sides[1].units.push(monster, ally);
	for (const unit of [actor, monster, ally]) unit.setPos(unit.uid);
	fight.createMap(5, 1);
	fight.createSide(...sides);
	const loop = new Loop(fight);
	const client = new tb.FightClient();
	loop.onMsg((msgs) => client.onMsg(JSON.parse(JSON.stringify(msgs))));
	loop.start();
	t.after(() => loop.end());
	return { fight, actor, monster, ally, loop, client };
}

function buff(id: number, extra = {}): tb.BuffData {
	return {
		id,
		name: `规则Buff${id}`,
		desc: '',
		magic: false,
		attackType: 'base',
		attack: {},
		final: {},
		status: [] as string[],
		tags: [] as string[],
		lastTurn: 0,
		times: 0,
		overlap: tb.OverlapEnum.REPLACE,
		...extra,
	} as tb.BuffData;
}

for (const dieStay of [undefined, false, true]) {
	// 怪物死亡默认离场；显式dieStay=true保留尸体，离场同步客户端并取消其全部行动。
	test(`monster death: dieStay=${dieStay} determines corpse retention`, (t) => {
		const s = setup(t, dieStay);
		s.loop.nextTurn();
		const ctx = tb.initFightContex(s.fight);
		s.fight.resolveAction(() => s.monster.onHurt(s.actor, 'test', 1000, ctx));
		s.loop.bcMsg(ctx.msgs);
		assert.equal(s.monster.isDied(), true);
		assert.equal(s.fight.getUnitById(1), dieStay ? s.monster : undefined);
		assert.equal(ctx.msgs.filter((m) => m[0] === 'dismiss').length, dieStay ? 0 : 1);
		if (!dieStay) {
			assert.ok(
				ctx.msgs.findIndex((m) => m[0] === 'die') <
					ctx.msgs.findIndex((m) => m[0] === 'dismiss'),
			);
			assert.ok(!s.loop.actions.some((a) => a.unit === s.monster));
		}
		assert.equal(s.client.checkSame(s.fight), true);
	});
}

// 死亡离场不能截断普通反伤或提前判胜负，且保留当前技能目标上下文；玩家死亡仍留场。
test('monster death: dismissal preserves reactions, action target and mutual-death outcome', (t) => {
	const s = setup(t, false);
	const remove = tb.initFightContex(s.fight);
	s.fight.exeDismiss(s.actor, s.ally.uid, remove);
	s.loop.bcMsg(remove.msgs);
	s.actor.attr.point.hp = 50;
	s.monster.attr.point.hp = 100;
	s.monster.attr.magic.final.dbackP = 1;
	const id = 992020;
	tb.initSkills([
		{
			id,
			name: '死亡反应链',
			magic: true,
			rand: 1,
			nofback: true,
			noblood: true,
			sel: { target: tb.TargetSelectEnum.enemy },
			attack: {},
			final: {},
		},
	]);
	s.actor.addSkill(id, 0);
	const ctx = s.fight.processUnit(s.actor, { cmd: tb.FightCmdEnum.skill, skill: id, target: 1 });
	assert.equal(ctx.defend, s.monster);
	assert.ok(ctx.msgs.some((m) => m[0] === 'hurt' && m[1] === 'dback'));
	assert.equal(s.fight.getUnitById(1), undefined);
	assert.equal(s.fight.getUnitById(0), s.actor);
	assert.equal(s.actor.getHp(), 0);
	assert.equal(s.fight.result, tb.FightResultEnum.draw);
	s.loop.bcMsg(ctx.msgs);
	assert.equal(s.client.checkSame(s.fight), true);
});

// 怪物表显式导出dieStay，XLS组队保留false与true，不把配置只停留在表格上。
test('monster data: dieStay is exported and reaches instantiated monsters', () => {
	const tables: XlsTestTables = tb.initAllDatas(
		path.resolve(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	for (const row of Object.values(tables.monster)) assert.equal(typeof row.dieStay, 'boolean');
	let uid = 993000;
	tb.initFightXls(
		tables,
		() => uid++,
		() => 0.5,
	);
	const row = tables.side[11002];
	const first = tb.createSideByXls(row.id);
	assert.ok(first.units.every((unit) => unit.dieStay === false));
	tables.monster[row.unitAttrs[0]].dieStay = true;
	const second = tb.createSideByXls(row.id);
	assert.equal(second.units[0].dieStay, true);
	assert.equal(first.units[0].dieStay, false);
});

for (const state of ['rest', 'shield']) {
	// 行动中休息或破盾的怪物移除全部剩余行动和客户端行动条，玩家的休息机会仍保留。
	test(`action bar: ${state} removes monster opportunities and synchronizes sort`, (t) => {
		const s = setup(t, true, state === 'shield' ? 1 : undefined);
		s.monster.setExtraActions([[0.5, 0]]);
		s.loop.nextTurn();
		const ctx = tb.initFightContex(s.fight);
		if (state === 'rest') {
			tb.initBuffs([buff(992010, { status: ['休息'], notRemove: true, lastTurn: 2 })]);
			s.monster.addBuff(s.actor, 'test', 992010, 1, ctx);
			s.actor.addBuff(s.actor, 'test', 992010, 1, ctx);
		} else {
			s.fight.resolveAction(() =>
				s.monster.onHurt(s.actor, 'test', 1, ctx, { weakPoint: true }),
			);
		}
		s.loop['refreshActionOrder'](ctx);
		assert.ok(!s.loop.actions.some((a) => a.unit === s.monster));
		assert.ok(s.loop.actions.some((a) => a.unit === s.actor));
		assert.ok(ctx.msgs.some((m) => m[0] === 'sort' && !m[1].includes(1)));
		s.loop.bcMsg(ctx.msgs);
		assert.ok(!s.client.sort.includes(1));
		assert.equal(s.client.checkSame(s.fight), true);
	});
}

// 回合前状态结算后排除仍休息的怪物，普通眩晕不被当作不可恢复的破盾眩晕。
test('action bar: initial rest is excluded but ordinary stun remains', (t) => {
	const s = setup(t, true);
	tb.initBuffs([
		buff(992011, { status: ['休息'], notRemove: true }),
		buff(992012, { status: ['眩晕'] }),
	]);
	const ctx = tb.initFightContex(s.fight);
	s.monster.addBuff(s.actor, 'test', 992011, 1, ctx);
	s.ally.addBuff(s.actor, 'test', 992012, 1, ctx);
	s.loop.bcMsg(ctx.msgs);
	s.loop.nextTurn();
	s.loop.processBeforeTurn(s.fight.turn, tb.initFightContex(s.fight));
	assert.ok(!s.loop.processUnits.includes(s.monster));
	assert.ok(s.loop.processUnits.includes(s.ally));
});

for (const Loop of [tb.FightLoopPC, tb.FightLoopWest, tb.FightLoopYanYu]) {
	// 循环取行动时最后一个怪物机会被过滤，应正常结束本轮，不能空队列取unit后误判战斗失败。
	test(`action bar: ${Loop.name} tolerates removing its final pending action`, async (t) => {
		const s = setup(t, true, undefined, Loop);
		const errors: unknown[] = [];
		s.loop.onError = (error) => errors.push(error);
		s.loop.nextTurn();
		if (Loop === tb.FightLoopYanYu)
			await s.loop.waitInput(s.fight.turn, tb.initFightContex(s.fight));
		s.loop.processUnits = [s.monster];
		tb.initBuffs([buff(992017, { status: ['休息'], notRemove: true })]);
		const ctx = tb.initFightContex(s.fight);
		s.monster.addBuff(s.actor, 'test', 992017, 1, ctx);
		s.loop.bcMsg(ctx.msgs);
		await s.loop.processOneTurn(s.fight.turn);
		assert.deepEqual(errors, []);
		assert.equal(s.fight.result, tb.FightResultEnum.ongoing);
		assert.equal(s.loop.actions.length, 0);
	});
}

// 破盾眩晕只使防御者不能闪避、招架，反击仍读取自己的概率，不因ctx.blocked改变。
test('shield stun: physical attacks hit and cannot be parried', (t) => {
	const s = setup(t, true, 1);
	s.monster.attr.shield = 0;
	s.monster.attr.physic.base.dodge = 1000;
	s.monster.attr.physic.base.parry = 1;
	const skill = new tb.FightSkill(
		{
			id: 992013,
			name: '破盾命中',
			magic: false,
			rand: 1,
			sel: { target: tb.TargetSelectEnum.enemy },
			attack: {},
		} as tb.SkillData,
		0,
	);
	skill.mergeAttack(s.actor.attr.physic.base, s.actor.attr.physic.final);
	s.fight.random = () => {
		throw new Error('破盾眩晕不应抽命中和格挡');
	};
	assert.equal(skill.physicHitTest(s.fight, s.monster), true);
	assert.equal(skill.physicParryTest(s.fight, s.actor, s.monster), false);
});

// 不屈等记录属于战斗内单位，重启同场循环不能刷新机会，只有绑定新战斗才清空。
test('unit used: restarting the same battle driver does not reset history', (t) => {
	const s = setup(t, true);
	s.monster.addUsed('buqu');
	assert.equal(s.monster.getUsed('buqu'), 1);
	s.monster.addUsed('other', 2);
	assert.equal(s.monster.getUsed('other'), 2);
	s.loop.end();
	s.loop.start();
	assert.equal(s.monster.getUsed('buqu'), 1);
	assert.equal(s.monster.getUsed('other'), 2);
});

// 同场重复绑定不清空used，单位转入另一场战斗时立即清空，未启动循环也适用。
test('unit used: binding a new battle resets history but rebinding the current battle does not', (t) => {
	const s = setup(t, true);
	s.monster.addUsed('buqu');
	s.monster.setFight(s.fight, 1);
	assert.equal(s.monster.getUsed('buqu'), 1);
	const next = new tb.Fight(992002, s.fight.xls, 0);
	s.monster.setFight(next, 1);
	assert.equal(s.monster.getUsed('buqu'), 0);
});

// 越战越勇仍保留省略配置的协战默认增伤，不能因字段合并直接读取undefined。
test('damage by use: omitted growth configuration keeps documented defaults', (t) => {
	const s = setup(t, true);
	tb.initBuffs([buff(992014, { class: 'damageByUse' })]);
	const ctx = tb.initFightContex(s.fight);
	assert.ok(s.actor.addBuff(s.actor, 'test', 992014, 1, ctx));
});

// 次数增伤Buff最后一次仍提供加成，随后消耗并解绑，单位历史计数继续保留。
test('damage by use: the final use expires after contributing its bonus', (t) => {
	const s = setup(t, true);
	tb.initBuffs([
		buff(992015, {
			class: 'damageByUse',
			times: 1,
			damageUse: { type: 'support', rate: 0.05, max: 0.5 },
		}),
	]);
	const ctx = tb.initFightContex(s.fight);
	s.actor.addBuff(s.actor, 'test', 992015, 1, ctx);
	const skill = new tb.FightSkill(
		{
			id: 992016,
			name: '协战计数',
			magic: false,
			rand: 1,
			sel: { target: tb.TargetSelectEnum.enemy },
			attack: {},
		} as tb.SkillData,
		0,
	);
	assert.equal(s.actor.recordSkillUse(skill, ctx, 'support'), 0.05);
	assert.equal(s.actor.findBuff(992015), undefined);
	assert.equal(s.actor.getSkillTypeUseCount('support'), 1);
	assert.equal(s.actor.contextEmitter.listenerCount('useSkill'), 0);
});

// 双行动条在回合开始复制已生成的下轮记录，当前出队不会消费下轮，速度变化同时排序。
test('action bars: next queue survives consumption and is promoted with its records', (t) => {
	const s = setup(t, true);
	s.loop.nextTurn();
	assert.equal(s.loop.nextActions.length, 3);
	const next = s.loop.nextActions.map((a) => ({ id: a.id, uid: a.unit.uid }));
	s.loop['takeAction']();
	assert.equal(s.loop.actions.length, 2);
	assert.deepEqual(
		s.loop.nextActions.map((a) => ({ id: a.id, uid: a.unit.uid })),
		next,
	);
	s.loop.nextTurn();
	assert.deepEqual(
		s.loop.actions.map((a) => ({ id: a.id, uid: a.unit.uid })),
		next,
	);
	assert.ok(s.loop.nextActions.every((a) => !s.loop.actions.some((b) => b.id === a.id)));
	assert.deepEqual(
		s.client.nextSort,
		s.loop.nextActions.map((a) => a.unit.uid),
	);
	s.loop['takeAction']();
	s.actor.attr.speed = 10000;
	s.loop.onChangeSpeed(s.actor);
	assert.equal(s.loop.nextActions[0].unit, s.actor);
	assert.equal(s.client.nextSort[0], s.actor.uid);
});

// 破盾只取消本轮行动，下轮已排定的行动保留，回盾后可以恢复出手。
test('action bars: shield stun removes current actions but preserves next round', (t) => {
	const s = setup(t, true, 1);
	s.loop.nextTurn();
	s.monster.attr.shield = 0;
	s.monster['lastShieldBreakTurn'] = s.fight.turn;
	s.loop['refreshActionOrder']();
	assert.ok(!s.loop.actions.some((a) => a.unit === s.monster));
	assert.ok(s.loop.nextActions.some((a) => a.unit === s.monster));
	s.loop.nextTurn();
	s.loop.processBeforeTurn(s.fight.turn, tb.initFightContex(s.fight));
	assert.ok(s.loop.actions.some((a) => a.unit === s.monster));
});

// 回合末事件改变已行动单位的速度，也必须立即同步排定的下回合行动条。
test('action bars: after-turn speed changes reorder next actions immediately', (t) => {
	const s = setup(t, true);
	s.actor.attr.speed = 1;
	s.loop.nextTurn();
	while (s.loop.actions.length) s.loop['takeAction']();
	s.actor.onContex('afterTurn', () => {
		s.actor.attr.speed = 10000;
	});
	const ctx = tb.initFightContex(s.fight);
	s.loop.processAfterTurn(s.fight.turn, ctx);
	s.loop.bcMsg(ctx.msgs);
	assert.equal(s.loop.nextActions[0].unit, s.actor);
	assert.equal(s.client.nextSort[0], s.actor.uid);
});

// 上轮保护指令不能污染下一轮尚未收指令的行动顺序，两条队列只按当前速度排列。
test('action bars: west resets prior-turn protect priority when promoting', (t) => {
	const s = setup(t, true);
	s.loop.nextTurn();
	s.actor.attr.speed = 10000;
	s.monster.input = { cmd: tb.FightCmdEnum.protect, target: s.ally.uid };
	s.loop.sortUnitsByProcess(true);
	s.loop.nextTurn();
	s.loop.processBeforeTurn(s.fight.turn, tb.initFightContex(s.fight));
	assert.equal(s.loop.actions[0].unit, s.actor);
});

// 模板额外行动每回合生成，本回合临时插队不带入下回合，复制后的指令也不共享对象。
test('action bars: template extras repeat but inserted actions stay in their round', (t) => {
	const s = setup(t, true);
	s.monster.addSkill(992000, 0);
	s.monster.setExtraActions([[0.5, 992000]]);
	s.loop.nextTurn();
	assert.equal(s.loop.nextActions.filter((a) => a.unit === s.monster).length, 2);
	const next = s.loop.nextActions.map((a) => a.id);
	assert.equal(
		s.loop.insertAction(s.actor, { cmd: tb.FightCmdEnum.attack }, tb.InsertActionPos.first),
		true,
	);
	assert.deepEqual(
		s.loop.nextActions.map((a) => a.id),
		next,
	);
	const futureExtra = s.loop.nextActions.find((a) => a.extraAction);
	s.loop.nextTurn();
	assert.deepEqual(
		s.loop.actions.map((a) => a.id),
		next,
	);
	const currentExtra = s.loop.actions.find((a) => a.id === futureExtra.id);
	assert.notEqual(currentExtra, futureExtra);
	assert.notEqual(currentExtra.input, futureExtra.input);
});

// 回合前先处理的单位死亡离场，不能提前删掉尚未处理回盾的其他怪物行动。
test('action bars: before-turn dismissal does not remove pending shield recovery', (t) => {
	const s = setup(t, true, 1);
	s.loop.nextTurn();
	s.monster.attr.shield = 0;
	s.monster['lastShieldBreakTurn'] = s.fight.turn;
	s.loop['refreshActionOrder']();
	s.loop.nextTurn();
	s.ally.dieStay = false;
	const before = s.actor.processBeforeTurn.bind(s.actor);
	s.actor.processBeforeTurn = (turn, ctx) => {
		before(turn, ctx);
		s.ally.onHurt(s.actor, '周期伤害', 1000, ctx);
	};
	s.loop.processBeforeTurn(s.fight.turn, tb.initFightContex(s.fight));
	assert.equal(s.monster.attr.shield, 1);
	assert.ok(s.loop.actions.some((a) => a.unit === s.monster));
});

for (const pos of [
	tb.InsertActionPos.first,
	tb.InsertActionPos.last,
	tb.InsertActionPos.afterSelf,
	tb.InsertActionPos.random,
]) {
	// 下回合插队只修改下轮队列，位置与自身锚点属于下轮，切换后沿用同一行动记录。
	test(`insert action: next round position ${pos} uses its own queue`, (t) => {
		const s = setup(t, true);
		s.actor.attr.speed = 10000;
		s.loop.nextTurn();
		s.loop['takeAction']();
		const current = s.loop.actions.map((a) => a.id);
		const before = s.loop.nextActions.map((a) => a.id);
		let draws = 0;
		s.fight.random = () => {
			draws++;
			return 0.5;
		};
		const ctx = tb.initFightContex(s.fight);
		const input = { cmd: tb.FightCmdEnum.attack };
		assert.equal(s.fight.insertAction(s.actor, input, pos, undefined, ctx, true), true);
		input.cmd = tb.FightCmdEnum.defend;
		assert.deepEqual(
			s.loop.actions.map((a) => a.id),
			current,
		);
		const action = s.loop.nextActions.find((a) => !before.includes(a.id));
		assert.ok(action);
		assert.equal(action.input.cmd, tb.FightCmdEnum.attack);
		const index = s.loop.nextActions.indexOf(action);
		if (pos === tb.InsertActionPos.first) assert.equal(index, 0);
		if (pos === tb.InsertActionPos.last) assert.equal(index, before.length);
		if (pos === tb.InsertActionPos.afterSelf) assert.equal(index, 1);
		if (pos === tb.InsertActionPos.random) assert.equal(index, 2);
		assert.equal(draws, pos === tb.InsertActionPos.random ? 1 : 0);
		s.loop.bcMsg(ctx.msgs);
		assert.ok(s.client.nextActions.some((a) => a.id === action.id));
		s.loop.nextTurn();
		assert.ok(s.loop.actions.some((a) => a.id === action.id));
		assert.ok(!s.loop.nextActions.some((a) => a.id === action.id));
	});
}

// 回合轴配置nextTurn时安排下一轮额外技能；同一边界不重复，默认仍插入本轮。
test('turn rule: nextTurn schedules one extra skill in the selected round', (t) => {
	const s = setup(t, true);
	s.monster.addSkill(992000, 0);
	s.loop.nextTurn();
	const rule = new tb.FightRuleTurn({
		type: 'turn',
		everyTurn: 1,
		skill: 992000,
		pos: tb.InsertActionPos.first,
		nextTurn: true,
	});
	rule.startFight(s.monster);
	const ctx = tb.initFightContex(s.fight);
	rule.beforeTurn(s.monster, s.fight.turn, ctx);
	rule.beforeTurn(s.monster, s.fight.turn, ctx);
	assert.equal(s.loop.actions.filter((a) => a.inserted).length, 0);
	assert.equal(s.loop.nextActions.filter((a) => a.inserted).length, 1);
	assert.equal(s.loop.nextActions[0].input.skill, 992000);
});

// 下回合倍率插队随变速排序；可按独立ID取消，不能改变本轮或把预算还给目标回合。
test('insert action: next-round speed sorting, cancellation and limit share the destination queue', (t) => {
	const s = setup(t, true);
	s.loop.nextTurn();
	const before = s.loop.actions.map((a) => a.id);
	const ctx = tb.initFightContex(s.fight);
	assert.equal(
		s.fight.insertAction(s.actor, { cmd: tb.FightCmdEnum.attack }, undefined, 10, ctx, true),
		true,
	);
	const action = s.loop.nextActions.find((a) => a.inserted);
	assert.equal(s.loop.nextActions[0].id, action.id);
	s.monster.attr.speed = 10000;
	s.loop.onChangeSpeed(s.monster);
	assert.equal(s.loop.nextActions[0].unit, s.monster);
	assert.ok(s.loop.nextActions.findIndex((a) => a.id === action.id) > 0);
	assert.equal(s.loop.cancelAction(action.id), true);
	assert.equal(s.loop.cancelAction(action.id), false);
	assert.ok(!s.client.nextActions.some((a) => a.id === action.id));
	for (let i = 0; i < 63; i++) {
		assert.equal(
			s.fight.insertAction(
				s.actor,
				{ cmd: tb.FightCmdEnum.attack },
				tb.InsertActionPos.last,
				undefined,
				ctx,
				true,
			),
			true,
		);
	}
	assert.throws(
		() =>
			s.fight.insertAction(
				s.actor,
				{ cmd: tb.FightCmdEnum.attack },
				tb.InsertActionPos.last,
				undefined,
				ctx,
				true,
			),
		/Action insertion limit/,
	);
	assert.equal(
		s.fight.insertAction(s.actor, { cmd: tb.FightCmdEnum.attack }, tb.InsertActionPos.last),
		true,
	);
	assert.equal(s.loop.actions.length, before.length + 1);
});

// 下回合插队仍需当前合法技能，停止战斗后不能写入任何队列。
test('insert action: next round keeps validation and stopped-loop rejection', (t) => {
	const s = setup(t, true);
	s.loop.nextTurn();
	const length = s.loop.nextActions.length;
	assert.equal(
		s.fight.insertAction(
			s.actor,
			{ cmd: tb.FightCmdEnum.skill, skill: 999999 },
			undefined,
			1,
			undefined,
			true,
		),
		false,
	);
	assert.equal(s.loop.nextActions.length, length);
	s.loop.end();
	assert.equal(
		s.fight.insertAction(
			s.actor,
			{ cmd: tb.FightCmdEnum.attack },
			undefined,
			1,
			undefined,
			true,
		),
		false,
	);
	assert.equal(s.loop.nextActions.length, 0);
});

// 宿主手动建立当前队列时，首次向下回合插队应先建立下轮基础记录，不能切换时丢失。
test('insert action: manually initialized current queue can schedule the first next queue', (t) => {
	const s = setup(t, true);
	s.loop.processUnits = s.fight.getAllUnits();
	assert.equal(
		s.fight.insertAction(
			s.actor,
			{ cmd: tb.FightCmdEnum.attack },
			tb.InsertActionPos.first,
			undefined,
			undefined,
			true,
		),
		true,
	);
	assert.equal(s.loop.nextActions.length, 4);
	const action = s.loop.nextActions.find((a) => a.inserted);
	s.loop.nextTurn();
	assert.ok(s.loop.actions.some((a) => a.id === action.id));
});
