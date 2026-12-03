import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import * as tb from '../../../src';
import type { XlsTestTables } from '../../fixtures/xls_test_tables';

const folder = path.resolve(__dirname, '../../../../resource/assets/json');

for (const sex of [0, 1, 2, undefined]) {
	// 属性表性别包含男性零值、女性、Monster和空白，解析后须原样保留，不被默认值吞掉。
	test(`xls sex: attribute import preserves ${sex}`, () => {
		const tables = tb.initAllDatas(folder) as XlsTestTables;
		tables.attr[251].sex = sex;
		const attr = tb.resolveXlsAttr(tables, 'user', { ...tables.user[311], attr: 251 });
		assert.equal(attr.sex, sex);
	});
}

// 等级成长只增长数值，性别沿用基准行，不能被成长行覆盖或参与加法。
test('xls sex: level growth keeps base sex', () => {
	const tables = tb.initAllDatas(folder) as XlsTestTables;
	Object.assign(tables.attr[251], { sex: 0, levelXls: 252 });
	tables.attr[252].sex = 1;
	const attr = tb.resolveXlsAttr(tables, 'user', { ...tables.user[311], attr: undefined, grade: 61, diff: 1 });
	assert.equal(attr.sex, 0);
});

// 工作簿须提供性别列与两种特殊Buff，表格示例与导出JSON保持相同配置。
test('xls sex: workbooks and exported examples include sex buffs', () => {
	const tables = tb.initAllDatas(folder) as XlsTestTables;
	const xlsx = require('node-xlsx');
	const attrSheet = xlsx.parse(path.join(folder, '../xls/attr.xlsx'))[0];
	const sexColumn = attrSheet.data[1].indexOf('sex');
	assert.ok(sexColumn >= 0);
	for (const row of attrSheet.data) {
		if (typeof row[0] !== 'number') continue;

		assert.equal(row[sexColumn], tables.attr[row[0]].sex);
	}
	assert.equal(tables.attr[251].sex, 0);
	assert.equal(tables.attr[253].sex, 1);
	assert.equal(tables.attr[271].sex, 2);
	const buffSheet = xlsx.parse(path.join(folder, '../xls/buff.xlsx'))[0];
	const classColumn = buffSheet.data[1].indexOf('class');
	const rateColumn = buffSheet.data[1].indexOf('sexDamageRate');
	assert.ok(rateColumn >= 0);
	for (const [id, name, type] of [[228, '怜香惜玉', 'lianxiangxiyu'], [229, '楚楚可怜', 'chuchukelian']] as const) {
		assert.equal(tables.buff[id]?.name, name);
		assert.equal(tables.buff[id]?.class, type);
		assert.equal(tables.buff[id]?.sexDamageRate, 0.5);
		assert.equal(buffSheet.data.find((row: unknown[]) => row[0] === id)?.[rateColumn], 0.5);
		assert.equal(buffSheet.data.find((row: unknown[]) => row[0] === id)?.[classColumn], type);
	}
});

// 表格真实装配的男性、女性及Monster使用表中Buff：男女双方减伤叠至25，Monster条件不触发。
test('xls sex: exported attributes and buffs work together in combat', () => {
	const tables = tb.initAllDatas(folder) as XlsTestTables;
	const male = new tb.FightUnitUser(1, tb.resolveXlsAttr(tables, 'user', { ...tables.user[311], attr: 251 }), { name: '男性' });
	const female = new tb.FightUnitUser(2, tb.resolveXlsAttr(tables, 'user', { ...tables.user[311], attr: 253 }), { name: '女性' });
	const monster = new tb.FightUnitMonster(3, tb.resolveXlsAttr(tables, 'monster', { ...tables.monster[301], attr: 261 }), { name: 'Monster' });
	const left = new tb.FightSide();
	const right = new tb.FightSide();
	left.units.push(male, monster);
	right.units.push(female);
	const fight = new tb.Fight(1, tables.fight[361], 0);
	fight.createSide(left, right);
	const ctx = tb.initFightContex(fight);
	male.addBuff(male, 'test', 228, 1, ctx);
	female.addBuff(female, 'test', 229, 1, ctx);
	assert.equal(female.onHurt(male, 'test', 100, ctx), 25);
	assert.equal(female.onHurt(monster, 'test', 100, ctx), 100);
	assert.equal(monster.onHurt(male, 'test', 100, ctx), 100);
});
