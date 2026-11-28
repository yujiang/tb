const assert = require('node:assert/strict');
const { test } = require('node:test');
const tb = require('../bin-debug');
const { ZeroBaseAttack, ZeroFinalAttack } = require('../bin-debug/fight/FightAttr');
const { skillFBack } = require('../bin-debug/fight/Skills/FightBack');
const path = require('node:path');

function attr(shield) {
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

function setup(t, dieStay, shield, Loop = tb.FightLoopWest) {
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
	const sides = [new tb.FightSide(), new tb.FightSide()];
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

function buff(id, extra = {}) {
	return {
		id,
		name: `规则Buff${id}`,
		desc: '',
		magic: false,
		attackType: 'base',
		attack: {},
		final: {},
		status: [],
		tags: [],
		lastTurn: 0,
		times: 0,
		overlap: tb.OverlapEnum.REPLACE,
		...extra,
	};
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
	const tables = tb.initAllDatas(path.resolve(__dirname, '../resource/assets/json'));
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
	tables.monster[row.ids[0]].dieStay = true;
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
		s.loop.refreshActionOrder(ctx);
		assert.ok(!s.loop.actions.some((a) => a.unit === s.monster));
		assert.ok(s.loop.actions.some((a) => a.unit === s.actor));
		assert.ok(ctx.msgs.some((m) => m[0] === 'sort' && !m[1].includes(1)));
		s.loop.bcMsg(ctx.msgs);
		assert.ok(!s.client.sort.includes(1));
		assert.equal(s.client.checkSame(s.fight), true);
	});
}

// 已休息怪物在建立本轮队列时也直接排除，普通眩晕不被当作不可恢复的破盾眩晕。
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
	assert.ok(!s.loop.processUnits.includes(s.monster));
	assert.ok(s.loop.processUnits.includes(s.ally));
});

for (const Loop of [tb.FightLoopPC, tb.FightLoopWest, tb.FightLoopYanYu]) {
	// 循环取行动时最后一个怪物机会被过滤，应正常结束本轮，不能空队列取unit后误判战斗失败。
	test(`action bar: ${Loop.name} tolerates removing its final pending action`, async (t) => {
		const s = setup(t, true, undefined, Loop);
		const errors = [];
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
		},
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
		},
		0,
	);
	assert.equal(s.actor.recordSkillUse(skill, ctx, 'support'), 0.05);
	assert.equal(s.actor.findBuff(992015), undefined);
	assert.equal(s.actor.getSkillTypeUseCount('support'), 1);
	assert.equal(s.actor.contextEmitter.listenerCount('useSkill'), 0);
});
