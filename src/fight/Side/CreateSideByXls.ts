import { selectSummonPos } from '../Map/SummonPos';
import { strict as assert } from 'node:assert';
import { BaseAttack, FightAttr, FightTypeAttr, ZeroBaseAttack } from '../FightAttr';
import { createSideFormation, getFormationPassives } from './SideFormation';
import { FightSide } from './FightSide';
import { FightUnit } from '../Unit/FightUnit';
import { FightUnitUser } from '../Unit/FightUnitUser';
import { FightUnitSummon } from '../Unit/FightUnitSummon';
import { FightUnitTempSummon } from '../Unit/FightUnitTempSummon';
import { FightUnitMonster } from '../Unit/FightUnitMonster';
import { FightUnitSoldier } from '../Unit/FightUnitSoldier';
import { applyUnitTemplate } from '../Unit/ApplyUnitTemplate';
import { AIData } from '../Datas/AIDatas';
import { RuleData } from '../Datas/RuleDatas';
import { ZhenData } from '../Datas/ZhenDatas';
import { SkillData } from '../Datas/SkillDatas';
import { BuffData } from '../Datas/BuffDatas';
import { PassiveData } from '../Datas/PassiveDatas';
import { XlsAttrData, XlsUnitType, xlsFightTypeAttr } from '../Datas/XlsAttrDatas';
import { XlsSideData } from '../Datas/XlsSideDatas';
import { XlsUserData, XlsUnitData } from '../Datas/XlsUnitDatas';
import { mergeTableLevel } from '../Skills/Calc';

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

/** 按对方玩家等级生成怪物时传入的参考等级，不修改怪物模板。 */
export interface MonsterGradeParam {
	/** 对方玩家平均等级，非负安全整数；由宿主统计并向下取整，不含战士及宠物。 */
	avg: number;
	/** 对方玩家最高等级，非负安全整数且不小于avg。 */
	max: number;
}

type XlsContext = {
	tables: FightXlsTables;
	random: () => number;
	grades?: MonsterGradeParam;
};

let xlsContext: XlsContext;

// 只有XLS阵营保存表格建队依赖，普通FightSide不依赖具体数据来源。
class XlsFightSide extends FightSide {
	constructor(private readonly context: XlsContext) {
		super();
	}
	override createNextBo(): FightSide {
		return createXlsSide(this.context, this.nextBo);
	}
}

// 一次组队的阵位和已占位置；延迟创建的宠物/战士工厂继续捕获同一份依赖。
type SideContext = XlsContext & {
	side: FightSide;
	map: { nx: number; ny: number };
	positions: readonly number[];
	zhen: ZhenData;
	slots: readonly number[];
	reserved: Set<number>;
	occupied: Set<number>;
};

/** 绑定组队表和战斗随机源；技能、Buff和被动须事先注册。随机源返回[0,1)，单位UID由FightUnit统一分配。 */
export function initFightXls(tables: FightXlsTables, random: () => number) {
	assert.equal(typeof random, 'function', 'A random source is required');
	xlsContext = { tables, random };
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

// 标量与等端区间不抽样；其余闭区间均匀取整数，先等级后难度。
function sampleXlsValue(
	value: number | [number, number],
	name: string,
	min: number,
	max: number,
	random?: () => number,
): number {
	const bounds = Array.isArray(value) ? value : [value, value];
	assert.ok(
		bounds.length === 2 &&
			bounds.every((v) => Number.isSafeInteger(v) && v >= min && v <= max) &&
			bounds[0] <= bounds[1] &&
			Number.isSafeInteger(bounds[1] - bounds[0] + 1),
		`Invalid ${name}: expected an integer or inclusive [min,max] in ${min}..${max}`,
	);
	if (bounds[0] === bounds[1]) return bounds[0];

	assert.equal(typeof random, 'function', `A random source is required for ${name} range`);
	const draw = random();
	assert.ok(Number.isFinite(draw) && draw >= 0 && draw < 1, 'Random source must return [0,1)');
	return bounds[0] + Math.floor(draw * (bounds[1] - bounds[0] + 1));
}

// 只合并战斗数值；ID、等级、难度、职业及枚举始终来自基准行，不递归展开成长引用。
function growXlsAttr(row: XlsAttrData, growth: XlsAttrData, level: number): XlsAttrData {
	const result = { ...row };
	const scalars = ['hp', 'mp', 'speed', 'spMax', 'jpMax', 'damageLimit'] as const;
	Object.assign(
		result,
		mergeTableLevel(
			Object.fromEntries(scalars.map((key) => [key, row[key] ?? 0])),
			undefined,
			Object.fromEntries(scalars.map((key) => [key, growth[key] ?? 0])),
			level,
		),
	);
	for (const group of ['physic', 'magic'] as const) {
		result[group] = { ...row[group] };
		for (const stage of ['base', 'next', 'kill', 'spread', 'fback', 'final'] as const) {
			result[group][stage] = mergeTableLevel(
				row[group]?.[stage],
				undefined,
				growth[group]?.[stage],
				level,
			);
		}
	}
	for (const group of ['heal', 'poison'] as const) {
		result[group] = mergeTableLevel(row[group], undefined, growth[group], level);
	}
	return result;
}

/** 显式attr优先且忽略grade/diff；否则按类型、抽样难度及不高于抽样等级的最高基准档查找，级差按levelXls成长。区间需传入战斗随机源。 */
export function resolveXlsAttr(
	tables: FightXlsTables,
	type: XlsUnitType,
	unit: XlsUnitData,
	random?: () => number,
	grades?: MonsterGradeParam,
): FightAttr {
	let row: XlsAttrData;
	let grade: number;
	if (unit.attr !== undefined) {
		row = findRow(tables.attr, unit.attr, 'attr');
		assert.equal(row.type, type, `Attribute type mismatch for ${type} ${unit.id}`);
		grade = row.grade;
	} else {
		if (unit.gradeType !== undefined) {
			assert.ok(unit.gradeType === 'avg' || unit.gradeType === 'max', 'Invalid gradeType');
			assert.ok(grades, `Grade parameters are required for gradeType=${unit.gradeType}`);
			grade = sampleXlsValue(
				grades[unit.gradeType],
				'grade parameter',
				0,
				Number.MAX_SAFE_INTEGER,
			);
		} else {
			grade = sampleXlsValue(unit.grade, 'grade', 0, Number.MAX_SAFE_INTEGER, random);
		}
		const diff = sampleXlsValue(unit.diff, 'diff', 1, 5, random);
		const candidates = Object.values(tables.attr).filter(
			(value) => value.type === type && value.grade <= grade && value.diff === diff,
		);
		const baseGrade = candidates.reduce((best, value) => Math.max(best, value.grade), -1);
		const matches = candidates.filter((value) => value.grade === baseGrade);
		assert.equal(
			matches.length,
			1,
			`Expected one attr for ${type}/${grade}/${diff}, found ${matches.length}`,
		);
		row = matches[0];
		if (grade !== row.grade) {
			assert.ok(
				row.levelXls !== undefined,
				`Expected one attr for ${type}/${grade}/${diff}, found 0: base ${row.id} has no levelXls`,
			);
			const growth = findRow(tables.attr, row.levelXls, 'growth attr');
			assert.equal(growth.type, type, `Attribute type mismatch for growth ${row.levelXls}`);
			row = growXlsAttr(row, growth, grade - row.grade);
		}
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
		grade,
		career: row.career,
		sex: row.sex,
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
	return createXlsSide(context, id);
}

// 换波时复用原上下文，保留参考等级。
function createXlsSide(context: XlsContext, id: number): FightSide {
	const row = findRow(context.tables.side, id, 'side');
	assert.ok(row.type === 'user' || row.type === 'monster', 'side.type must be user or monster');
	const side =
		row.type === 'user' && row.unitAttrs.length === 1
			? createSolo(context, row)
			: createParty(context, row);
	side.nextBo = row.nextBo;
	return side;
}

/** 按参考玩家等级创建monster队伍；只接受side表monster队伍ID，avg/max只影响gradeType对应模板，显式attr仍优先。沿用initFightXls的随机源，UID由FightUnit统一分配，不污染后续建队。 */
export function createMonsterByGrade(id: number, param: MonsterGradeParam): FightSide {
	assert.ok(xlsContext, 'Call initFightXls before createMonsterByGrade');
	const row = findRow(xlsContext.tables.side, id, 'side');
	assert.equal(row.type, 'monster', 'createMonsterByGrade requires a monster side');
	assert.ok(
		param &&
			Number.isSafeInteger(param.avg) &&
			param.avg >= 0 &&
			Number.isSafeInteger(param.max) &&
			param.max >= param.avg,
		'Invalid monster grade parameters: expected 0 <= avg <= max as safe integers',
	);
	return createXlsSide({ ...xlsContext, grades: { ...param } }, id);
}

// 单人玩家与战士共用玩家阵法；先占全部主阵位，再安排宠物。
function createSolo(context: XlsContext, row: XlsSideData): FightSide {
	const ownerId = row.unitAttrs[0];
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
	const build = createSideContext(context, row.zhen, row.unitAttrs.length, row.zhenPos);
	row.unitAttrs.forEach((id, index) => {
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
	const { map, slots, positions, reserved } = createSideFormation(zhen, mainCount, zhenPos);
	const side = new XlsFightSide(context);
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
	const { tables } = context;
	const template = findRow(tables[type] ?? {}, id, type);
	const attr = resolveXlsAttr(tables, type, template, context.random, context.grades);
	const Unit = {
		user: FightUnitUser,
		soldier: FightUnitSoldier,
		summon: temp ? FightUnitTempSummon : FightUnitSummon,
		monster: FightUnitMonster,
	}[type];
	const unit = new Unit(template.id, attr, template);
	const passiveSkills = getFormationPassives(context.zhen, slot, template.passiveSkills);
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
