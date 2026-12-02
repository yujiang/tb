import { allocateFightUnitUid } from '../../../src/fight/Unit/FightUnitUid';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as tb from '../../../src';
import * as path from 'node:path';

function attr(): tb.FightAttr {
	const a = new tb.FightAttr();
	a.point = { hp: 100, hpMax: 100, mp: 20, mpMax: 20 };
	a.speed = 10;
	a.grade = 1;
	const group = () => ({
		base: tb.ZeroBaseAttack(),
		next: tb.ZeroBaseAttack(),
		kill: tb.ZeroBaseAttack(),
		spread: tb.ZeroBaseAttack(),
		fback: tb.ZeroBaseAttack(),
		final: tb.ZeroFinalAttack(),
	});
	a.physic = group();
	a.magic = group();
	a.heal = tb.ZeroBaseAttack();
	a.poison = tb.ZeroBaseAttack();
	return a;
}
function data(id = 421): tb.PlayerUnitData {
	return { id, name: '同数据ID', attr: attr(), dieStay: true };
}

// 各种FightUnit构造入口共用递增战斗UID，同一数据ID可以创建多个不同单位，消息保留数据ID。
test('unit uid: all unit types allocate distinct runtime identities for the same data id', () => {
	const units = [
		new tb.FightUnitUser(421, attr(), { ...data(), dataId: 999 }),
		new tb.FightUnitSummon(421, attr(), data()),
		new tb.FightUnitSoldier(421, attr(), data()),
		new tb.FightUnitMonster(421, attr(), data()),
		new tb.FightUnitTempSummon(421, attr(), data()),
	];
	assert.equal(new Set(units.map((unit) => unit.uid)).size, units.length);
	assert.ok(
		units.every(
			(unit, i) => Number.isSafeInteger(unit.uid) && (i === 0 || unit.uid > units[i - 1].uid),
		),
	);
	assert.equal(units[0].uid, 1);
	for (const unit of units) {
		assert.equal(unit.dataId, 421);
		assert.equal(unit.display.dataId, 421);
		assert.equal(unit.getUnitMsg().dataId, 421);
		assert.equal(unit.getUnitMsg().display.dataId, 421);
	}
});

// 玩家、宠物、战士及队友的数据ID相同仍可组队，归属绑定实际主人UID，备用宠物每次创建分配新UID。
test('unit uid: repeated player data ids do not collide across owners or companion types', () => {
	tb.initZhens([{ name: '测试配置', id: 422, mapsize: [4, 3], pos: [5, 6, 9] }]);
	const input: tb.PlayerData = {
		attr: data(),
		zhen: 422,
		summons: [data(), data(423)],
		fightSummon: 421,
		soliders: [data()],
		fightSoldiers: [421],
	};
	const side = tb.CreatePlayerSide(input);
	const owner = side.units[0] as tb.FightUnitUser;
	assert.equal(new Set(side.units.map((unit) => unit.uid)).size, 3);
	for (const unit of side.units.slice(1))
		assert.equal((unit as tb.FightUnitSummon).user, owner.uid);
	const first = owner.summons.get(423)();
	const second = owner.summons.get(423)();
	assert.notEqual(first.uid, second.uid);
	assert.equal(first.user, owner.uid);
	const team = tb.CreateTeamSide({ players: [input, input], zhen: 422 });
	assert.equal(new Set(team.units.map((unit) => unit.uid)).size, 4);
});

// XLS、原生怪物与玩家队伍共享同一个UID序列，不受原始模板ID和分批创建影响。
test('unit uid: xls and native monster creation share the player allocator', () => {
	const tables = tb.initAllDatas(path.join(__dirname, '../../../../resource/assets/json'));
	const fight = new tb.Fight(1, {} as tb.FightData);
	tb.initFightXls(tables, () => fight.random());
	const xls = tb.createSideByXls(358);
	tb.initMonsters([data()]);
	tb.initZhens([{ name: '测试配置', id: 422, pos: [0] }]);
	const native = tb.CreateMonsterSide([421], 422);
	const player = new tb.FightUnitUser(421, attr(), data());
	const units = [...xls.units, ...native.units, player];
	assert.equal(new Set(units.map((unit) => unit.uid)).size, units.length);
});

// 全局计数覆盖完整一百万次分配，最大号之后回到1，随后构造单位继续同一序列而不重置。
test('unit uid: global allocator wraps from one million to one and construction continues it', () => {
	const first = allocateFightUnitUid();
	let previous = first;
	let wraps = 0;
	for (let i = 0; i < 1_000_000; i++) {
		const current = allocateFightUnitUid();
		if (previous === 1_000_000) {
			assert.equal(current, 1);
			wraps++;
		}
		previous = current;
	}
	assert.equal(wraps, 1);
	assert.equal(previous, first);
	const unit = new tb.FightUnitUser(421, attr(), data());
	assert.equal(unit.uid, first === 1_000_000 ? 1 : first + 1);
	assert.equal(unit.dataId, 421);
});
