import { selectSummonPos } from './SummonPos';
import { strict as assert } from 'node:assert';
import { BaseAttack, FightAttr, FightTypeAttr, ZeroBaseAttack } from './FightAttr';
import { FightSide } from './FightSide';
import { FightUnit } from './Unit/FightUnit';
import { FightUnitUser } from './Unit/FightUnitUser';
import { FightUnitSummon } from './Unit/FightUnitSummon';
import { FightUnitTempSummon } from './Unit/FightUnitTempSummon';
import { FightUnitMonster } from './Unit/FightUnitMonster';
import { FightUnitSoldier } from './Unit/FightUnitSoldier';
import { applyUnitTemplate } from './Unit/ApplyUnitTemplate';
import { AIData } from './Datas/AIDatas';
import { RuleData } from './Datas/RuleDatas';
import { ZhenData } from './ZhenDatas';
import { SkillData } from './Datas/SkillDatas';
import { BuffData } from './Datas/BuffDatas';
import { PassiveData } from './Datas/PassiveDatas';
import { XlsAttrData, XlsUnitType, xlsFightTypeAttr } from './Datas/XlsAttrDatas';
import { XlsSideData } from './Datas/XlsSideDatas';
import { XlsUserData, XlsUnitData } from './Datas/XlsUnitDatas';
import { IdLevelArray } from './struct';

/** 导出的JSON对象，以各表ID为键；本入口不读取文件，也不设置共享全局规则。 */
export interface FightXlsTables {
	/** 扁平属性预设表，组合键必须唯一。 */
	attr: Record<number, XlsAttrData>;
	/** 玩家模板表，含出战及替补宠物配置。 */
	user: Record<number, XlsUserData>;
	/** 宠物模板表，主人由创建队伍时绑定。 */
	summon: Record<number, XlsUnitData>;
	/** 战士模板表，对应soldier.xlsx/soldier_xls.json；旧宿主可省略，但引用fightSoldiers时必须提供对应模板。 */
	soldier?: Record<number, XlsUnitData>;
	/** 怪物模板表，AI和rule引用在创建时展开。 */
	monster: Record<number, XlsUnitData>;
	/** 同类型队伍表。 */
	side: Record<number, XlsSideData>;
	/** 阵法表；位置不能越界或重叠。 */
	zhen: Record<number, ZhenData>;
	/** 主动技能表，创建单位前注册。 */
	skill: Record<number, SkillData>;
	/** Buff表，创建单位前注册。 */
	buff: Record<number, BuffData>;
	/** 被动表，创建单位前注册。 */
	passive: Record<number, PassiveData>;
	/** AI表，怪物可选引用。 */
	ai: Record<number, AIData>;
	/** rule表，怪物可选引用。 */
	rule: Record<number, RuleData>;
}

type XlsContext = {
	tables: FightXlsTables;
	allocateUid: () => number;
	random: () => number;
};

let xlsContext: XlsContext;

// 一次组队的阵位、UID和已占位置；延迟创建的宠物/战士工厂继续捕获同一份依赖。
type SideContext = XlsContext & {
	side: FightSide;
	map: { nx: number; ny: number };
	positions: readonly number[];
	zhen: ZhenData;
	slots: readonly number[];
	reserved: Set<number>;
	occupied: Set<number>;
	uids: Set<number>;
};

/** 绑定组队表、宿主UID分配器和战斗随机源；技能、Buff和被动须事先注册。随机源返回[0,1)，不重置宿主UID计数。 */
export function initFightXls(
	tables: FightXlsTables,
	allocateUid: () => number,
	random: () => number,
) {
	assert.equal(typeof allocateUid, 'function', 'A global UID allocator is required');
	assert.equal(typeof random, 'function', 'A random source is required');
	xlsContext = { tables, allocateUid, random };
}

function findRow<T>(rows: Record<number, T>, id: number, name: string): T {
	const row = rows[id];
	assert.ok(row, `Unknown ${name}: ${id}`);
	return row;
}

function expandAttack(data?: Partial<BaseAttack>): BaseAttack {
	return {
		...ZeroBaseAttack(),
		...data,
	};
}

function expandAttackGroup(data?: xlsFightTypeAttr): FightTypeAttr {
	return {
		base: expandAttack(data?.base),
		kill: expandAttack(data?.kill),
		next: expandAttack(data?.next),
		spread: expandAttack(data?.spread),
		fback: expandAttack(data?.fback),
		final: { bloodP: 0, dbackP: 0, immunity: 0, immunityP: 0, bloodPAnit: 0, ...data?.final },
	};
}

/** 显式attr优先；否则严格匹配类型、等级、难度，不近似匹配也不回退其他类型。 */
export function resolveXlsAttr(
	tables: FightXlsTables,
	type: XlsUnitType,
	unit: XlsUnitData,
): FightAttr {
	let row: XlsAttrData;
	if (unit.attr !== undefined) {
		row = findRow(tables.attr, unit.attr, 'attr');
		assert.equal(row.type, type, `Attribute type mismatch for ${type} ${unit.id}`);
	} else {
		assert.ok(
			Number.isSafeInteger(unit.grade) && unit.grade >= 0,
			'grade must be a nonnegative integer',
		);
		assert.ok(
			Number.isSafeInteger(unit.diff) && unit.diff >= 1 && unit.diff <= 5,
			'diff must be in 1..5',
		);
		const matches = Object.values(tables.attr).filter(
			(value) =>
				value.type === type && value.grade === unit.grade && value.diff === unit.diff,
		);
		assert.equal(
			matches.length,
			1,
			`Expected one attr for ${type}/${unit.grade}/${unit.diff}, found ${matches.length}`,
		);
		row = matches[0];
	}

	return Object.assign(new FightAttr(), {
		point: {
			hp: row.hp,
			hpMax: row.hp,
			mp: row.mp ?? 0,
			mpMax: row.mp ?? 0,
			sp: 0,
			spMax: row.spMax ?? 0,
			jp: 0,
			jpMax: row.jpMax ?? 0,
		},
		speed: row.speed ?? 0,
		grade: row.grade,
		career: row.career,
		weapon: row.weapon ?? 0,
		charProp: row.charProp ?? 0,
		weaponProp: row.weaponProp ?? 0,
		damageLimit: row.damageLimit ?? 0,
		physic: expandAttackGroup(row.physic),
		magic: expandAttackGroup(row.magic),
		heal: expandAttack(row.heal),
		poison: expandAttack(row.poison),
	});
}

/** 只传队伍ID；共享依赖来自initFightXls，地图尺寸来自阵法mapsize，不绑定阵营或开始战斗。 */
export function createSideByXls(id: number): FightSide {
	assert.ok(xlsContext, 'Call initFightXls before createSideByXls');
	const context = xlsContext;
	const row = findRow(context.tables.side, id, 'side');
	assert.ok(row.type === 'user' || row.type === 'monster', 'side.type must be user or monster');
	if (row.type === 'user' && row.ids.length === 1) {
		return createSolo(context, row);
	}

	return createParty(context, row);
}

// 单人玩家与战士共用玩家阵法；先占全部主阵位，再安排宠物。
function createSolo(context: XlsContext, row: XlsSideData): FightSide {
	const ownerId = row.ids[0];
	const user = findRow(context.tables.user, ownerId, 'user');
	const soldierIds = user.fightSoldiers ?? [];
	for (const id of soldierIds) findRow(context.tables.soldier ?? {}, id, 'soldier');
	const build = createSideContext(
		context,
		user.zhen ?? row.zhen,
		1 + soldierIds.length,
		user.zhenPos,
	);
	const owner = addUnit(
		build,
		'user',
		ownerId,
		build.positions[0],
		build.slots[0],
	) as FightUnitUser;
	for (const [index, id] of soldierIds.entries()) {
		const soldier = addUnit(
			build,
			'soldier',
			id,
			build.positions[index + 1],
			build.slots[index + 1],
		) as FightUnitSoldier;
		soldier.user = owner.uid;
		owner.soldiers.set(
			id,
			() =>
				createUnit(build, 'soldier', id, false, build.slots[index + 1]) as FightUnitSoldier,
		);
	}
	addUserSummons(build, owner, user);
	return build.side;
}

// 多人玩家与怪物按队伍阵法逐个创建，保持主人及其宠物的原生成顺序。
function createParty(context: XlsContext, row: XlsSideData): FightSide {
	const build = createSideContext(context, row.zhen, row.ids.length, row.zhenPos);
	row.ids.forEach((id, index) => {
		const unit = addUnit(build, row.type, id, build.positions[index], build.slots[index]);
		if (row.type === 'user') {
			addUserSummons(build, unit as FightUnitUser, context.tables.user[id]);
		}
	});
	return build.side;
}

// 集中校验实际使用的地图和主阵位，预留位置供宠物避让。
function createSideContext(
	context: XlsContext,
	zhenId: number,
	mainCount: number,
	zhenPos?: number[],
): SideContext {
	const zhen = findRow(context.tables.zhen, zhenId, 'zhen');
	assert.ok(zhen.mapsize?.length === 2, 'Formation mapsize is required');
	const map = { nx: zhen.mapsize[0], ny: zhen.mapsize[1] };
	assert.ok(
		Number.isSafeInteger(map.nx) && map.nx > 0 && Number.isSafeInteger(map.ny) && map.ny > 0,
		'Invalid map dimensions',
	);
	assert.ok(zhen.pos.length >= mainCount, 'Formation has too few positions');
	const slots =
		zhenPos?.slice(0, mainCount) ?? Array.from({ length: mainCount }, (_, index) => index);
	assert.ok(slots.length >= mainCount, 'Formation has too few positions');
	assert.ok(
		slots.every((slot) => Number.isSafeInteger(slot) && slot >= 0 && slot < zhen.pos.length),
		'Invalid formation slot',
	);
	const positions = slots.map((slot) => zhen.pos[slot]);
	const reserved = new Set(positions);
	assert.equal(reserved.size, mainCount, 'Occupied position in formation');
	assert.ok(
		[...reserved].every(
			(pos) => Number.isSafeInteger(pos) && pos >= 0 && pos < map.nx * map.ny,
		),
		'Invalid formation position',
	);
	const side = new FightSide();
	side.mapsize = [map.nx, map.ny];
	return {
		...context,
		side,
		map,
		zhen,
		slots,
		positions,
		reserved,
		occupied: new Set(),
		uids: new Set(),
	};
}

// 只创建独立单位，不占位置；初始成员与延迟召唤工厂复用同一入口。
function createUnit(
	context: SideContext,
	type: XlsUnitType,
	id: number,
	temp = false,
	slot?: number,
): FightUnit {
	const { tables, allocateUid, uids } = context;
	const template = findRow(tables[type] ?? {}, id, type);
	const attr = resolveXlsAttr(tables, type, template);
	const uid = allocateUid();
	assert.ok(Number.isSafeInteger(uid) && !uids.has(uid), `Invalid or repeated UID: ${uid}`);
	uids.add(uid);
	const Unit = {
		user: FightUnitUser,
		soldier: FightUnitSoldier,
		summon: temp ? FightUnitTempSummon : FightUnitSummon,
		monster: FightUnitMonster,
	}[type];
	const unit = new Unit(uid, attr, template);
	const passiveSkills: IdLevelArray = [...(template.passiveSkills ?? [])];
	if (slot !== undefined) {
		const { zhen } = context;
		const lv = zhen.zhenLevel ?? 1
		if (zhen.zhenSkill) passiveSkills.push([zhen.zhenSkill, lv]);
		const posSkill = zhen.posSkills?.[slot];
		if (posSkill) passiveSkills.push([posSkill, lv]);
	}
	applyUnitTemplate(unit, { ...template, attr, passiveSkills });
	if (unit instanceof FightUnitMonster) {
		unit.monsterId = template.id;
		if (template.extraAction) unit.setExtraActions(template.extraAction);
		if (template.inputSkill !== undefined) unit.inputSkill = template.inputSkill;
	}
	if (
		template.aiId !== undefined &&
		(unit instanceof FightUnitMonster || unit instanceof FightUnitSoldier)
	) {
		unit.setAI(findRow(tables.ai, template.aiId, 'ai'));
	}
	if (unit instanceof FightUnitMonster && template.ruleIds) {
		unit.setRules(template.ruleIds.map((ruleId) => findRow(tables.rule, ruleId, 'rule')));
	}
	return unit;
}

function addUnit(
	context: SideContext,
	type: XlsUnitType,
	id: number,
	pos: number,
	slot?: number,
): FightUnit {
	const { map, occupied, side } = context;
	assert.ok(
		Number.isSafeInteger(pos) && pos >= 0 && pos < map.nx * map.ny,
		`Invalid ${type} position: ${pos}`,
	);
	assert.ok(!occupied.has(pos), `Occupied position: ${pos}`);
	occupied.add(pos);
	const unit = createUnit(context, type, id, false, slot);
	unit.setPos(pos);
	side.units.push(unit);
	return unit;
}

// 注册临时/备用宠物工厂，并安排普通出战宠物；不负责玩家或战士的位置。
function addUserSummons(context: SideContext, owner: FightUnitUser, user: XlsUserData) {
	const { tables, map, occupied, reserved, random } = context;
	for (const id of Object.keys(tables.summon).map(Number)) {
		owner.tempSummons.set(
			id,
			() => createUnit(context, 'summon', id, true) as FightUnitTempSummon,
		);
	}
	for (const id of user.summons ?? []) findRow(tables.summon, id, 'summon');
	for (const id of user.summons ?? []) {
		if (id === user.fightSummon) continue;

		owner.summons.set(id, () => createUnit(context, 'summon', id) as FightUnitSummon);
	}
	if (user.fightSummon !== undefined) {
		const pos = selectSummonPos(owner.pos, map, occupied, reserved, random);
		const summon = addUnit(context, 'summon', user.fightSummon, pos) as FightUnitSummon;
		summon.user = owner.uid;
	}
}
