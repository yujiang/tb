import { strict as assert } from 'node:assert';

// 由node --require在每个测试进程中预加载，验证实际注册结果，也覆盖动态计算的ID。
for (const [file, names] of [
	['Datas/SkillDatas', ['initSkills']],
	['Datas/BuffDatas', ['initBuffs']],
	['Datas/PassiveDatas', ['initPassives']],
	['Datas/AIDatas', ['initAIs']],
	['Datas/MonsterDatas', ['initMonsters']],
	['Datas/FightDatas', ['initFights']],
	['Datas/XlsSideDatas', ['initSides']],
	['Datas/XlsUnitDatas', ['initMonsters', 'initUsers', 'initSummons', 'initSoldiers']],
	['Datas/ZhenDatas', ['initZhens']],
] as const) {
	const registry = require(`../../src/fight/${file}`);
	for (const name of names) {
		const register = registry[name];
		registry[name] = (rows: { id: number }[]) => {
			for (const row of rows) {
				assert.ok(
					Number.isSafeInteger(row.id) && row.id >= 0 && row.id < 1000,
					`${name}: 测试配置ID必须小于1000，实际为${row.id}`,
				);
			}
			return register(rows);
		};
	}
}
