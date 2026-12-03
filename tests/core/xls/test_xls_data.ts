import type { XlsTestTables } from '../../fixtures/xls_test_tables';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tb from '../../../src';
import { exportXlsOnce } from '../../../src/tools/xls/watch_xls';
const root = path.resolve(__dirname, '../../../..');
const names = [
	'skill',
	'buff',
	'passive',
	'ai',
	'rule',
	'attr',
	'monster',
	'user',
	'summon',
	'soldier',
	'zhen',
	'side',
	'fight',
	'fight_global',
	'character',
];
const readTables = (folder: string): XlsTestTables =>
	Object.fromEntries(
		names.map((name) => [
			name,
			JSON.parse(fs.readFileSync(path.join(folder, `${name}_xls.json`), 'utf8')),
		]),
	) as XlsTestTables;

// 共享测试表统一使用3×3地图，全部阵位及出战宠物都在九宫格内且互不重叠。
test('xls data: shared formations and teams fit a 3 by 3 map', () => {
	const data = readTables(path.join(root, 'resource/assets/json'));
	for (const zhen of Object.values(data.zhen)) {
		assert.deepEqual(zhen.mapsize, [3, 3]);
		assert.equal(new Set(zhen.pos).size, zhen.pos.length);
		assert.ok(zhen.pos.every((pos: number) => Number.isInteger(pos) && pos >= 0 && pos < 9));
	}
	const formations = JSON.parse(fs.readFileSync(path.join(root, 'resource/assets/json/form_type_xls.json'), 'utf8'));
	for (const row of Object.values<any>(formations)) {
		assert.deepEqual([...row.Places].sort((a: number, b: number) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
	}
	const sheet = require('node-xlsx').parse(path.join(root, 'resource/assets/xls/formation.xlsx'))[0];
	const placesColumn = sheet.data[1].indexOf('Places');
	for (const row of sheet.data) {
		if (typeof row[0] !== 'number') continue;

		assert.deepEqual(JSON.parse(row[placesColumn]), formations[row[0]].Places);
	}
	for (const row of Object.values(data.side)) {
		const side = makeSide(data, row);
		assert.deepEqual(side.mapsize, [3, 3]);
		assert.equal(new Set(side.units.map((unit) => unit.pos)).size, side.units.length);
		assert.ok(side.units.every((unit) => unit.pos >= 0 && unit.pos < 9));
	}
});

// 队伍工作簿、导出JSON统一使用unitAttrs，不能残留旧字段ids。
test('xls data: side workbook and JSON use canonical unitAttrs', () => {
	const sheet = require('node-xlsx').parse(path.join(root, 'resource/assets/xls/side.xlsx'))[0];
	assert.ok(sheet.data[1].includes('unitAttrs'));
	assert.ok(!sheet.data[1].includes('unitIds'));
	assert.ok(!sheet.data[1].includes('ids'));
	for (const row of Object.values(readTables(path.join(root, 'resource/assets/json')).side)) {
		assert.ok(Array.isArray(row.unitAttrs));
		assert.ok(!Object.hasOwn(row, 'unitIds'));
		assert.ok(!Object.hasOwn(row, 'ids'));
	}
});

function register(data: XlsTestTables) {
	tb.setFightGlobalData({
		defaultAttackSkill: data.fight_global[1].defaultAttackSkill,
		defaultProtectSkill: data.fight_global[1].defaultProtectSkill,
		defaultFBackSkill: data.fight_global[1].defaultFBackSkill,
	});
	tb.initSkills(Object.values<any>(data.skill));
	tb.initBuffs(Object.values(data.buff));
	tb.initPassives(Object.values(data.passive));
	tb.initZhens(Object.values(data.zhen));
	tb.initMonsters(
		Object.values(data.monster).map((row) => ({
			...row,
			attr: tb.resolveXlsAttr(data, 'monster', row),
			ai: row.aiId === undefined ? undefined : data.ai[row.aiId],
			rules: (row.ruleIds ?? []).map((id: number) => data.rule[id]),
		})),
	);
}

function makeSide(data: XlsTestTables, row: any) {
	register(data);
	const fight = new tb.Fight(1, data.fight[361], 0);
	tb.initFightXls(data, () => fight.random());
	return tb.createSideByXls(row.id);
}

// 已配置属性必须为对象，空阶段可以省略，展开后各阶段和治疗、毒属性均可用。
test('xls data: attribute rows provide nested attack groups', () => {
	const tables = readTables(path.join(root, 'resource/assets/json'));
	const rows = tables.attr;
	for (const row of Object.values(rows)) {
		for (const field of ['physic', 'magic']) {
			if (row[field] === undefined) continue;

			assert.ok(
				row[field] && typeof row[field] === 'object' && !Array.isArray(row[field]),
				`attr ${row.id}: ${field} 应为对象`,
			);
			for (const stage of ['base', 'next', 'kill', 'spread', 'fback', 'final']) {
				if (row[field][stage] === undefined) continue;

				assert.ok(
					row[field][stage] &&
						typeof row[field][stage] === 'object' &&
						!Array.isArray(row[field][stage]),
					`attr ${row.id}: ${field}.${stage} 应为对象`,
				);
			}
		}
		for (const field of ['heal', 'poison']) {
			if (row[field] === undefined) continue;

			assert.ok(
				row[field] && typeof row[field] === 'object' && !Array.isArray(row[field]),
				`attr ${row.id}: ${field} 应为对象`,
			);
		}
		const expanded = tb.resolveXlsAttr(tables, row.type, {
			id: row.id,
			attr: row.id,
		} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData);
		assert.ok(expanded.physic.final && expanded.magic.final);
		assert.equal(typeof expanded.heal.attack, 'number');
		assert.equal(typeof expanded.poison.attack, 'number');
	}
});

// 整套示例工作簿重新导出后应与提交的JSON一致，布尔值和跨表引用均保持正确。
test('xls data: all workbooks export coherent linked templates', async (t) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-xls-data-'));
	t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
	await exportXlsOnce({
		source: path.join(root, 'resource/assets/xls'),
		folder,
		ts: path.join(folder, 'functions'),
	});
	const data = readTables(folder);
	assert.deepEqual(data, readTables(path.join(root, 'resource/assets/json')));
	const ref = (table: any, id: number) => assert.ok(data[table][id], `Unknown ${table}: ${id}`);
	for (const type of ['user', 'monster', 'summon', 'soldier'] as const) {
		for (const unit of Object.values(data[type])) {
			if (unit.character !== undefined) ref('character', unit.character);
			if (unit.zhen !== undefined) ref('zhen', unit.zhen);
			if (unit.fightSummon !== undefined) ref('summon', unit.fightSummon);
			for (const id of unit.summons ?? []) ref('summon', id);
			for (const id of unit.fightSoldiers ?? []) ref('soldier', id);
			for (const field of ['wugong', 'neigong', 'qinggong']) {
				if (unit[field]) ref('passive', unit[field]);
			}
			assert.ok(tb.resolveXlsAttr(data, type, unit) instanceof tb.FightAttr);
			for (const [id] of unit.skills ?? []) ref('skill', id);
			for (const [id] of unit.passiveSkills ?? []) ref('passive', id);
			for (const id of unit.ruleIds ?? []) ref('rule', id);
			if (unit.aiId !== undefined) ref('ai', unit.aiId);
			const learned = new Set((unit.skills ?? []).map(([id]: [number, number]) => id));
			for (const id of [
				unit.attackSkill,
				unit.fbackSkill,
				unit.parrySkill,
				unit.supportSkill,
				unit.ultimateSkill,
				unit.inputSkill,
				data.ai[unit.aiId]?.skill,
				...(unit.ruleIds ?? []).map((id: number) => data.rule[id].skill),
			]) {
				if (id !== undefined && id !== 0) {
					assert.ok(learned.has(id), `${type} ${unit.id} did not learn ${id}`);
				}
			}
		}
	}
	for (const passive of Object.values(data.passive)) {
		for (const [id] of passive.addbuff ?? []) ref('buff', id);
		for (const key of ['attackSkill', 'fbackSkill', 'supportSkill', 'ultimateSkill']) {
			if (passive[key] !== undefined) ref('skill', passive[key]);
		}
	}
	for (const skill of Object.values(data.skill)) {
		if (skill.tempSummon !== undefined) ref('summon', skill.tempSummon);
		for (const key of [
			'next',
			'combo',
			'kill',
			'spread',
			'attackSkill',
			'fbackSkill',
			'supportSkill',
			'ultimateSkill',
		]) {
			if (skill[key] !== undefined) ref('skill', skill[key]);
		}
		for (const [id] of [
			...(skill.addBuff ?? []),
			...(skill.afterSelfBuff ?? []),
			...(skill.rmeoveBuff ?? []),
		])
			ref('buff', id);
		if (skill.supportSkill !== undefined)
			assert.equal(data.skill[skill.supportSkill].func ?? 'normal', 'normal');
	}
	for (const buff of Object.values(data.buff)) {
		if (buff.skill !== undefined) ref('skill', buff.skill);
		if (buff.class === 'relife') assert.equal(buff.dieNotRemove, true);
	}
	for (const table of ['skill', 'buff', 'passive']) {
		for (const row of Object.values(data[table])) assert.equal(typeof row.magic, 'boolean');
	}
	for (const rule of Object.values(data.rule)) {
		if (rule.skill !== undefined) ref('skill', rule.skill);
		for (const line of rule.lines ?? []) ref('buff', line.buff[0]);
	}
	for (const ai of Object.values(data.ai)) {
		if (ai.skill !== undefined) ref('skill', ai.skill);
	}
	for (const side of Object.values(data.side)) {
		ref('zhen', side.zhen);
		assert.ok(side.unitAttrs.length <= data.zhen[side.zhen].pos.length);
		assert.equal(new Set(data.zhen[side.zhen].pos).size, data.zhen[side.zhen].pos.length);
		const [nx, ny] = data.zhen[side.zhen].mapsize;
		assert.ok(
			data.zhen[side.zhen].pos.every(
				(pos: number) => Number.isSafeInteger(pos) && pos >= 0 && pos < nx * ny,
			),
		);
		for (const id of side.unitAttrs) ref(side.type, id);
	}
	for (const row of Object.values(data.fight_global)) {
		for (const key of ['defaultAttackSkill', 'defaultProtectSkill', 'defaultFBackSkill']) {
			ref('skill', row[key]);
		}
		assert.equal(data.buff[row.protectBuff].class, 'protect');
		assert.equal(typeof row.duiwei, 'boolean');
	}
	for (const row of Object.values(data.attr)) {
		if (row.levelXls !== undefined) ref('attr', row.levelXls);
	}
	for (const row of Object.values(data.zhen)) {
		if (row.zhenSkill) ref('passive', row.zhenSkill);
		for (const id of row.posSkills ?? []) {
			if (id) ref('passive', id);
		}
	}
	for (const row of Object.values(data.fight)) {
		if (row.aSide !== undefined) ref('side', row.aSide);
		if (row.dSide !== undefined) ref('side', row.dSide);
	}
});

// character表由编号直接提供专属文案，示例覆盖现有单位和剑客、将军，不再导出年龄门派等组合特征。
test('xls data: character rows directly describe entry injury and death', () => {
	const data = readTables(path.join(root, 'resource/assets/json'));
	assert.equal(Object.keys(data.character).length, 11);
	assert.match(data.character[391].出场文本, /\$N.*\$w.*来吧/);
	assert.match(data.character[321].受伤文本, /呜呜.*\{伤害\}/);
	assert.match(data.character[392].死亡文本, /环顾四周.*斜阳/);
	for (const row of Object.values(data.character)) {
		assert.equal(row.年纪, undefined);
		assert.equal(row.门派, undefined);
		assert.equal(row.sex, undefined);
	}
});

function exampleBattle(data: XlsTestTables) {
	const fight = new tb.Fight(361, data.fight[361], 0);
	const sides: [tb.FightSide, tb.FightSide] = [new tb.FightSide(), new tb.FightSide()];
	let uid = 0;
	for (const side of sides) {
		for (let pos = 0; pos < 3; pos++) {
			const attr = tb.resolveXlsAttr(data, 'user', {
				id: 311,
				attr: 251,
			} as import('../../../src/fight/Datas/XlsUnitDatas').XlsUnitData);
			attr.point.sp = 30;
			attr.point.jp = 5;
			const unit = new tb.FightUnitUser(uid++, attr, { name: '配置验证单位' });
			for (const skill of Object.values(data.skill)) unit.addSkill(skill.id, 1);
			unit.setPos(pos);
			side.units.push(unit);
		}
	}
	fight.createMap(3, 3);
	fight.createSide(...sides);
	fight.nextTurn();
	return { fight, actor: sides[0].units[0], allies: sides[0].units, enemies: sides[1].units };
}

// 所有已实现func与特殊Buff类都应有表格实例，状态与计时边界也要有可查配置。
test('xls data: examples cover implemented functions, buff classes and timing modes', () => {
	const data = readTables(path.join(root, 'resource/assets/json'));
	const funcs = new Set(Object.values(data.skill).map((row) => row.func ?? 'normal'));
	for (const func of [
		'normal',
		'heal',
		'poison',
		'relife',
		'nohurt',
		'observe',
		'entrust',
		'mimic',
		'tempSummon',
	])
		assert.ok(funcs.has(func), func);
	const classes = new Set(Object.values(data.buff).map((row) => row.class));
	for (const type of [
		'buqu',
		'relife',
		'taunt',
		'reflect',
		'rest',
		'protect',
		'trap',
		'damageByUse',
		'lianxiangxiyu',
		'chuchukelian',
	])
		assert.ok(classes.has(type), type);
	const states = new Set(Object.values(data.buff).flatMap((row) => row.status));
	for (const state of ['封印', '沉默', '缠绕', '眩晕', '石化', '禁疗', '禁毒', '禁复活', '休息'])
		assert.ok(states.has(state), state);
	for (const turnType of [0, 1, 2])
		assert.ok(Object.values(data.buff).some((row) => row.func && row.turnType === turnType));
	assert.ok(
		Object.values(data.skill).some(
			(row) => row.func === 'mimic' && row.sel.target === tb.TargetSelectEnum.any,
		),
	);
	for (const field of [
		'next',
		'combo',
		'kill',
		'spread',
		'rmeoveBuff',
		'removeBuffTag',
		'afterSelfBuff',
		'attackSkill',
		'fbackSkill',
		'supportSkill',
		'ultimateSkill',
	]) {
		assert.ok(
			Object.values(data.skill).some((row) => row[field] !== undefined),
			field,
		);
	}
	register(data);
	for (const row of Object.values(data.buff)) {
		const { actor } = exampleBattle(data);
		const instance = tb.createBuff(actor, row.id, 1, 0, 0);
		assert.ok(instance, row.name);
		assert.equal(
			instance.constructor.name,
			row.class
				? (
						{
							buqu: 'BuffBuqu',
							relife: 'BuffRelife',
							taunt: 'BuffTaunt',
							reflect: 'BuffReflect',
							rest: 'BuffRest',
							protect: 'BuffProtect',
							trap: 'BuffTrap',
							damageByUse: 'BuffDamageByUse',
							lianxiangxiyu: 'BuffLianxiangxiyu',
							chuchukelian: 'BuffChuchukelian',
						} as Record<string, string>
					)[row.class]
				: 'FightBuff',
		);
	}
});

// 每条技能示例在满足前置条件时都能真实执行；托付走PC循环，模仿先提供来源记录。
test('xls data: every configured skill executes with its prerequisites', async (t) => {
	const data = readTables(path.join(root, 'resource/assets/json'));
	const previousGlobal = { ...tb.getFightGlobalData() };
	tb.setFightGlobalData({ ...data.fight_global[1], jiqi: true });
	t.after(() => tb.setFightGlobalData(previousGlobal));
	register(data);
	for (const row of Object.values(data.skill)) {
		// 为当前技能单独建场，避免冷却、状态和上一技能的结算影响本次配置验证。
		await t.test(`${row.id} ${row.name}`, async () => {
			const { fight, actor, allies, enemies } = exampleBattle(data);
			if (row.func === 'entrust') {
				fight.turn = 0;
				actor.attrOri.speed = 300;
				actor.calcAttr();
				const loop = new tb.FightLoopPC(fight);
				const inputUnits: any[] = [];
				loop.start();
				for (const unit of fight.getAllUnits()) unit.speedRand = 0;
				loop.nextTurn();
				loop.on('input', (unit) => {
					inputUnits.push(unit.uid);
					assert.ok(
						loop.onInput(
							unit.uid,
							unit === actor
								? {
										cmd: tb.FightCmdEnum.skill,
										skill: row.id,
										target: allies[1].uid,
									}
								: { cmd: tb.FightCmdEnum.defend },
						),
					);
				});
				try {
					await loop.processOneTurn(1);
					assert.deepEqual(inputUnits.slice(0, 2), [actor.uid, allies[1].uid]);
					assert.equal(inputUnits.filter((uid) => uid === allies[1].uid).length, 2);
				} finally {
					loop.end();
				}
				return;
			}

			if (row.func === 'tempSummon') {
				tb.initFightXls(data, () => fight.random());
				const owner = tb.createSideByXls(354).units[0];
				for (const [id, factory] of (owner as tb.FightUnitUser).tempSummons)
					(actor as tb.FightUnitUser).tempSummons.set(id, factory);
			}

			let target =
				row.sel.target === 0 ? actor : row.sel.target === 2 ? allies[1] : enemies[0];
			if (row.sel.target === tb.TargetSelectEnum.duiwei) {
				target = fight.selectMainTarget(actor, actor.findSkill(row.id));
			}
			const ctx = tb.initFightContex(fight);
			if (row.func === 'mimic') {
				const source = row.sel.target === tb.TargetSelectEnum.any ? enemies[1] : allies[1];
				fight.executeUnit(source, {
					cmd: tb.FightCmdEnum.skill,
					skill: 103,
					target: source.side === 0 ? enemies[0].uid : allies[2].uid,
				});
				target = row.sel.target === tb.TargetSelectEnum.any ? source : actor;
			}
			if (row.func === 'relife')
				fight.resolveAction(() =>
					target.onHurt(enemies[0], 'test', target.getHp(), ctx, { source: 'buff' }),
				);
			if (row.func === 'heal')
				fight.resolveAction(() =>
					target.onHurt(enemies[0], 'test', 80, ctx, { source: 'buff' }),
				);
			if (row.removeBuffTag)
				target.addBuff(actor, 'test', row.removeBuffTag === '增益' ? 201 : 227, 1, ctx);
			for (const [id] of row.rmeoveBuff ?? []) target.addBuff(actor, 'test', id, 1, ctx);
			const previousHp = target.getHp();
			const result = fight.executeUnit(actor, {
				cmd: tb.FightCmdEnum.skill,
				skill: row.id,
				target: target.uid,
			});
			assert.ok(result?.actionStarted, row.name);
			if (row.func === 'tempSummon') assert.ok(fight.getTempSummon(actor), row.name);
			if (row.rand === 1) assert.ok(actor.getSkillUseCount(row.id) > 0, row.name);
			if (row.func === 'heal' || row.func === 'relife')
				assert.ok(target.getHp() > previousHp, row.name);
			if (row.func === 'poison') assert.ok(target.getHp() < previousHp, row.name);
			for (const [id] of row.addBuff ?? [])
				assert.ok(target.findBuff(id), `${row.name}: ${id}`);
			for (const [id] of row.afterSelfBuff ?? [])
				assert.ok(actor.findBuff(id), `${row.name}: ${id}`);
			for (const [id] of row.rmeoveBuff ?? []) assert.equal(target.findBuff(id), undefined);
			if (row.removeBuffTag)
				assert.equal(target.findBuff(row.removeBuffTag === '增益' ? 201 : 227), undefined);
		});
	}
});

// 表格的陷阱应先表现攻击者出手，再结算陷阱并缠绕；原近身攻击被中断。
test('xls data: trap example interrupts movement after announcing the incoming attack', () => {
	const data = readTables(path.join(root, 'resource/assets/json'));
	register(data);
	const { fight, actor, enemies } = exampleBattle(data);
	fight.executeUnit(actor, { cmd: tb.FightCmdEnum.skill, skill: 128, target: actor.uid });
	const hp = actor.getHp();
	const result = fight.executeUnit(enemies[0], {
		cmd: tb.FightCmdEnum.skill,
		skill: 101,
		target: actor.uid,
	});
	assert.equal(actor.getHp(), hp);
	assert.ok(enemies[0].findBuff(206));
	assert.equal(actor.findBuff(205), undefined);
	const incoming = result.msgs.findIndex((msg) => msg[0] === 'skill' && msg[1] === 101);
	const trap = result.msgs.findIndex((msg) => msg[0] === 'buffTrigger' && msg[2] === 205);
	assert.ok(incoming >= 0 && trap > incoming);
});

// 表格展开后应能生成独立的玩家、怪物、召唤物及规则实例，并执行攻击、治疗和吸血技能。
test('xls data: template examples instantiate and execute real skills', () => {
	const data = readTables(path.join(root, 'resource/assets/json'));
	const previousGlobal = { ...tb.getFightGlobalData() };
	try {
		tb.setFightGlobalData(data.fight_global[1]);
		register(data);
		for (const row of Object.values(data.side)) {
			const first = makeSide(data, row);
			const second = makeSide(data, row);
			assert.notStrictEqual(first.units[0].attr.point, second.units[0].attr.point);
			const pets =
				row.type === 'user'
					? row.unitAttrs.filter((id: number) => data.user[id].fightSummon !== undefined)
							.length
					: 0;
			const soldiers =
				row.type === 'user' && row.unitAttrs.length === 1
					? (data.user[row.unitAttrs[0]].fightSoldiers ?? []).length
					: 0;
			assert.equal(first.units.length, row.unitAttrs.length + pets + soldiers);
			assert.equal(first.units.filter((unit) => unit.isSoldier()).length, soldiers);
			assert.equal(
				new Set([...first.units, ...second.units].map((unit) => unit.uid)).size,
				first.units.length * 2,
			);
		}
		const fight = new tb.Fight(361, data.fight[361], 0);
		const allies = makeSide(data, data.side[351]);
		const enemies = makeSide(data, data.side[352]);
		fight.createSide(allies, enemies);
		fight.nextTurn();
		const target = enemies.units[0];
		const hp = target.getHp();
		const attack = fight.executeUnit(allies.units[0], {
			cmd: tb.FightCmdEnum.skill,
			skill: 101,
			target: target.uid,
		});
		assert.ok(target.getHp() < hp);
		assert.ok(attack.msgs.some((msg) => msg[0] === 'costMp'));
		const users = allies.units.filter((unit) => unit.type === tb.UnitType.user);
		const mage = users[1];
		fight.resolveAction(() =>
			mage.onHurt(target, 'test', 100, tb.initFightContex(fight), { source: 'buff' }),
		);
		const beforeBlood = mage.getHp();
		const blood = fight.executeUnit(mage, {
			cmd: tb.FightCmdEnum.skill,
			skill: 103,
			target: target.uid,
		});
		assert.ok(mage.getHp() > beforeBlood);
		assert.ok(blood.msgs.length > 0);
		const beforeHeal = mage.getHp();
		fight.executeUnit(users[2], { cmd: tb.FightCmdEnum.skill, skill: 102, target: mage.uid });
		assert.ok(mage.getHp() > beforeHeal);
	} finally {
		tb.setFightGlobalData(previousGlobal);
	}
});
