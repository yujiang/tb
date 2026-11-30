import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as tb from '../../../src';

function setup() {
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	const passive = (id: number, speed: number) => ({
		id,
		name: '阵法被动',
		desc: '',
		status: [] as string[],
		tags: [] as string[],
		magic: false,
		attackType: 'base',
		attack: {},
		final: {},
		attrLevel: { speed },
	});
	tb.initPassives([
		passive(451, 10),
		passive(452, 3),
		passive(453, 7),
		passive(454, 1),
	]);
	tables.zhen[400] = {
		id: 400,
		mapsize: [2, 4],
		pos: [6, 4, 0],
		zhenSkill: 451,
		zhenLevel: 2,
		posSkills: [452, 0, 453],
	};
	let uid = 0;
	tb.initFightXls(
		tables,
		() => uid++,
		() => 0,
	);
	return tables;
}

function skills(unit: tb.FightUnit) {
	return unit.passiveSkills.map((skill: any) => [skill.getId(), skill.getLevel()]);
}

// 实际导出的阵法示例覆盖个人与队伍映射，健步给全部主阵位，法术精通只给槽位0。
test('zhen: exported examples apply slot mapping and real attribute bonuses', () => {
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	assert.deepEqual(tables.zhen[344].posSkills, [233, 0, 0]);
	assert.equal(tables.zhen[344].zhenSkill, 232);
	assert.equal(tables.zhen[344].zhenLevel, 2);
	assert.deepEqual(tables.user[315].zhenPos, [2, 0, 1]);
	assert.deepEqual(tables.side[357].zhenPos, [1, 2, 0]);
	let uid = 0;
	tb.initFightXls(
		tables,
		() => uid++,
		() => 0,
	);
	const examples = [tb.createSideByXls(356), tb.createSideByXls(357)];
	const baseline = structuredClone(tables);
	delete baseline.zhen[344].zhenSkill;
	delete baseline.zhen[344].posSkills;
	tb.initFightXls(
		baseline,
		() => uid++,
		() => 0,
	);
	for (const [index, id] of [356, 357].entries()) {
		const side = examples[index];
		const original = tb.createSideByXls(id);
		assert.deepEqual(
			side.units.filter((unit) => !unit.isSummon()).map((unit) => unit.pos),
			index === 0 ? [12, 10, 11] : [11, 12, 10],
		);
		for (const [i, unit] of side.units.entries()) {
			const isMain = !unit.isSummon();
			assert.equal(unit.attr.speed - original.units[i].attr.speed, isMain ? 5 : 0);
			assert.equal(
				unit.attr.magic.base.attack - original.units[i].attr.magic.base.attack,
				isMain && unit.pos === 10 ? 10 : 0,
			);
			assert.equal(
				skills(unit).some(([skill, level]) => skill === 232 && level === 2),
				isMain,
			);
		}
	}
});

// 单人玩家和战士按个人zhenPos选槽位，阵法与位置被动随模板被动一同初始化，宠物不占阵位。
test('zhen: solo owner and soldiers receive formation and selected slot passives', () => {
	const tables = setup();
	tables.side[355].zhenPos = [0, 1, 2];
	Object.assign(tables.user[314], {
		zhen: 400,
		zhenPos: [2, 0, 1],
		passiveSkills: [[454, 4]],
	});
	const before = structuredClone(tables);
	const side = tb.createSideByXls(355);
	const [owner, first, second, pet] = side.units;
	assert.deepEqual([owner.pos, first.pos, second.pos], [0, 6, 4]);
	assert.deepEqual(skills(owner), [
		[454, 4],
		[451, 2],
		[453, 1],
	]);
	assert.ok(skills(first).some(([id, level]) => id === 452 && level === 1));
	assert.ok(skills(second).some(([id, level]) => id === 451 && level === 2));
	assert.equal(owner.attr.speed, owner.attrOri.speed + 31);
	assert.ok(!skills(pet).some(([id]) => id === 451));
	assert.deepEqual(skills((owner as tb.FightUnitUser).soldiers.get(331)()), skills(first));
	assert.deepEqual(tables, before);
});

// 多人玩家与怪物使用side的槽位映射，忽略玩家个人映射，并保留各自模板被动。
test('zhen: parties select side slots and apply matching position passives', () => {
	for (const sideId of [351, 352]) {
		const tables = setup();
		Object.assign(tables.side[sideId], { zhen: 400, zhenPos: [2, 0, 1] });
		tables.user[311].zhenPos = [99];
		const side = tb.createSideByXls(sideId);
		const main = side.units.filter((unit) => !unit.isSummon());
		assert.deepEqual(
			main.map((unit) => unit.pos),
			[0, 6, 4],
		);
		for (const [index, unit] of main.entries()) {
			assert.ok(skills(unit).some(([id, level]) => id === 451 && level === 2));
			assert.ok(skills(unit).some(([id]) => id === [453, 452, 451][index]));
		}
	}
});

// 省略zhenPos时依次使用0、1、2槽位，省略zhenLevel时阵法被动为1级，显式0级保留。
test('zhen: default slot order and passive levels preserve explicit zero', () => {
	for (const level of [undefined, 0]) {
		const tables = setup();
		tables.side[352].zhen = 400;
		tables.zhen[400].zhenLevel = level;
		const side = tb.createSideByXls(352);
		assert.deepEqual(
			side.units.map((unit) => unit.pos),
			[6, 4, 0],
		);
		for (const unit of side.units)
			assert.ok(skills(unit).some(([id, lv]) => id === 451 && lv === (level ?? 1)));
	}
});

// 映射不足、非整数、越界或重复都应在创建单位前拒绝，不能给undefined位置或重复阵位。
test('zhen: invalid selected slots are rejected', () => {
	for (const mapping of [[0], [0, 1, 3], [0, -1, 2], [0, 0.5, 2], [0, 0, 2]]) {
		const tables = setup();
		Object.assign(tables.side[352], { zhen: 400, zhenPos: mapping });
		assert.throws(() => tb.createSideByXls(352), /formation|slot/i);
	}
});
