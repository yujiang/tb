import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { FightClient, FightMud, FightReport, fightMsg } from '../../src';

for (const Report of [FightReport, FightMud]) {
	// 测试：简报和MUD的资源增长、扣费只显示整数，客户端继续保存协议中的精确资源。
	test(`resource display: ${Report.name} formats gains and costs as integers`, () => {
		const report = new Report(() => {}, false);
		const client = new FightClient();
		const initial: fightMsg[] = [
			['start', 1],
			['side', 0, [{ uid: 2, pos: 5, dead: false, display: { name: '灵狼' }, point: { hp: 79, hpMax: 320, mp: 50, mpMax: 50, sp: 9.31, spMax: 100, jp: 0, jpMax: 10 }, buffs: [] }]],
		];
		const messages: fightMsg[] = [
			['addPoint', 2, 'sp', 2.46, 11.77],
			['addPoint', 2, 'mp', 1.6, 49.8],
			['addPoint', 2, 'jp', 1.7, 3.9],
			['costHp', 2, 1.5, 77.5],
			['costMp', 2, 1.6, 48.2],
			['costSp', 2, 2.3, 9.47],
			['costJp', 2, 1.2, 2.7],
		];
		const before = structuredClone(messages);
		report.onMsg(initial);
		client.onMsg(initial);
		report.onMsg(messages);
		client.onMsg(messages);
		const text = report.toString();
		assert.match(text, /灵狼（#2） 增加 2 点怒气，当前怒气 11/);
		assert.match(text, /增加 1 点法力，当前法力 49/);
		assert.match(text, /增加 1 点集气，当前集气 3/);
		assert.match(text, /消耗 1 点生命，剩余生命 77/);
		assert.match(text, /消耗 1 点法力，剩余法力 48/);
		assert.match(text, /消耗 2 点怒气，剩余怒气 9/);
		assert.match(text, /消耗 1 点集气，剩余集气 2/);
		assert.doesNotMatch(text, /\d+\.\d+|undefined/);
		assert.deepEqual(messages, before);
		assert.equal(client.getUnitById(2)?.point.sp, 9.47);
		assert.equal(client.getUnitById(2)?.point.jp, 2.7);
	});
}
