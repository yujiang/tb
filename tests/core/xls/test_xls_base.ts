import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { parse } from 'node-xlsx';

const root = resolve(__dirname, '../../../..');

// 测试：所有源工作簿前四列统一且都有Format行，tags使用竖线分隔，导出仍为字符串数组。
test('xls base: every workbook starts with the four common fields', () => {
	for (const file of readdirSync(resolve(root, 'resource/assets/xls')).filter((file) =>
		file.endsWith('.xlsx'),
	)) {
		for (const sheet of parse(resolve(root, 'resource/assets/xls', file))) {
			const formats = sheet.data.filter(row => typeof row[0] === 'string' && row[0].toLowerCase() === 'format');
			assert.equal(formats.length, 1, `${file}/${sheet.name}必须有一行Format`);
			assert.equal(formats[0][3], '|', `${file}/${sheet.name}的tags使用竖线分隔`);
			assert.deepEqual(
				sheet.data[1].slice(0, 4),
				['id', 'name', 'desc', 'tags'],
				`${file}/${sheet.name}`,
			);
			const json = JSON.parse(
				readFileSync(
					resolve(root, 'resource/assets/json', `${sheet.name}_xls.json`),
					'utf8',
				),
			);
			for (const row of Object.values<any>(json)) {
				assert.equal(typeof row.id, 'number');
				assert.equal(typeof row.name, 'string');
				if (row.desc !== undefined) assert.equal(typeof row.desc, 'string');
				if (row.tags !== undefined) {
					assert.ok(Array.isArray(row.tags));
					assert.ok(row.tags.every((tag: unknown) => typeof tag === 'string'));
				}
			}
		}
	}
});
