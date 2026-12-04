import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as tb from '../../../src';

function record(gameId: number): tb.FightRecord {
	return new tb.FightRecord({
		version: 1,
		gameId,
		fightId: 445,
		fid: 1,
		seed: 0,
		globalId: 0,
		map: [3, 3],
		messages: [[['start', 1]], [['end', tb.FightResultEnum.attack, 0, false]]],
	});
}

// 文件存储按游戏隔离通用键，缺失返回undefined，解析错误和非法键不能被吞掉。
test('db: generic storage isolates games and propagates file errors', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'fight-db-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const first = new tb.FileDB(442, directory);
	const second = new tb.FileDB(443, directory);
	assert.equal(await first.load('missing'), undefined);
	await first.save('player', { hp: 10 });
	await second.save('player', { hp: 20 });
	assert.deepEqual(await first.load('player'), { hp: 10 });
	assert.deepEqual(await second.load('player'), { hp: 20 });
	await writeFile(join(directory, '442', 'broken.json'), '{');
	await assert.rejects(first.load('broken'), SyntaxError);
	await assert.rejects(first.save('../escape', {}), /非法数据库键/);
	await assert.rejects(first.save('empty', undefined), /不能为空/);
});

// 并发保存不覆盖已写录像，首通限额按游戏独立计算，保存期间修改原数据不污染快照。
test('db: concurrent top saves respect limits and preserve snapshots', async (t) => {
	const directory = await mkdtemp(join(tmpdir(), 'fight-record-db-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const first = record(442);
	const pending = Array.from({ length: 8 }, () => first.saveTop(3, directory));
	first.seed = 99;
	const names = (await Promise.all(pending)).filter((name) => name !== undefined);
	assert.equal(new Set(names).size, 3);
	assert.deepEqual(await tb.FightRecord.list(442, 445, join(directory, 'top')), [
		'f445_1.json',
		'f445_2.json',
		'f445_3.json',
	]);
	assert.equal((await tb.FightRecord.load(442, 445, 1, join(directory, 'top'))).seed, 0);
	assert.equal(await record(443).saveTop(3, directory), 'f445_1.json');
	await assert.rejects(tb.FightRecord.load(444, 445, 1, directory), { code: 'ENOENT' });
	const loaded = await tb.FightRecord.load(442, 445, 1, join(directory, 'top'));
	assert.equal(await loaded.save(directory), 'f445_1.json');
	assert.equal(await loaded.save(directory), 'f445_2.json');
	const raw = JSON.parse(await readFile(join(directory, '442', 'f445_1.json'), 'utf8'));
	assert.equal(raw.gameId, 442);
});

// 替换工厂后保存、首通、列表和读取都走数据库接口，异步错误原样上抛，读取检查游戏与战斗归属。
test('db: record operations support an asynchronous replacement backend', async () => {
	const rows = new Map<string, tb.FightRecordData>();
	const games: number[] = [];
	let failure: Error | undefined;
	tb.setDBFactory((gameId) => {
		games.push(gameId);
		const key = (directory = './record') => gameId + ':' + directory;
		return {
			async load<T>() {
				return undefined as T | undefined;
			},
			async save() {},
			async saveRecord(_id, value, directory) {
				await new Promise<void>((resolve) => setImmediate(resolve));
				if (failure) throw failure;

				rows.set(key(directory), value);
				return 'f445_1.json';
			},
			async loadRecord(_id, _index, directory) {
				return rows.get(key(directory));
			},
			async listRecords(_id, directory) {
				return rows.has(key(directory)) ? ['f445_1.json'] : [];
			},
		};
	});
	try {
		const first = record(442);
		const pending = first.save();
		first.seed = 99;
		assert.equal(await pending, 'f445_1.json');
		assert.equal((await tb.FightRecord.load(442, 445, 1)).seed, 0);
		assert.deepEqual(await tb.FightRecord.list(442, 445), ['f445_1.json']);
		assert.deepEqual(await tb.FightRecord.list(443, 445), []);
		assert.equal(await first.saveTop(3), 'f445_1.json');
		const saved = rows.get('442:./record')!;
		saved.gameId = 443;
		await assert.rejects(tb.FightRecord.load(442, 445, 1), /游戏ID不匹配/);
		saved.gameId = 442;
		saved.fightId = 446;
		await assert.rejects(tb.FightRecord.load(442, 445, 1), /战斗ID不匹配/);
		failure = new Error('数据库不可用');
		await assert.rejects(first.save(), (error) => error === failure);
		assert.ok(games.includes(442));
		assert.ok(games.includes(443));
	} finally {
		tb.setDBFactory();
	}
	assert.ok(tb.getDB(442) instanceof tb.FileDB);
});

// 游戏ID拒绝零、负数和非安全整数；旧录像补齐指定归属但不修改源对象。
test('db: game ids are validated and legacy records get an explicit owner', () => {
	const previous = tb.getFightGameId();
	for (const id of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
		assert.throws(() => tb.setFightGameId(id), /gameId/);
		assert.throws(() => tb.getDB(id), /gameId/);
		assert.throws(() => new tb.FileDB(id), /gameId/);
		assert.throws(() => tb.FightRecord.upgrade({ ...record(442), gameId: id }), /gameId/);
	}
	assert.equal(tb.getFightGameId(), previous);
	const legacy: Partial<tb.FightRecordData> = { ...record(442) };
	delete legacy.gameId;
	assert.equal(tb.FightRecord.upgrade(legacy, 443).gameId, 443);
	assert.equal(legacy.gameId, undefined);
});
