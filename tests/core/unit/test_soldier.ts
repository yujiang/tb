import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as tb from '../../../src';
function data() {
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	tables.soldier = {
		9101: { ...tables.summon[9001], id: 9101, name: '护卫', attr: 6031, aiId: 4001 },
		9102: { ...tables.summon[9002], id: 9102, name: '术士', attr: 6032, aiId: 4003 },
	};
	tables.attr[6031] = { ...tables.attr[6001], id: 6031, type: 'soldier' };
	tables.attr[6032] = { ...tables.attr[6002], id: 6032, type: 'soldier' };
	tables.user[8001] = { ...tables.user[8001], fightSoldiers: [9101, 9102], zhen: 19901 };
	tables.zhen[19901] = { id: 19901, name: '非方形佣兵阵', mapsize: [2, 4], pos: [6, 4, 0] };
	return tables;
}
function side(tables: XlsTestTables, id = 11004) {
	let uid = 0;
	tb.initFightXls(
		tables,
		() => uid++,
		() => 0.5,
	);
	return tb.createSideByXls(id);
}

// 单人玩家与两名战士共用玩家zhen；宠物避开保留阵位，UID独立，战士归属于玩家。
test('soldier: single-user formation seats owner and soldiers before placing pet', () => {
	const tables = data();
	const result = side(tables);
	assert.deepEqual(result.mapsize, [2, 4]);
	assert.deepEqual(
		result.units.map((u) => u.pos),
		[6, 4, 0, 7],
	);
	assert.equal(result.units.filter((u) => u.isSoldier()).length, 2);
	assert.ok(result.units[1] instanceof tb.FightUnitSoldier);
	assert.equal(result.units[1].user, result.units[0].uid);
	assert.equal((result.units[2] as tb.FightUnitSummon).user, result.units[0].uid);
	assert.ok(result.units[1].ai instanceof tb.FightAI);
	assert.equal(result.units[1].ai.getSkillId(), 1001);
	assert.equal(new Set(result.units.map((u) => u.uid)).size, 4);
	assert.notEqual(result.units[1].attr, result.units[2].attr);
});

// 多人user队伍忽略个人的战士与阵法，继续按side.zhen排布玩家和普通宠物。
test('soldier: multi-user parties do not expand personal soldiers or personal formations', () => {
	const result = side(data(), 11001);
	assert.deepEqual(result.mapsize, [5, 5]);
	assert.equal(result.units.filter((u) => u.isSoldier()).length, 0);
	assert.deepEqual(
		result.units.filter((u) => u.isUser()).map((u) => u.pos),
		[10, 11, 12],
	);
});

for (const [type, expected] of [
	['west', false],
	['pc', true],
	['yanyu', true],
] as const) {
	// 战士输入资格只取FightGlobalData.loopType：PC和烟雨可收指令，西游自动行动。
	test(`soldier: loopType=${type} controls input eligibility`, (t) => {
		const original = { ...tb.getFightGlobalData() };
		t.after(() => tb.setFightGlobalData(original));
		tb.setFightGlobalData({ loopType: type });
		const soldier = side(data()).units.find((u) => u.isSoldier());
		assert.ok(soldier);
		assert.equal(soldier.needInput(), expected);
	});
}

// 阵位不足、重复、越界或模板不存在必须拒绝；相同模板可生成多名独立战士，模板ID0有效。
test('soldier: formation and template validation cover repeats and template zero', () => {
	let tables = data();
	tables.zhen[19901].pos = [6, 4];
	assert.throws(() => side(tables), /too few positions/);
	tables = data();
	tables.zhen[19901].pos = [6, 4, 4];
	assert.throws(() => side(tables), /Occupied position|repeat/);
	tables = data();
	tables.zhen[19901].pos = [6, 4, 8];
	assert.throws(() => side(tables), /Invalid formation position/);
	tables = data();
	tables.user[8001].fightSoldiers = [999999];
	assert.throws(() => side(tables), /Unknown soldier/);
	tables = data();
	tables.soldier[0] = { ...tables.soldier[9101], id: 0 };
	tables.user[8001].fightSoldiers = [0, 0];
	const result = side(tables);
	const soldiers = result.units.filter((u) => u.isSoldier());
	assert.equal(soldiers.length, 2);
	assert.notEqual(soldiers[0].uid, soldiers[1].uid);
	assert.notEqual(soldiers[0].attrOri, soldiers[1].attrOri);
});

function battle(t: import('node:test').TestContext, type: 'pc' | 'west' | 'yanyu') {
	const original = { ...tb.getFightGlobalData() };
	t.after(() => tb.setFightGlobalData(original));
	const tables = data();
	tables.zhen[19901] = { ...tables.zhen[19901], mapsize: [5, 5], pos: [10, 11, 12] };
	tb.setFightGlobalData({ ...tables.fight_global[13001], loopType: type, allShieldBreak: false });
	let uid = 0;
	const fight = new tb.Fight(994001, tables.fight[12001], 0);
	tb.initFightXls(
		tables,
		() => uid++,
		() => fight.random(),
	);
	fight.createSide(tb.createSideByXls(11004), tb.createSideByXls(11002));
	const owner = fight.getSideUnits(0).find((u) => u.isUser());
	const soldiers = fight.getSideUnits(0).filter((u) => u.isSoldier());
	const Loop = { pc: tb.FightLoopPC, west: tb.FightLoopWest, yanyu: tb.FightLoopYanYu }[type];
	const loop = new Loop(fight),
		client = new tb.FightClient();
	loop.onMsg((msgs: any) => client.onMsg(structuredClone(msgs)));
	loop.waitDrawOver = async () => {};
	loop.start();
	loop.nextTurn();
	t.after(() => loop.end());
	return { tables, fight, owner, soldiers, loop, client };
}

// 西游战士不计入待输入数量，不接受网络指令，仍按表中AI执行技能并支付正常费用。
test('soldier: west collects only owner and pet, then executes soldier AI', async (t) => {
	const s = battle(t, 'west');
	const ctx = tb.initFightContex(s.fight);
	const waiting = s.loop.waitInput(1, ctx);
	s.loop.bcMsg(ctx.msgs);
	assert.equal((s.loop as tb.FightLoopWest).input, 2);
	const soldier = s.soldiers[0],
		before = structuredClone(soldier.input),
		mp = soldier.attr.point.mp;
	s.loop.onInput(soldier.uid, { cmd: tb.FightCmdEnum.defend, turn: 1 });
	assert.equal((s.loop as tb.FightLoopWest).inputed, 0);
	assert.deepEqual(soldier.input, before);
	for (const unit of s.fight.getAllUnits().filter((u) => u.needInput()))
		s.loop.onInput(unit.uid, { cmd: tb.FightCmdEnum.defend, turn: 1 });
	await waiting;
	await s.loop.processOneTurn(1);
	assert.equal(soldier.getSkillUseCount(1001), 1);
	assert.equal(soldier.attr.point.mp, mp - 3);
	assert.ok(s.client.checkSame(s.fight));
});

// PC等待玩家、战士及普通宠物；战士按玩家实际提交的技能执行。
test('soldier: pc collects soldier commands and executes submitted skills', async (t) => {
	const s = battle(t, 'pc');
	const inputs: number[] = [];
	s.loop.on('input', (unit: tb.FightUnit) => {
		inputs.push(unit.uid);
		const input = unit.isSoldier()
			? { cmd: tb.FightCmdEnum.skill, skill: 1001, target: s.fight.getSideUnits(1)[0].uid }
			: { cmd: tb.FightCmdEnum.defend };
		assert.equal(s.loop.onInput(unit.uid, input), true);
	});
	await s.loop.processOneTurn(1);
	assert.equal(inputs.length, 4);
	assert.ok(s.soldiers.every((unit) => inputs.includes(unit.uid)));
	assert.equal(s.soldiers[0].getSkillUseCount(1001), 1);
	assert.ok(s.client.checkSame(s.fight));
});

// 烟雨允许战士的即时技能指令，执行后保留其普通行动位；反向修改loopType立即改变指令资格。
test('soldier: yanyu accepts soldier skills while keeping ordinary opportunities', async (t) => {
	const s = battle(t, 'yanyu');
	const ctx = tb.initFightContex(s.fight);
	await s.loop.waitInput(1, ctx);
	s.loop.bcMsg(ctx.msgs);
	const unit = s.soldiers[0],
		mp = unit.attr.point.mp;
	const input = {
		cmd: tb.FightCmdEnum.skill,
		skill: 1001,
		turn: 1,
		target: s.fight.getSideUnits(1)[0].uid,
	};
	assert.equal(await s.loop.onInput(unit.uid, input), true);
	assert.equal(unit.attr.point.mp, mp - 3);
	assert.ok(s.loop.actions.some((a: any) => a.unit === unit));
	tb.setFightGlobalData({ loopType: 'west' });
	assert.equal(unit.needInput(), false);
	assert.equal(await s.loop.onInput(unit.uid, { ...input, skill: 1001 }), false);
});

// 正式soldier表、soldier属性分类、示例玩家和阵型均可加载；注册表支持0号模板。
test('soldier: exported tables and public package exports instantiate the demo party', () => {
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	assert.ok(tables.soldier[9101]);
	assert.equal(tb.getSoldierData(9101), tables.soldier[9101]);
	assert.equal(tables.attr[6031].type, 'soldier');
	const result = side(tables, 11005);
	assert.equal(result.units.filter((u) => u.isSoldier()).length, 2);
	assert.deepEqual(
		result.units.slice(0, 3).map((u) => u.pos),
		tables.zhen[tables.user[8004].zhen].pos,
	);
	tb.initSoldiers([{ ...tables.soldier[9101], id: 0 }]);
	assert.equal(tb.getSoldierData(0).id, 0);
	assert.equal((result.units[0] as tb.FightUnitUser).soldiers.size, 2);
});

// 战士继承召唤物生命周期：dieStay=false死亡离场，true保留尸体，公共队列与客户端同步处理。
test('soldier: death uses the configured corpse retention policy', (t) => {
	const s = battle(t, 'west');
	const [removed, retained] = s.soldiers;
	removed.dieStay = false;
	retained.dieStay = true;
	const ctx = tb.initFightContex(s.fight);
	const enemy = s.fight.getSideUnits(1)[0];
	s.fight.resolveAction(() =>
		removed.onHurt(enemy, 'test', removed.getHp(), ctx, { source: 'buff' }),
	);
	assert.equal(s.fight.hasUnit(removed.uid), false);
	assert.ok(!s.loop.actions.some((a: any) => a.unit === removed));
	assert.ok(!s.loop.nextActions.some((a: any) => a.unit === removed));
	s.fight.resolveAction(() =>
		retained.onHurt(enemy, 'test', retained.getHp(), ctx, { source: 'buff' }),
	);
	assert.equal(s.fight.hasUnit(retained.uid), true);
	assert.equal(retained.isDied(), true);
	s.loop.bcMsg(ctx.msgs);
	assert.ok(s.client.checkSame(s.fight));
});

// 拆出FightUnitSummon文件后，原来的FightUnitUser模块路径仍应导出同一个类，兼容已有调用。
test('soldier: legacy summon import remains compatible with the public package', () => {
	const api = require(path.resolve(__dirname, '../../../..'));
	assert.equal(
		require(path.resolve(__dirname, '../../../../bin-debug/fight/Unit/FightUnitUser'))
			.FightUnitSummon,
		api.FightUnitSummon,
	);
});

for (const [globalId, type] of [
	['13001', 'pc'],
	['13002', 'west'],
]) {
	// fmud正式读取示例表后可完整自动运行佣兵队，战况显示战士且不会出现未识别消息。
	test(`soldier: fmud ${type} renders and runs the demo army`, async (t) => {
		const { Readable, Writable } = require('node:stream');
		const { runFmud } = require(path.resolve(__dirname, '../../../../bin-debug/tools/fmud'));
		const original = { ...tb.getFightGlobalData() };
		const env = {
			FMUD_GLOBAL_ID: globalId,
			FMUD_CONST_ID: '14001',
			FMUD_LINE_MS: '0',
			FMUD_DATA_DIR: path.resolve(__dirname, '../../../../resource/assets/json'),
		};
		for (const [key, value] of Object.entries(env)) {
			const previous = process.env[key];
			process.env[key] = value;
			t.after(() => {
				if (previous === undefined) delete process.env[key];
				else process.env[key] = previous;
			});
		}
		t.after(() => tb.setFightGlobalData(original));
		let text = '';
		const output = new Writable({
			write(chunk: any, _enc: BufferEncoding, done: () => void) {
				text += chunk.toString();
				done();
			},
		});
		assert.equal(
			await runFmud(
				['12001', '11005', '11002', '--auto', '--no-color'],
				Readable.from([]),
				output,
			),
			0,
		);
		assert.match(text, /佣兵刀客/);
		assert.match(text, /佣兵术士/);
		assert.match(text, /本回合行动条：[^\n]*佣兵/);
		assert.doesNotMatch(text, /未识别消息|指令未通过|战斗异常/);
	});
}

// 老数据目录未提供soldier表时仍可加载，不使用战士即可照常组队；损坏的表不能被当成空表吞掉。
test('soldier: legacy data without the optional table loads but corrupt files fail', (t) => {
	const fs = require('node:fs');
	const root = path.resolve(__dirname, '../.test-build');
	fs.mkdirSync(root, { recursive: true });
	const folder = fs.mkdtempSync(path.join(root, 'soldier-legacy-'));
	t.after(() => {
		assert.ok(path.resolve(folder).startsWith(root + path.sep));
		fs.rmSync(folder, { recursive: true, force: true });
	});
	const source = path.resolve(__dirname, '../../../../resource/assets/json');
	for (const file of fs
		.readdirSync(source)
		.filter((n: string) => n.endsWith('_xls.json') && n !== 'soldier_xls.json'))
		fs.copyFileSync(path.join(source, file), path.join(folder, file));
	const tables: XlsTestTables = tb.initAllDatas(folder) as XlsTestTables;
	assert.deepEqual(tables.soldier, {});
	assert.equal(side(tables, 11004).units.filter((u) => u.isSoldier()).length, 0);
	assert.throws(() => side(tables, 11005), /Unknown soldier/);
	fs.writeFileSync(path.join(folder, 'soldier_xls.json'), 'broken');
	assert.throws(() => tb.initAllDatas(folder), /读取表格失败.*soldier_xls/);
});

// 战士表统一使用soldier命名，正式加载、导出文件及队伍引用必须能直接使用这一名称。
test('soldier: canonical table name loads the workbook and demo party', () => {
	const fs = require('node:fs');
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	assert.ok(tables.soldier?.[9101]);
	assert.ok(fs.existsSync(path.join(__dirname, '../../../../resource/assets/xls/soldier.xlsx')));
	const result = side(tables, 11005);
	assert.equal(result.units.filter((unit) => unit.isSoldier()).length, 2);
});
