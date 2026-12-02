import { hpBuff } from '../../fixtures/hp_buff';
import { setFightGlobalData } from '../../../src/fight/Datas/FightGlobalData';
import { strict as assert } from 'node:assert';
import {
	BaseAttack,
	Fight,
	FightAttr,
	FightClient,
	FightLoopPC,
	FightReport,
	CreateMonsterSide,
	TargetSelectEnum,
	initMonsters,
	initZhens,
	initSkills,
	fightMsg,
} from '../../../src';

const heroSkill = 800,
	bossAttack = 801,
	bossSkill = 802,
	heroId = 803,
	bossId = 804,
	heroZhen = 805,
	bossZhen = 806;

function attributes(hp: number, attack: number, speed: number): FightAttr {
	const base = (value: number, rand = 0): BaseAttack => ({
		attack: value,
		rand,
		hitP: 0, dodgeP: 0, parryAnit: 0, attackP: 0, defendP: 0,

		hit: 100,
		dodge: 0,
		parry: 0,
		defend: 0,
		hurt: 0,
		hurtP: 0,		critP: 0,
		critPAnit: 0,
		critDeep: 0,
		critDeepAnit: 0,
	});
	const attr = new FightAttr();
	attr.point = { hp, hpMax: hp, mp: 0, mpMax: 0 };
	attr.speed = speed;
	const group = () => ({
		base: base(attack, 1),
		next: base(0),
		kill: base(0),
		spread: base(0),
		fback: base(0),
		final: { bloodPAnit: 0, bloodP: 0, dbackP: 0, immunity: 0, immunityP: 0 },
	});
	attr.physic = group();
	attr.magic = group();
	attr.heal = base(0);
	attr.poison = base(0);
	return attr;
}

export async function runAIReport(
	output: (line: string) => void = (line) => console.log(line),
	color = true,
) {
	const common = {
		magic: true,
		rand: 1,
		final: {},
		nofback: true,
		nodback: true,
		nosupport: true,
		sel: { target: TargetSelectEnum.enemy },
	};
	initSkills([
		{ ...common, id: heroSkill, name: '断岳刀', attack: {} },
		{ ...common, id: bossAttack, name: '猛虎拳', attack: {} },
		{ ...common, id: bossSkill, name: '裂地斩', attack: { attack: 80 } },
	]);
	initMonsters([
		{
			id: heroId,
			dieStay: true,
			name: '刀客',
			attr: attributes(1200, 200, 100),
			skills: [[heroSkill, 1]],
			attackSkill: heroSkill,
		},
		{
			id: bossId,
			dieStay: true,
			name: '山贼首领',
			attr: attributes(600, 80, 200),
			skills: [
				[bossAttack, 1],
				[bossSkill, 1],
			],
			attackSkill: bossAttack,
			rules: [
				{
						id: 0,
						name: 'hp测试配置',
					type: 'hp',
					lines: [
						{ hp: 0.7, buff: hpBuff(0.16) },
						{ hp: 0.4, buff: hpBuff(0.4) },
					],
				},
				{ id: 0, name: 'turn测试配置', type: 'turn', everyTurn: 3, skill: bossSkill },
				{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 2 },
			],
		},
	]);
	initZhens([
		{ name: '测试配置', id: heroZhen, pos: [0] },
		{ name: '测试配置', id: bossZhen, pos: [4] },
	]);
	const left = CreateMonsterSide([heroId], heroZhen);
	const right = CreateMonsterSide([bossId], bossZhen);
	setFightGlobalData({
		protectBuff: undefined,
		allShieldBreak: false,
		maxTurn: 5,
		waitInputSec: 1,
		duiwei: false,
	});
	const fight = new Fight(
		807,
		{ name: '测试战斗', id: 1, runaway: false, runawayGrade: 0, deathPenalty: 0, winRecover: 0, winReward: 0 },
		0,
	);
	fight.createSide(left, right);
	const loop = new FightLoopPC(fight),
		client = new FightClient(),
		report = new FightReport(output, color);
	const messages: fightMsg[] = [];
	let checked = 0;
	const extraAttackBars: number[][] = [];
	loop.onMsg((msgs) => {
		const wire = JSON.parse(JSON.stringify(msgs));
		const batch: fightMsg[] = typeof wire[0] === 'string' ? [wire] : wire;
		messages.push(...batch);
		client.onMsg(wire);
		report.onMsg(wire);
		if (batch.some((msg) => msg[0] === 'aiAttack')) {
			assert.ok(!batch.some((msg) => msg[0] === 'actor' || msg[0] === 'sort'));
			extraAttackBars.push([...client.sort]);
		}
		if (client.sides[0].length && client.sides[1].length) {
			assert.ok(client.checkSame(fight));
			checked++;
		}
	});
	const result = await loop.run();
	return {
		fight,
		client,
		report,
		messages,
		checked,
		extraAttackBars,
		result,
		hero: left.units[0],
		boss: right.units[0],
	};
}
