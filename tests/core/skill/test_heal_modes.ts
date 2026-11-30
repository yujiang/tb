import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
	FightAttr,
	FightUnitUser,
	FightCmdEnum,
	TargetSelectEnum,
	initSkills,
	initAllDatas,
	SkillData,
} from '../../../src';
import * as path from 'node:path';
import { setupChain } from '../../fixtures/skill_chain';

const groupId = 421;
const primaryId = 422;
const spreadId = 423;

function setup(hps = [200, 100, 300, 400]) {
	const s = setupChain({ rootSelfBuff: false, finalReactions: false });
	const common: SkillData = {
		id: groupId,
		name: '群体治疗测试',
		func: 'heal',
		magic: true,
		nomove: 1,
		rand: 1,
		sel: { target: TargetSelectEnum.friend, num: 99 },
		attack: { attack: 15 },
		final: {},
		cost: { mp: 10 },
		cd: 2,
	};
	initSkills([
		common,
		{
			...common,
			id: primaryId,
			name: '主目标治疗',
			sel: { target: TargetSelectEnum.friend },
			attack: { attack: 30 },
			cost: { mp: 8 },
			spread: spreadId,
		},
		{
			...common,
			id: spreadId,
			name: '溅射治疗',
			sel: { target: TargetSelectEnum.friend, num: 2, sortAttr: 'hpp' },
			attack: { attack: 10 },
			attackLevel: { attack: 5 },
			cost: { mp: 99 },
			cd: 9,
		},
	]);
	s.actor.addSkill(groupId, 1);
	s.actor.addSkill(primaryId, 2);
	s.actor.attr.point.hp = 500;
	const allies = hps.map((hp, index) => {
		const attr = Object.assign(new FightAttr(), structuredClone(s.actor.attrOri));
		attr.point.hp = hp;
		const ally = new FightUnitUser(3 + index, attr, { name: `治疗队友${index}` });
		ally.setFight(s.fight, s.actor.side);
		s.fight.getSide(s.actor.side).units.push(ally);
		return ally;
	});
	return { ...s, allies };
}

// 群体治疗覆盖所有存活己方单位（含自己），不治疗敌方；费用、冷却和使用次数只计算一次。
test('heal modes: group healing treats every ally once and charges one cast', () => {
	const s = setup();
	const ctx = s.fight.processUnit(s.actor, { cmd: FightCmdEnum.skill, skill: groupId });
	assert.deepEqual(
		[s.actor.getHp(), ...s.allies.map((unit) => unit.getHp())],
		[615, 315, 215, 415, 515],
	);
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'heal').length, 5);
	assert.equal(
		ctx.msgs.some((msg) => msg[0] === 'spread'),
		false,
	);
	assert.equal(s.actor.attr.point.mp, 90);
	assert.equal(s.actor.getSkillCd(groupId), 2);
	assert.equal(s.actor.getSkillUseCount(groupId), 1);
	assert.deepEqual([s.target.getHp(), s.other.getHp()], [1000, 1000]);
});

// 主目标优先治疗，子技能选择另外两个血量比例最低的队友，继承技能等级，不重复费用或冷却。
test('heal modes: primary healing splashes exactly two distinct allies using child values', () => {
	const s = setup();
	const ctx = s.fight.processUnit(s.actor, {
		cmd: FightCmdEnum.skill,
		skill: primaryId,
		target: s.allies[0].uid,
	});
	assert.deepEqual(
		[s.actor.getHp(), ...s.allies.map((unit) => unit.getHp())],
		[500, 330, 220, 420, 400],
	);
	assert.deepEqual(
		ctx.msgs.find((msg) => msg[0] === 'spread'),
		['spread', [s.allies[1].uid, s.allies[2].uid]],
	);
	assert.deepEqual(
		ctx.msgs.filter((msg) => msg[0] === 'heal').map((msg) => msg[1]),
		['heal', 'spread', 'spread'],
	);
	assert.equal(s.actor.attr.point.mp, 92);
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'costMp').length, 1);
	assert.equal(s.actor.getSkillCd(primaryId), 2);
	assert.equal(s.actor.getSkillCd(spreadId), 0);
	assert.equal(s.actor.getSkillUseCount(primaryId), 1);
	assert.equal(s.actor.getSkillUseCount(spreadId), 1);
	assert.equal(s.actor.getSkillTypeUseCount('spread'), 1);
	assert.equal(s.actor.findSkill(spreadId), undefined);
});

// 溅射过滤死亡和禁疗队友，不让它们占用两个名额；可治疗施法者，但始终排除主目标。
test('heal modes: splash healing excludes dead and forbidden units and may include the caster', () => {
	const s = setup();
	s.allies[1].attr.point.hp = 0;
	s.allies[1].die();
	s.allies[2].inStatus = (status) => status === '禁疗';
	const ctx = s.fight.processUnit(s.actor, {
		cmd: FightCmdEnum.skill,
		skill: primaryId,
		target: s.allies[0].uid,
	});
	assert.deepEqual(
		ctx.msgs.find((msg) => msg[0] === 'spread'),
		['spread', [s.allies[3].uid, s.actor.uid]],
	);
	assert.deepEqual(
		[s.actor.getHp(), ...s.allies.map((unit) => unit.getHp())],
		[620, 330, 0, 300, 520],
	);
});

// 副目标不足两个时只治疗实际可用队友，不重复填充，也不能再次治疗主目标。
test('heal modes: splash healing accepts fewer than two eligible secondary targets', () => {
	const s = setup([200]);
	const ctx = s.fight.processUnit(s.actor, {
		cmd: FightCmdEnum.skill,
		skill: primaryId,
		target: s.allies[0].uid,
	});
	assert.deepEqual(
		ctx.msgs.find((msg) => msg[0] === 'spread'),
		['spread', [s.actor.uid]],
	);
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'heal').length, 2);
	assert.deepEqual([s.actor.getHp(), s.allies[0].getHp()], [620, 330]);
});

// 每个治疗事件的ctx.defend应是实际受疗者，溅射完成后恢复主目标，避免Buff读取错误目标。
test('heal modes: secondary healing events use their own target context and restore the main target', () => {
	const s = setup();
	const observed: number[][] = [];
	for (const unit of s.allies)
		unit.onContex('beforeHeal', (target, ctx) => observed.push([target.uid, ctx.defend.uid]));
	const ctx = s.fight.processUnit(s.actor, {
		cmd: FightCmdEnum.skill,
		skill: primaryId,
		target: s.allies[0].uid,
	});
	assert.deepEqual(
		observed,
		[s.allies[0], s.allies[1], s.allies[2]].map((unit) => [unit.uid, unit.uid]),
	);
	assert.equal(ctx.defend, s.allies[0]);
});

// 表格中的两种治疗可直接经通用入口施放，医者已学习群疗与主治疗，子技能无需单独学习。
test('heal modes: exported skills and healer loadout execute both configured healing patterns', () => {
	const tables = initAllDatas(path.resolve(__dirname, '../../../../resource/assets/json'));
	assert.equal(tables.skill[162].spread, 163);
	assert.equal(tables.skill[163].func, 'heal');
	assert.equal(tables.skill[163].sel.num, 2);
	for (const id of [114, 162])
		assert.ok(tables.user[313].skills.some(([learned]) => learned === id));
	assert.ok(!tables.user[313].skills.some(([learned]) => learned === 163));
	for (const id of [114, 162]) {
		const s = setup();
		s.actor.addSkill(id, 1);
		const ctx = s.fight.processUnit(s.actor, {
			cmd: FightCmdEnum.skill,
			skill: id,
			target: id === 114 ? undefined : s.allies[0].uid,
		});
		assert.deepEqual(
			[s.actor.getHp(), ...s.allies.map((unit) => unit.getHp())],
			id === 114 ? [615, 315, 215, 415, 515] : [500, 330, 210, 410, 400],
		);
		assert.equal(ctx.msgs.filter((msg) => msg[0] === 'heal').length, id === 114 ? 5 : 3);
		assert.equal(s.actor.attr.point.mp, id === 114 ? 80 : 88);
	}
});
