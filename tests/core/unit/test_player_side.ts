import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CreatePlayerSide, PlayerData } from '../../../src';
import { CreateTeamSide, TeamData } from '../../../src';
import {
	Fight,
	FightData,
	FightLoopPC,
	FightClient,
	FightCmdEnum,
	TargetSelectEnum,
	initSkills,
	initPassives,
	FightAttr,
	ZeroBaseAttack,
	ZeroFinalAttack,
	PlayerUnitData,
	FightUnitUser,
	FightUnitSummon,
	FightUnitSoldier,
	initZhens,
} from '../../../src';

function attr(id: number): PlayerUnitData {
	const value = new FightAttr();
	value.point = { hp: 40, hpMax: 100, mp: 5, mpMax: 20 };
	value.speed = 0;
	value.grade = 10;
	value.career = '测试';
	const group = () => ({
		base: { ...ZeroBaseAttack(), attack: 30 },
		next: { ...ZeroBaseAttack(), attack: 7 },
		kill: ZeroBaseAttack(),
		spread: ZeroBaseAttack(),
		fback: ZeroBaseAttack(),
		final: ZeroFinalAttack(),
	});
	value.physic = group();
	value.magic = group();
	value.heal = ZeroBaseAttack();
	value.poison = ZeroBaseAttack();
	return { id, name: `单位${id}`, attr: value, dieStay: false };
}
function player(id = 0) {
	return {
		attr: attr(id),
		zhen: 610,
		zhenPos: [1, 0],
		fightSummon: id + 10,
		summons: [attr(id + 10), attr(id + 11)],
		fightSoldiers: [id + 20],
		soliders: [attr(id + 20)],
	};
}
function setup() {
	initZhens([{ name: '测试配置', id: 610, mapsize: [3, 4], pos: [4, 7, 10] }]);
}

// 单人队从玩家数据创建本人、战士及宠物，保持当前资源和上限，并为宠物绑定主人。
test('player side: builds owned units using player attributes and formation', () => {
	setup();
	const input = player();
	const before = JSON.stringify(input);
	const side = CreatePlayerSide(input);
	assert.deepEqual(side.mapsize, [3, 4]);
	assert.deepEqual(
		side.units.map((unit) => unit.dataId),
		[0, 20, 10],
	);
	assert.ok(side.units[0] instanceof FightUnitUser);
	assert.ok(side.units[1] instanceof FightUnitSoldier);
	assert.ok(side.units[2] instanceof FightUnitSummon);
	assert.equal((side.units[1] as FightUnitSoldier).user, side.units[0].uid);
	assert.equal((side.units[2] as FightUnitSummon).user, side.units[0].uid);
	assert.deepEqual(
		side.units.map((unit) => unit.pos),
		[7, 4, 6],
	);
	assert.equal(side.units[0].getHp(), 40);
	assert.equal(side.units[0].getHpMax(), 100);
	assert.equal(side.units[0].attr.point.mpMax, 20);
	assert.equal(JSON.stringify(input), before);
	side.units[0].attrOri.physic.base.attack = 999;
	assert.equal(JSON.stringify(input), before);
});

// 备用宠物由玩家库存创建，每次生成独立实例，创建后修改宿主库存不改变本场备用数据。
test('player side: reserve summon factories capture independent owned data', () => {
	setup();
	const input = player();
	const side = CreatePlayerSide(input);
	const owner = side.units[0] as FightUnitUser;
	assert.equal(owner.summons.has(10), false);
	assert.equal(owner.summons.has(11), true);
	input.summons[1].attr.point.hp = 1;
	const first = owner.summons.get(11)();
	const second = owner.summons.get(11)();
	assert.equal(first.dataId, 11);
	assert.equal(first.user, owner.uid);
	assert.equal(first.getHp(), 40);
	assert.notEqual(first, second);
	assert.notEqual(first.attrOri, second.attrOri);
});

// 组队先预留所有玩家主阵位，每人仅携带自己的出战宠物，不带单人战士。
test('team side: uses shared formation and only each players active summon', () => {
	setup();
	const inputs = [player(0), player(100)];
	inputs[0].zhen = 999;
	inputs[0].zhenPos = [0, 0];
	const side = CreateTeamSide({ players: inputs, zhen: 610, zhenPos: [1, 0] });
	const owners = side.units.filter((unit) => unit instanceof FightUnitUser);
	assert.deepEqual(
		owners.map((unit) => unit.dataId),
		[0, 100],
	);
	assert.deepEqual(
		owners.map((unit) => unit.pos),
		[7, 4],
	);
	assert.equal(side.units.length, 4);
	assert.equal(
		side.units.some((unit) => unit instanceof FightUnitSoldier),
		false,
	);
	assert.equal(new Set(side.units.map((unit) => unit.pos)).size, 4);
	assert.equal(
		(side.units.find((unit) => unit.dataId === 110) as FightUnitSummon).user,
		owners[1].uid,
	);
});

// 普通JSON属性恢复为FightAttr实例，完整资源及独立阶段属性保留，零HP作为死亡初始状态。
test('player side: restores JSON attributes and preserves full snapshot values', () => {
	setup();
	const data = attr(300);
	data.attr.point = { hp: 0, hpMax: 100, mp: 0, mpMax: 20, sp: 12, spMax: 50, jp: 3, jpMax: 10 };
	const json: PlayerUnitData = JSON.parse(JSON.stringify(data));
	const side = CreatePlayerSide({ attr: json, zhen: 610 });
	const unit = side.units[0];
	assert.ok(unit.attrOri instanceof FightAttr);
	assert.equal(unit.isDied(), true);
	assert.equal(unit.attr.point.mp, 0);
	assert.equal(unit.attr.point.sp, 12);
	assert.equal(unit.attr.point.jp, 3);
	assert.equal(unit.attr.grade, 10);
	assert.equal(unit.attr.physic.next.attack, 7);
	assert.equal(unit.attr.physic.base.attack, 30);
	unit.attrOri.point.mp = 15;
	assert.equal(json.attr.point.mp, 0);
});

// 玩家库存中的零号宠物正常出战，选择不存在的宠物和战士应明确报错。
test('player side: zero owned ids are valid and missing selections fail', () => {
	setup();
	const input = { attr: attr(1), zhen: 610, fightSummon: 0, summons: [attr(0)] };
	assert.deepEqual(
		CreatePlayerSide(input).units.map((unit) => unit.dataId),
		[1, 0],
	);
	assert.throws(() => CreatePlayerSide({ ...input, fightSummon: 5 }), /summon/i);
	assert.throws(() => CreatePlayerSide({ ...input, fightSoldiers: [5] }), /soldier/i);
});

// 重复UID、重叠阵位及空队伍应在建队入口被拒绝，避免进入战斗后产生歧义。
test('player and team sides: reject duplicate identities and invalid formations', () => {
	setup();
	const input = player();
	input.summons[1].id = input.summons[0].id;
	assert.throws(() => CreatePlayerSide(input), /IDs.*repeat/i);
	assert.throws(() => CreatePlayerSide({ ...player(), zhenPos: [0, 0] }), /position|slot/i);
	assert.throws(() => CreateTeamSide({ players: [], zhen: 610 }), /empty|player/i);
});

// 玩家原有技能及阵法被动一起装配，宠物保留自己的属性而不继承主阵位被动。
test('player side: learns snapshot skills and applies formation passives only to main units', () => {
	setup();
	initSkills([
		{
			id: 620,
			name: '攻击',
			magic: false,
			rand: 1,
			sel: { target: TargetSelectEnum.enemy },
			attack: {},
			final: {},
		},
	]);
	initPassives([
		{
			id: 621,
			name: '阵法',
			desc: '',
			status: [],
			tags: [],
			magic: false,
			attackType: 'base',
			attack: {},
			final: {},
			attr: { speed: 10 },
		},
	]);
	initZhens([{ name: '测试配置', id: 610, mapsize: [3, 4], pos: [4, 7], zhenSkill: 621 }]);
	const input: PlayerData = player();
	input.attr.skills = [[620, 2]];
	input.attr.attackSkill = 620;
	input.attr.weaponName = '玩家兵器';
	const side = CreatePlayerSide(input);
	const owner = side.units[0];
	assert.equal(owner.findSkill(620).level, 2);
	assert.equal(owner.display.weaponName, '玩家兵器');
	assert.equal(owner.getSpeed(), 10);
	assert.equal(side.units[1].getSpeed(), 10);
	assert.equal(side.units[2].getSpeed(), 0);
	assert.equal(input.attr.attr.speed, 0);
});

// 玩家库存备用宠物走现有召唤结算，主人UID为0有效，新单位完整消息可同步客户端。
test('player side: reserve pets work through combat summon and client messages', () => {
	setup();
	const side = CreatePlayerSide(player());
	const enemy = CreatePlayerSide({ attr: attr(200), zhen: 610 });
	const fight = new Fight(1, {} as FightData, 0);
	fight.createSide(side, enemy);
	const loop = new FightLoopPC(fight);
	const client = new FightClient();
	client.bindFightLoop(loop);
	loop.start();
	try {
		const owner = side.units[0] as FightUnitUser;
		const ctx = fight.processUnit(owner, { cmd: FightCmdEnum.summon, summon: 11 });
		assert.ok(ctx.msgs.some((msg) => msg[0] === 'summon' && msg[3].dataId === 11));
		loop.bcMsg(ctx.msgs);
		assert.equal(client.checkSame(fight), true);
		assert.equal(
			side.units.some((unit) => unit.dataId === 10),
			false,
		);
		assert.equal(
			(side.units.find((unit) => unit.dataId === 11) as FightUnitSummon).user,
			owner.uid,
		);
		assert.equal(owner.summons.has(11), false);
	} finally {
		loop.end();
	}
});

// 四邻被主阵位占满时只抽样一次并使用传入战斗随机源，非正方地图之外也覆盖方形兜底路径。
test('team side: surrounded pets use provided deterministic random source', () => {
	initZhens([{ name: '测试配置', id: 611, mapsize: [3, 3], pos: [4, 1, 3, 5, 7] }]);
	const inputs: TeamData = {
		players: Array.from({ length: 5 }, (_, id) => ({ attr: attr(id) })),
		zhen: 611,
	};
	inputs.players[0].fightSummon = 10;
	inputs.players[0].summons = [attr(10)];
	let draws = 0;
	const side = CreateTeamSide(inputs, () => {
		draws++;
		return 0.9;
	});
	assert.equal(draws, 1);
	assert.equal(side.units.find((unit) => unit.dataId === 10).pos, 8);
	assert.throws(() => CreateTeamSide(inputs), /random source/);
});
