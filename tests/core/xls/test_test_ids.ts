import '../../fixtures/test_id_guard';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { initSkills, getSkillData, TargetSelectEnum } from '../../../src';

const root = path.resolve(__dirname, '../../../..');

// 测试表格与导出数据的行ID统一小于1000，给正式配置保留独立编号空间。
test('test data: workbook and JSON row IDs stay below 1000', () => {
	const folder = path.join(root, 'resource/assets/json');
	for (const name of fs.readdirSync(folder).filter((name) => name.endsWith('_xls.json'))) {
		const rows = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
		for (const [key, row] of Object.entries<any>(rows)) {
			const id = row.id ?? row.Id;
			assert.ok(Number.isSafeInteger(id) && id >= 0 && id < 1000, `${name}: ${id}`);
			assert.equal(Number(key), id);
		}
	}
	const xlsx = require('node-xlsx');
	for (const name of fs.readdirSync(path.join(root, 'resource/assets/xls'))) {
		if (!name.endsWith('.xlsx')) continue;

		for (const sheet of xlsx.parse(path.join(root, 'resource/assets/xls', name))) {
			for (const row of sheet.data) {
				if (typeof row[0] !== 'number') continue;

				assert.ok(
					Number.isSafeInteger(row[0]) && row[0] >= 0 && row[0] < 1000,
					`${name}: ${row[0]}`,
				);
			}
		}
	}
});

// 实际注册时拦截越界ID，防止计算得到的编号绕过表格检查并污染注册表。
test('test data: registration rejects IDs at 1000 before changing the registry', () => {
	assert.throws(
		() =>
			initSkills([
				{
					id: 1000,
					name: '越界测试',
					magic: false,
					rand: 1,
					sel: { target: TargetSelectEnum.enemy },
					attack: {},
					final: {},
				},
			]),
		/测试配置ID必须小于1000/,
	);
	assert.equal(getSkillData(1000), undefined);
});
