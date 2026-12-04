import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as tb from '../../../src';
import { getFightGameId, setFightGameId } from '../../../src/fight/FightDB';

const data: tb.FightData = {
	id: 441,
	name: '录像测试',
	runaway: false,
	runawayGrade: 0,
	deathPenalty: 0,
	winRecover: 0,
	winReward: 0,
};

// 三种循环均记录全部广播批次，关闭开关时不收集，回放结果与原战斗一致。
test('record: all loops preserve broadcasts and replay the final state', async () => {
	for (const Loop of [tb.FightLoopPC, tb.FightLoopWest, tb.FightLoopYanYu]) {
		for (const autoRecord of [false, true]) {
			const fight = tb.CreateFight({ ...data, autoRecord });
			fight.createSide(new tb.FightSide(), new tb.FightSide());
			const loop = new Loop(fight);
			const batches: tb.fightMsg[][] = [];
			loop.onMsg((msgs) =>
				batches.push(
					structuredClone(
						typeof msgs[0] === 'string'
							? [msgs as tb.fightMsg]
							: (msgs as tb.fightMsg[]),
					),
				),
			);
			await loop.run();
			if (!autoRecord) {
				assert.equal(loop.record, undefined);
				continue;
			}

			assert.deepEqual(loop.record.messages, batches);
			assert.ok(loop.record instanceof tb.FightRecord);
			assert.equal(Object.keys(loop.record)[0], 'version');
			assert.equal(loop.record.fightId, data.id);
			const view = new tb.FightClient();
			const record = tb.FightRecord.upgrade(JSON.parse(JSON.stringify(loop.record)));
			assert.ok(record instanceof tb.FightRecord);
			for (const batch of record.messages) view.onMsg(batch);
			assert.equal(view.checkSame(fight), true);
		}
	}
});

// 首通只保存前N次正常攻方胜利，其他结果和逃跑不占名额，重新读取后仍保留上限。
test('record: top recordings filter results and keep their limit after reload', async (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'fight-top-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const record = new tb.FightRecord({
		version: 1,
		gameId: getFightGameId(),
		fightId: 441,
		fid: 1,
		seed: 0,
		globalId: 0,
		map: [3, 3],
		messages: [[['start', 1]], [['end', tb.FightResultEnum.attack, 0, false]]],
	});
	const top = join(directory, 'top');
	for (const result of [
		tb.FightResultEnum.defend,
		tb.FightResultEnum.draw,
		tb.FightResultEnum.outoftime,
		tb.FightResultEnum.ongoing,
	]) {
		record.messages[1][0][1] = result;
		assert.equal(await record.saveTop(3, directory), undefined);
	}
	record.messages[1][0] = ['end', tb.FightResultEnum.attack, 0, true];
	assert.equal(await record.saveTop(3, directory), undefined);
	assert.deepEqual(await tb.FightRecord.list(record.gameId, 441, top), []);
	record.messages[1][0][3] = false;
	assert.equal(await record.saveTop(0, directory), undefined);
	for (let index = 1; index <= 3; index++) {
		record.seed = index;
		assert.equal(await record.saveTop(3, directory), 'f441_' + index + '.json');
	}
	assert.equal(await record.saveTop(3, directory), undefined);
	const loaded = await tb.FightRecord.load(record.gameId, 441, 1, top);
	assert.equal(await loaded.saveTop(3, directory), undefined);
	assert.equal(loaded.seed, 1);
	assert.deepEqual(await tb.FightRecord.list(record.gameId, 441, top), [
		'f441_1.json',
		'f441_2.json',
		'f441_3.json',
	]);
	assert.deepEqual(await tb.FightRecord.list(record.gameId, 441, directory), []);
});

// 广播后修改消息及嵌套对象不改变录像，upgrade返回独立副本并拒绝未知版本和损坏文件。
test('record: snapshots are independent and versions are checked before playback', () => {
	const fight = tb.CreateFight({ ...data, autoRecord: true });
	fight.createSide(new tb.FightSide(), new tb.FightSide());
	const loop = new tb.FightLoopPC(fight);
	loop.onMsg(() => {});
	loop.start();
	const payload = { hp: 10 };
	const msgs: tb.fightMsg[] = [['audit', payload]];
	loop.bcMsg(msgs);
	payload.hp = 0;
	msgs.length = 0;
	loop.end();
	const record = loop.record;
	assert.equal(record.messages.find((batch) => batch[0][0] === 'audit')[0][1].hp, 10);
	const converted = tb.FightRecord.upgrade(record);
	converted.messages.length = 0;
	assert.ok(record.messages.length > 0);
	for (const version of [undefined, 0, -1, 0.5, '1', 2]) {
		assert.throws(() => tb.FightRecord.upgrade({ ...record, version }), /版本/);
	}
	assert.throws(() => tb.FightRecord.upgrade({ ...record, messages: [[]] }), /消息/);
	assert.throws(() => tb.FightRecord.upgrade({ ...record, fid: record.fid + 1 }), /start/);
});

// 独立运行使用FightDB配置的gameId，显式传入的游戏归属不受后续默认值变化影响。
test('record: standalone fights use the configured game id', () => {
	const previous = getFightGameId();
	try {
		setFightGameId(442);
		const fight = tb.CreateFight(data);
		try {
			assert.equal(fight.gameId, 442);
			assert.equal(tb.FightRecord.create(fight).gameId, 442);
			assert.equal(new tb.Fight(1, data).gameId, 442);
			assert.equal(new tb.Fight(2, data, 0, 443).gameId, 443);
			setFightGameId(444);
			assert.equal(fight.gameId, 442);
		} finally {
			tb.removeFight(fight.fid, fight);
		}
	} finally {
		setFightGameId(previous);
	}
});

// 不同游戏保存同一战斗配置时分别从1编号，读取只返回对应游戏的数据。
test('record: files and sequences are isolated by game id', async (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'fight-games-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	for (const gameId of [442, 443]) {
		const record = tb.FightRecord.create(new tb.Fight(1, data, gameId, gameId));
		record.append(['start', 1]);
		assert.equal(await record.save(directory), 'f441_1.json');
		const loaded = await tb.FightRecord.load(gameId, 441, 1, directory);
		assert.equal(loaded.gameId, gameId);
		assert.equal(loaded.seed, gameId);
	}
	assert.equal((await tb.FightRecord.load(442, 441, 1, directory)).seed, 442);
});
