import { BuffPriorTypeEnum } from '../../../src';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { initSkills, getSkillData, TargetSelectEnum } from '../../../src';
import { setupChain } from '../../fixtures/skill_chain';

const counterId = 400;

function setup(rand: number, blocked: boolean, combo = false) {
	const s = setupChain({
		rootSelfBuff: false,
		finalReactions: true,
		change: (skills) => {
			for (const skill of skills) {
				skill.magic = false;
				skill.nodback = true;
				skill.nofback = false;
			}
			if (!combo) skills[0].combo = undefined;
		},
	});
	initSkills([
		{
			id: counterId,
			name: '概率反击',
			magic: false,
			nomove: 1,
			rand,
			attack: { attack: 35 },
			final: {},
			sel: { target: TargetSelectEnum.enemy },
			nofback: true,
			nosupport: true,
			nodback: true,
		},
	]);
	s.target.addSkill(counterId, 1);
	s.target.setFBackSkill(counterId);
	s.target.attr.physic.base.parry = blocked ? 1 : 0;
	return s;
}

for (const blocked of [false, true]) {
	for (const [rand, sample, expected] of [
		[0, 0, 0],
		[0.1, 0.05, 1],
		[0.1, 0.5, 0],
		[1, 0.5, 1],
	]) {
		// 招架是否发生不改变反击概率，零概率不反击，10%按同一随机阈值判定。
		test('counter chance: block=' + blocked + ', rand=' + rand + ', sample=' + sample, () => {
			const s = setup(rand, blocked);
			s.fight.random = () => sample;
			const ctx = s.cast();
			assert.equal(
				ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').length,
				expected,
			);
			assert.equal(s.actor.getHp(), expected ? 955 : 1000);
			assert.equal(s.target.getHp(), blocked ? 980 : 960);
			assert.equal(getSkillData(counterId).rand, rand);
			assert.equal(s.target.getSkillTypeUseCount('fback'), expected);
		});
	}
}

// 当前招架结果仍提供给受伤监听与表现读取，但不再参与反击发动条件。
test('block context: damage listeners still observe the current parry result', () => {
	const s = setup(0, true);
	const observed: boolean[] = [];
	s.target.onContex('beforeHurt', (_unit, ctx) => observed.push(ctx.blocked), 0, BuffPriorTypeEnum.Reduce);
	s.cast();
	assert.deepEqual(observed, [true]);
});

for (const pattern of [
	[true, true, true],
	[true, true, false],
	[false, false, true],
	[false, false, false],
]) {
	for (const rand of [0, 1]) {
		// 连招依然只在末段尝试一次反击，末段和前两段是否格挡都不覆盖反击技能概率。
		test('combo counter: block pattern ' + pattern.join('/') + ', rand=' + rand, () => {
			const s = setup(rand, pattern[0], true);
			let stage = 0;
			s.target.onContex('hurt', () => {
				stage++;
				s.target.attr.physic.base.parry = pattern[stage] ? 1 : 0;
			});
			const ctx = s.cast();
			const backs = ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback');
			assert.equal(stage, 3);
			assert.equal(backs.length, rand);
			if (backs.length) {
				assert.equal(
					ctx.msgs
						.slice(0, ctx.msgs.indexOf(backs[0]))
						.filter((msg) => msg[0] === 'hurt' && msg[2] === s.target.uid).length,
					3,
				);
			}
		});
	}
}

// 来袭技能nofback仍禁止反击，格挡与反击技能100%概率均不能绕过禁止字段。
test('counter chance: incoming nofback is respected after a block', () => {
	const s = setup(1, true);
	s.skills[0].nofback = true;
	assert.equal(s.cast().msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').length, 0);
});

// 双方都格挡并装配100%反击时，反击配置nofback=true仍防止互相递归。
test('counter chance: both sides blocking cannot create recursive counters', () => {
	const s = setup(1, true);
	s.actor.addSkill(counterId, 1);
	s.actor.setFBackSkill(counterId);
	s.actor.attr.physic.base.parry = 1;
	const ctx = s.cast();
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'block').length, 2);
	assert.equal(ctx.msgs.filter((msg) => msg[0] === 'skill' && msg[4] === 'fback').length, 1);
});
