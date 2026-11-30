import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as tb from '../../../src';

function setup() {
	const tables: XlsTestTables = tb.initAllDatas(
		path.join(__dirname, '../../../../resource/assets/json'),
	) as XlsTestTables;
	tables.attr[453] = {
		id: 453,
		type: 'monster',
		grade: 40,
		diff: 1,
		career: '战士',
		hp: 100,
		levelXls: 454,
	};
	tables.attr[454] = { id: 454, type: 'monster', grade: 0, diff: 5, career: '', hp: 10 };
	tables.monster[400] = {
		id: 400,
		name: '平均等级怪物',
		gradeType: 'avg',
		grade: [80, 90],
		diff: 1,
	};
	tables.monster[401] = { id: 401, name: '最高等级怪物', gradeType: 'max', grade: 90, diff: 1 };
	tables.monster[402] = {
		id: 402,
		name: '固定属性怪物',
		attr: 453,
		gradeType: 'avg',
		grade: 90,
		diff: 1,
	};
	tables.side[453] = { id: 453, type: 'monster', zhen: 343, unitAttrs: [400, 401, 402] };
	let uid = 0;
	tb.initFightXls(
		tables,
		() => uid++,
		() => {
			throw new Error('gradeType must not sample xls.grade');
		},
	);
	return tables;
}

// avg/max覆盖模板grade，attr保持最高优先级；复用阵法、成长和独立实例流程，不修改模板。
test('xls monster grade: avg and max override grade while explicit attr remains authoritative', () => {
	const tables = setup();
	const before = structuredClone(tables);
	assert.equal(typeof tb.createMonsterByGrade, 'function');
	const side = tb.createMonsterByGrade(453, { avg: 44, max: 48 });
	assert.deepEqual(
		side.units.map((unit) => [unit.attr.grade, unit.getHp()]),
		[
			[44, 140],
			[48, 180],
			[40, 100],
		],
	);
	assert.deepEqual(
		side.units.map((unit) => unit.pos),
		[1, 7, 13],
	);
	assert.deepEqual(tables, before);
	assert.equal(new Set(side.units.map((unit) => unit.uid)).size, 3);
});

// 动态参数不污染后续普通建队，缺少动态上下文时明确报错；未指定gradeType继续按模板grade。
test('xls monster grade: per-side grade parameters never leak into subsequent creation', () => {
	const tables = setup();
	assert.equal(typeof tb.createMonsterByGrade, 'function');
	tb.createMonsterByGrade(453, { avg: 44, max: 48 });
	assert.throws(() => tb.createSideByXls(453), /grade.*param/i);
	delete tables.monster[400].gradeType;
	tables.monster[400].grade = 42;
	tables.side[453].unitAttrs = [400];
	assert.equal(tb.createMonsterByGrade(453, { avg: 44, max: 48 }).units[0].attr.grade, 42);
	assert.equal(tb.createSideByXls(453).units[0].attr.grade, 42);
	assert.throws(() => tb.createMonsterByGrade(351, { avg: 44, max: 48 }), /monster/i);
});
