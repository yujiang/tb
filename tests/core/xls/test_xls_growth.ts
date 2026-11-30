import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as tb from '../../../src';

function data() {
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	tables.attr = {
		0: {
			id: 0,
			type: 'monster',
			grade: 0,
			diff: 5,
			career: '成长',
			hp: 10,
			mp: 2,
			speed: 0.5,
			weapon: 7,
			physic: { base: { attack: 3 }, next: { attack: 4 }, final: { bloodP: 0.01 } },
			magic: { base: { defend: 2 } },
			heal: { attack: 5 },
			poison: { hurt: 0.001 },
			spMax: 1,
			jpMax: 2,
			damageLimit: 3,
		},
		50: {
			id: 50,
			type: 'monster',
			grade: 50,
			diff: 1,
			career: '战士',
			hp: 100,
			mp: 10,
			speed: 5,
			weapon: 2,
			charProp: 1,
			weaponProp: 3,
			levelXls: 0,
			physic: { base: { attack: 20 }, next: { attack: 25 }, final: { bloodP: 0.1 } },
		},
		51: { id: 51, type: 'monster', grade: 50, diff: 2, career: '法师', hp: 200, levelXls: 0 },
		52: { id: 52, type: 'monster', grade: 50, diff: 3, career: '医生', hp: 300, levelXls: 0 },
		60: { id: 60, type: 'monster', grade: 60, diff: 1, career: '战士', hp: 500, levelXls: 0 },
	};
	return tables;
}

// 52级取50档加2倍成长，成长涵盖嵌套攻击和资源；标识、分类、枚举不参与加法，表格不被修改。
test('xls growth: scalar grades use the nearest lower profile and referenced increments', () => {
	const tables = data();
	const before = structuredClone(tables);
	const resolve = () =>
		tb.resolveXlsAttr(tables, 'monster', {
			id: 1,
			grade: 52,
			diff: 1,
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData);
	const attr = resolve();
	assert.equal(attr.grade, 52);
	assert.equal(attr.point.hp, 120);
	assert.equal(attr.point.hpMax, 120);
	assert.equal(attr.point.mp, 14);
	assert.equal(attr.point.mpMax, 14);
	assert.equal(attr.point.sp, 0);
	assert.equal(attr.point.spMax, 2);
	assert.equal(attr.point.jpMax, 4);
	assert.equal(attr.speed, 6);
	assert.equal(attr.damageLimit, 6);
	assert.equal(attr.physic.base.attack, 26);
	assert.equal(attr.physic.next.attack, 33);
	assert.ok(Math.abs(attr.physic.final.bloodP - 0.12) < 1e-12);
	assert.equal(attr.magic.base.defend, 4);
	assert.equal(attr.heal.attack, 10);
	assert.equal(attr.poison.hurt, 0.002);
	assert.deepEqual([attr.career, attr.weapon, attr.charProp, attr.weaponProp], ['战士', 2, 1, 3]);
	assert.equal(resolve().point.hp, 120);
	assert.deepEqual(tables, before);
	assert.equal(
		tb.resolveXlsAttr(tables, 'monster', {
			id: 1,
			grade: 62,
			diff: 1,
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData).point.hp,
		520,
	);
});

// 等级先抽、难度后抽，区间两端都能命中；标量与等端区间不消耗随机数。
test('xls growth: grade and difficulty ranges are inclusive and deterministic', () => {
	for (const [values, grade, hp] of [
		[[0, 0], 50, 100],
		[[0.5, 0.5], 52, 220],
		[[0.999999, 0.999999], 54, 340],
	] as [number[], number, number][]) {
		let calls = 0;
		const attr = tb.resolveXlsAttr(
			data(),
			'monster',
			{
				id: 1,
				grade: [50, 54],
				diff: [1, 3],
			} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData,
			() => values[calls++],
		);
		assert.equal(attr.grade, grade);
		assert.equal(attr.point.hp, hp);
		assert.equal(calls, 2);
	}
	const attr = tb.resolveXlsAttr(
		data(),
		'monster',
		{
			id: 1,
			grade: [52, 52],
			diff: 1,
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData,
		() => {
			throw new Error('unexpected random draw');
		},
	);
	assert.equal(attr.grade, 52);
});

// 建队与延迟宠物工厂都使用创建时绑定的战斗随机源，重复模板每次生成分别抽样。
test('xls growth: side creation and deferred factories share the captured random source', () => {
	const tables = data();
	tables.monster[7001] = { id: 7001, grade: [50, 54], diff: [1, 3] };
	tables.side[11002].unitAttrs = [7001, 7001];
	const draws = [0, 0, 0.999999, 0.999999];
	let uid = 0;
	tb.initFightXls(
		tables,
		() => uid++,
		() => draws.shift(),
	);
	const side = tb.createSideByXls(11002);
	assert.deepEqual(
		side.units.map((unit) => [unit.attr.grade, unit.attr.point.hp]),
		[
			[50, 100],
			[54, 340],
		],
	);
	assert.equal(draws.length, 0);
	const pets: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	pets.attr = Object.fromEntries(
		Object.entries(tables.attr).map(([id, row]) => [id, { ...row, type: 'summon' }]),
	);
	// 主人保留显式属性，备用宠物独立抽样。
	pets.attr[6001] = { ...tables.attr[50], id: 6001, type: 'user', levelXls: undefined };
	delete pets.user[8001].fightSummon;
	pets.side[11004].unitAttrs = [8001];
	pets.summon[9002] = { id: 9002, grade: [50, 54], diff: 1 };
	tb.initFightXls(
		pets,
		() => uid++,
		() => 0.5,
	);
	const owner = tb.createSideByXls(11004).units[0];
	tb.initFightXls(
		pets,
		() => uid++,
		() => {
			throw new Error('wrong context');
		},
	);
	assert.equal((owner as tb.FightUnitUser).summons.get(9002)().attr.grade, 52);
	assert.equal((owner as tb.FightUnitUser).tempSummons.get(9002)().attr.point.hp, 120);
});

// 非法区间和缺失成长引用直接报错；显式attr仍优先且不抽取grade/diff。
test('xls growth: invalid ranges and missing growth fail without changing explicit attr precedence', () => {
	for (const grade of [[54, 50], [50], [50, 51, 52], [50.5, 54], [-1, 2], NaN]) {
		assert.throws(
			() =>
				tb.resolveXlsAttr(
					data(),
					'monster',
					{
						id: 1,
						grade,
						diff: 1,
					} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData,
					() => 0,
				),
			/grade/i,
		);
	}
	for (const diff of [
		[0, 2],
		[1, 6],
		[3, 1],
		[1.5, 3],
	]) {
		assert.throws(
			() =>
				tb.resolveXlsAttr(
					data(),
					'monster',
					{
						id: 1,
						grade: 50,
						diff,
					} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData,
					() => 0,
				),
			/diff/i,
		);
	}
	const tables = data();
	delete tables.attr[0];
	assert.throws(
		() =>
			tb.resolveXlsAttr(tables, 'monster', {
				id: 1,
				grade: 52,
				diff: 1,
			} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData),
		/Unknown.*attr/,
	);
	assert.equal(
		tb.resolveXlsAttr(tables, 'monster', {
			id: 1,
			grade: 50,
			diff: 1,
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData).point.hp,
		100,
	);
	const explicit = tb.resolveXlsAttr(
		tables,
		'monster',
		{
			id: 1,
			attr: 50,
			grade: [1, 100],
			diff: [1, 3],
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData,
		() => {
			throw new Error('unexpected draw');
		},
	);
	assert.equal(explicit.grade, 50);
});

// 导入时基准行和成长行都先合并阶段增量，再按等级差展开，不能漏算或重复叠加base。
test('xls growth: imported stage increments grow once from the original configuration', (t) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-xls-growth-'));
	t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
	fs.cpSync(path.join(__dirname, '../../../../resource/assets/json'), folder, {
		recursive: true,
	});
	const rows = data().attr;
	rows[50].physic.next.attack = 5;
	rows[0].physic.next.attack = 1;
	fs.writeFileSync(path.join(folder, 'attr_xls.json'), JSON.stringify(rows));
	const tables: XlsTestTables = tb.initAllDatas(folder) as XlsTestTables;
	const original = structuredClone(tables.attr);
	for (let i = 0; i < 2; i++) {
		const attr = tb.resolveXlsAttr(tables, 'monster', {
			id: 1,
			grade: 52,
			diff: 1,
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData);
		assert.equal(attr.physic.base.attack, 26);
		assert.equal(attr.physic.next.attack, 33);
		assert.equal(attr.physic.kill.attack, 26);
		assert.equal(attr.physic.spread.attack, 26);
		assert.equal(attr.physic.fback.attack, 26);
	}
	assert.deepEqual(tables.attr, original);
});
