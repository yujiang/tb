import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as path from 'node:path';
import { BuffPriorTypeEnum, initAllDatas } from '../../../src';

// Buff工作簿明确展示五条内置受伤效果的阶段，导出JSON与枚举一致，其他事件不填写受伤阶段。
test('xls buff phases: workbook stages match exported configuration', () => {
	const root = path.resolve(__dirname, '../../../../resource/assets');
	const data = initAllDatas(path.join(root, 'json'));
	const sheet = require('node-xlsx').parse(path.join(root, 'xls/buff.xlsx'))[0];
	const column = sheet.data[1].indexOf('priorType');
	assert.ok(column >= 0);
	for (const [id, expected] of [
		[203, BuffPriorTypeEnum.Share], [208, BuffPriorTypeEnum.Survive],
		[210, BuffPriorTypeEnum.Transfer], [211, BuffPriorTypeEnum.Transfer],
		[229, BuffPriorTypeEnum.Reduce],
	]) {
		assert.equal(data.buff[id].priorType, expected);
		assert.equal(sheet.data.find((row: unknown[]) => row[0] === id)?.[column], expected);
	}
	assert.equal(data.buff[228].priorType, undefined);
});
