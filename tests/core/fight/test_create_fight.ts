import { allocateFightFid } from '../../../src/fight/FightManager';
import { allocateFightUnitUid } from '../../../src/fight/Unit/FightUnitUid';
import { strict as assert } from 'node:assert';
import { test, afterEach } from 'node:test';
import * as tb from '../../../src';

const data: tb.FightData = {
	name: '测试战斗',
	id: 441,
	runaway: false,
	runawayGrade: 0,
	deathPenalty: 0,
	winRecover: 0,
	winReward: 0,
};

const created: tb.Fight[] = [];
function create(config: tb.FightData, seed?: number): tb.Fight {
	const fight = tb.CreateFight(config, seed);
	created.push(fight);
	return fight;
}
afterEach(() => {
	for (const fight of created.splice(0)) tb.removeFight(fight.fid, fight);
});

// 同一战斗表格行可创建多场独立战斗，fid从1连续分配，表格ID及默认种子分别保留。
test('create fight: allocates global fids separately from the table id', () => {
	allocateFightUnitUid();
	const first = create(data);
	const second = create(data);
	assert.ok(first instanceof tb.Fight);
	assert.equal(first.fid, 1);
	assert.equal(second.fid, 2);
	assert.equal(first.xls.id, 441);
	assert.equal(second.xls.id, 441);
	assert.equal(first.seed, 0);
	assert.notEqual(first, second);
	first.turn = 5;
	assert.equal(second.turn, 0);
});

// fid分配不消耗战斗随机源，相同配置与种子的随机序列一致，非法种子沿用Fight校验。
test('create fight: preserves seed validation and random behavior', () => {
	const first = create(data, 0);
	const second = create(data, 0);
	assert.notEqual(first.fid, second.fid);
	assert.deepEqual(
		Array.from({ length: 5 }, () => first.random()),
		Array.from({ length: 5 }, () => second.random()),
	);
	assert.throws(() => create(data, 0.5), /safe integer/);
});

// 循环广播新分配的fid，客户端能识别对应战斗，创建工厂本身不启动战斗。
test('create fight: allocated fid flows into loop messages and client state', async () => {
	const fight = create(data, 10);
	assert.equal(fight.turn, 0);
	fight.createSide(new tb.FightSide(), new tb.FightSide());
	const loop = new tb.FightLoopPC(fight);
	const client = new tb.FightClient();
	client.bindFightLoop(loop);
	assert.equal(await loop.run(), tb.FightResultEnum.draw);
	assert.equal(client.fid, fight.fid);
	assert.equal(client.checkSame(fight), true);
});

// fid完整循环一次后从1继续，下一场战斗接着同一计数器分配，单位UID分配不改变fid。
test('create fight: fid wraps at one million and stays independent of unit uids', () => {
	const first = allocateFightFid();
	let previous = first;
	let wraps = 0;
	for (let i = 0; i < 1_000_000; i++) {
		const fid = allocateFightFid();
		if (previous === 1_000_000) {
			assert.equal(fid, 1);
			wraps++;
		}
		previous = fid;
	}
	assert.equal(wraps, 1);
	assert.equal(previous, first);
	allocateFightUnitUid();
	assert.equal(create(data).fid, first === 1_000_000 ? 1 : first + 1);
});

// 创建后的战斗按运行fid登记，查询返回同一实例，配置表ID不能误作查询键。
test('fight manager: creation registers the live instance by fid', () => {
	const get = tb.getFight;
	assert.equal(typeof get, 'function', 'getFight must be exported');
	const fight = create(data);
	assert.equal(get(fight.fid), fight);
	assert.equal(get(data.id), undefined);
});

// 显式移除只删除对应fid的登记，不影响另一场战斗，重复移除返回false。
test('fight manager: removal only deletes the selected registration', () => {
	const api = tb;
	assert.equal(typeof api.removeFight, 'function', 'removeFight must be exported');
	const first = create(data);
	const second = create(data);
	assert.equal(api.removeFight(first.fid), true);
	assert.equal(api.getFight(first.fid), undefined);
	assert.equal(api.getFight(second.fid), second);
	assert.equal(api.removeFight(first.fid), false);
});

// 编号回绕遇到尚未移除的战斗时跳过该fid，已有映射始终指向原实例。
test('fight manager: rollover skips registered fids without overwriting their instances', () => {
	const held = create(data);
	for (let i = 0; i < 1_000_000; i++) {
		assert.notEqual(allocateFightFid(), held.fid);
	}
	assert.equal(tb.getFight(held.fid), held);
	const another = create(data);
	assert.notEqual(another.fid, held.fid);
	assert.equal(tb.getFight(another.fid), another);
});

// 直接确定胜负也应解除管理登记，调用方保留的Fight实例仍可读取结果。
test('fight manager: confirmed outcome unregisters the fight immediately', () => {
	const fight = create(data);
	fight.setWin(tb.FightResultEnum.attack);
	assert.equal(tb.getFight(fight.fid), undefined);
	assert.equal(fight.result, tb.FightResultEnum.attack);
});

// 主动停止尚未分胜负的循环同样解除登记，结果回调抛错也不能残留Map记录。
test('fight manager: loop stop unregisters even when the result callback throws', () => {
	for (const fail of [false, true]) {
		const fight = create(data);
		fight.createSide(new tb.FightSide(), new tb.FightSide());
		const loop = new tb.FightLoopPC(fight);
		loop.onMsg(() => {});
		loop.onError = () => {};
		loop.start();
		if (fail)
			fight.onEnd = () => {
				throw new Error('result callback failed');
			};

		loop.end();
		assert.equal(tb.getFight(fight.fid), undefined);
	}
});

// 旧实例解除登记后fid被重新使用，迟到的旧实例结束不得删除新实例。
test('fight manager: stale fight completion cannot remove a recycled fid registration', () => {
	const old = create(data);
	assert.equal(tb.removeFight(old.fid), true);
	for (let i = 0; i < 999_999; i++) allocateFightFid();

	const current = create(data);
	assert.equal(current.fid, old.fid);
	old.setWin(tb.FightResultEnum.attack);
	assert.equal(tb.getFight(current.fid), current);
});

for (const scenario of ['side sizes', 'existing map', 'initialization callback'] as const) {
	// 建队的阵营尺寸、已有地图或初始化回调失败时，解除本场登记并原样抛错，不影响其他战斗。
	test(`fight manager: createSide failure unregisters the fight for ${scenario}`, () => {
		const fight = create(data);
		const other = create(data);
		const attack = new tb.FightSide();
		const defend = new tb.FightSide();
		const failure = new Error('side initialization failed');
		if (scenario === 'side sizes') {
			attack.mapsize = [3, 4];
			defend.mapsize = [4, 3];
		} else if (scenario === 'existing map') {
			fight.createMap(3, 4);
			attack.mapsize = [4, 3];
		} else {
			attack.clearContributions = () => {
				throw failure;
			};
		}
		assert.throws(
			() => fight.createSide(attack, defend),
			(error) => {
				if (scenario === 'initialization callback') return error === failure;

				return error instanceof assert.AssertionError;
			},
		);
		assert.equal(tb.getFight(fight.fid), undefined);
		assert.equal(tb.getFight(other.fid), other);
	});
}
