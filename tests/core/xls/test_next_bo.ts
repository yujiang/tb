import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as tb from '../../../src';
import type { XlsTestTables } from '../../fixtures/xls_test_tables';

function setup() {
	const data = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	tb.setFightGlobalData({ ...data.fight_global[371], allShieldBreak: false });
	data.side[352].nextBo = 400;
	data.side[400] = { ...data.side[352], id: 400, nextBo: 401 };
	data.side[401] = { ...data.side[352], id: 401, nextBo: 0 };
	const fight = new tb.Fight(1, {} as tb.FightData, 0);
	tb.initFightXls(
		data,
		() => fight.random());
	const players = tb.createSideByXls(351);
	const monsters = tb.createSideByXls(352);
	fight.createSide(players, monsters);
	const loop = new tb.FightLoopPC(fight);
	const client = new tb.FightClient();
	client.bindFightLoop(loop);
	const messages: tb.fightMsg[] = [];
	loop.onMsg((msgs) =>
		messages.push(
			...(typeof msgs[0] === 'string' ? [msgs as tb.fightMsg] : (msgs as tb.fightMsg[])),
		),
	);
	loop.start();
	return { data, fight, loop, client, messages, players, monsters };
}

function killSide(s: ReturnType<typeof setup>, side = 1) {
	const ctx = tb.initFightContex(s.fight);
	const attacker = s.fight.getSideUnits(1 - side)[0];
	s.fight.resolveAction(() => {
		for (const unit of [...s.fight.getSideUnits(side)])
			unit.onHurt(attacker, 'test', 1000000, ctx);
	});
	s.loop.bcMsg(ctx.msgs);
}

// 表格创建队伍应携带下一波配置，未全灭时不提前换波。
test('waves: xls carries nextBo without replacing living units', () => {
	const s = setup();
	try {
		assert.equal(s.monsters.nextBo, 400);
		s.fight.checkOutcome();
		assert.equal(s.fight.getSide(1), s.monsters);
		assert.equal(s.fight.isEnd(), false);
	} finally {
		s.loop.end();
	}
});

// 全灭在完整动作后连续生成后续波次，客户端收到新单位，旧队列清除且新单位下一回合行动，末波全灭才结束。
test('waves: replace defeated side and synchronize client through the final wave', () => {
	const s = setup();
	try {
		s.loop.nextTurn();
		const old = [...s.monsters.units];
		let left = 0;
		for (const unit of old) {
			const leave = unit.leaveFight.bind(unit);
			unit.leaveFight = () => {
				left++;
				leave();
			};
		}
		killSide(s);
		assert.equal(s.fight.isEnd(), false);
		assert.ok(s.fight.getSideUnits(1).every((unit) => !old.includes(unit) && !unit.isDied()));
		assert.equal(left, old.length);
		assert.equal(s.fight.getSide(1).nextBo, 401);
		assert.ok(s.loop.actions.every((action) => action.unit.side === 0));
		assert.ok(s.loop.nextActions.every((action) => !old.includes(action.unit)));
		assert.ok(s.loop.nextActions.some((action) => action.unit.side === 1));
		assert.equal(s.client.checkSame(s.fight), true);
		assert.ok(s.messages.some((msg) => msg[0] === 'nextBo' && msg[1] === 400));
		s.loop.nextTurn();
		killSide(s);
		assert.equal(s.fight.isEnd(), false);
		assert.equal(s.client.checkSame(s.fight), true);
		killSide(s);
		assert.equal(s.fight.result, tb.FightResultEnum.attack);
	} finally {
		s.loop.end();
	}
});
// 普通技能结算返回换波与完整建队消息，后续广播仍能保持客户端状态一致。
test('waves: execution returns creation messages and real PC loop finishes all waves', async () => {
	const s = setup();
	tb.initSkills([
		{
			id: 450,
			name: '清场',
			magic: true,
			rand: 1,
			sel: { target: tb.TargetSelectEnum.enemy, num: 20 },
			attack: { attack: 1000000 },
			final: {},
		},
	]);
	const actor = s.players.units[0];
	actor.addSkill(450, 1);
	const result = s.fight.processUnit(actor, { cmd: tb.FightCmdEnum.skill, skill: 450 });
	assert.equal(s.fight.isEnd(), false);
	assert.ok(result.msgs.some((msg) => msg[0] === 'nextBo' && msg[1] === 400));
	assert.ok(result.msgs.some((msg) => msg[0] === 'side' && msg[1] === 1 && msg[2].length > 0));
	s.loop.bcMsg(result.msgs);
	assert.equal(s.client.checkSame(s.fight), true);
	s.loop.end();

	const run = setup();
	for (const unit of run.players.units) {
		unit.addSkill(450, 1);
		unit.attrOri.speed = 100000;
		unit.calcAttr();
	}
	run.loop.on('input', (unit: tb.FightUnit) =>
		run.loop.onInput(unit.uid, {
			cmd: tb.FightCmdEnum.skill,
			skill: 450,
		}),
	);
	assert.equal(await run.loop.run(), tb.FightResultEnum.attack);
	assert.equal(run.messages.filter((msg) => msg[0] === 'nextBo').length, 2);
	assert.equal(run.client.checkSame(run.fight), true);
});
