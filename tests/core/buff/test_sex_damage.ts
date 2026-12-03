import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BuffData, FightCmdEnum, getBuffData, initBuffs, initFightContex, OverlapEnum, SexEnum } from '../../../src';
import { setupChain, chainIds } from '../../fixtures/skill_chain';

function setup(magic = false, times = 0, extra: Record<string, unknown> = {}) {
	const s = setupChain({
		rootSelfBuff: false, finalReactions: false,
		change: (skills) => Object.assign(skills[0], {
			magic, combo: undefined, nosupport: true, attack: {},
		}),
	});
	const buffs = ['lianxiangxiyu', 'chuchukelian'].map((name, i): BuffData => ({
		id: 400 + i, name, class: name, magic: false, attackType: 'base',
		attack: {}, final: {}, status: [], tags: [], overlap: OverlapEnum.REPLACE,
		lastTurn: 0, times, event: undefined, ...extra,
	}));
	initBuffs(buffs);
	const add = (outgoing: boolean) => {
		const holder = outgoing ? s.actor : s.target;
		const ctx = initFightContex(s.fight);
		holder.addBuff(holder, 'test', outgoing ? 400 : 401, 1, ctx);
		s.flush(ctx);
	};
	const hit = () => {
		const before = s.target.getHp();
		const ctx = s.fight.processUnit(s.actor, {
			cmd: FightCmdEnum.skill, skill: chainIds.first, target: s.target.uid,
		});
		assert.ok(ctx);
		s.flush(ctx);
		return { damage: before - s.target.getHp(), ctx };
	};
	return { ...s, add, hit };
}

for (const outgoing of [true, false]) {
	for (const sexDamageRate of [0, 0.3, 1]) {
		// 两种性别Buff都读取配置的剩余伤害倍率，0完全抵消、0.3保留30%、1保持原伤害。
		test(`sex damage: configured rate=${sexDamageRate}, outgoing=${outgoing}`, () => {
			const s = setup(false, 0, { sexDamageRate });
			const other = outgoing ? s.target : s.actor;
			other.attrOri.sex = outgoing ? SexEnum.Famale : SexEnum.Male;
			other.calcAttr();
			s.add(outgoing);
			assert.equal(s.hit().damage, 100 * sexDamageRate);
		});
	}
}

for (const className of ['lianxiangxiyu', 'chuchukelian']) {
	for (const sexDamageRate of [-0.1, 1.1, NaN, Infinity, -Infinity]) {
		// 剩余伤害倍率仅允许有限的0～1，两个特殊Buff在注册阶段分别拒绝非法配置。
		test(`sex damage: ${className} registration rejects rate=${sexDamageRate}`, () => {
			assert.throws(() => setup(false, 0, { class: className, sexDamageRate }), /sexDamageRate/);
		});
	}
}

// 双方分别配置0.3和0.4时按各自倍率相乘，100点伤害最终扣12点，不与增伤倍率相加。
test('sex damage: different configured rates multiply independently', () => {
	const s = setup(false, 0, { sexDamageRate: 0.3 });
	initBuffs([{ ...getBuffData(401), sexDamageRate: 0.4 }]);
	s.actor.attrOri.sex = SexEnum.Male;
	s.target.attrOri.sex = SexEnum.Famale;
	s.actor.calcAttr();
	s.target.calcAttr();
	s.add(true);
	s.add(false);
	assert.equal(s.hit().damage, 12);
});

for (const magic of [false, true]) {
	for (const outgoing of [true, false]) {
		for (const sex of [SexEnum.Male, SexEnum.Famale, SexEnum.Monster, undefined]) {
			// 两种Buff分别检查对方性别，物理和魔法均减半；不匹配或未配置性别保持原伤害。
			test(`sex damage: magic=${magic}, outgoing=${outgoing}, sex=${sex}`, () => {
				const s = setup(magic);
				const other = outgoing ? s.target : s.actor;
				Object.assign(other.attrOri, { sex });
				other.calcAttr();
				s.add(outgoing);
				assert.equal(s.hit().damage, sex === (outgoing ? SexEnum.Famale : SexEnum.Male) ? 50 : 100);
			});
		}
	}
}

// 男性攻击女性且双方分别持有对应Buff时独立相乘，100点伤害最终扣25点。
test('sex damage: both buffs multiply to one quarter', () => {
	const s = setup();
	s.actor.attrOri.sex = SexEnum.Male;
	s.target.attrOri.sex = SexEnum.Famale;
	s.actor.calcAttr();
	s.target.calcAttr();
	s.add(true);
	s.add(false);
	assert.equal(s.hit().damage, 25);
});

// 普攻复用技能与受伤管线，已装配普攻同样对女性减半并同步客户端。
test('sex damage: equipped normal attack uses the same reduction', () => {
	const s = setup();
	s.target.attrOri.sex = SexEnum.Famale;
	s.target.calcAttr();
	s.actor.setAttackSkill(chainIds.first);
	s.add(true);
	const ctx = s.fight.processUnit(s.actor, { cmd: FightCmdEnum.attack, target: s.target.uid });
	assert.ok(ctx);
	s.flush(ctx);
	assert.equal(s.target.getHp(), 950);
});

// 限伤后再乘减伤，75点上限减半向下取整为37；保护分担不再次触发来源减伤。
test('sex damage: reduction follows damage limit and does not repeat on shared hurt', () => {
	const s = setup();
	s.target.attrOri.sex = SexEnum.Famale;
	s.target.calcAttr();
	s.actor.attrOri.damageLimit = 75;
	s.actor.calcAttr();
	s.add(true);
	assert.equal(s.hit().damage, 37);
	const ctx = initFightContex(s.fight);
	assert.equal(s.target.onHurt(s.actor, 'share', 50, ctx, { source: 'share' }), 50);
	s.flush(ctx);
});

for (const outgoing of [true, false]) {
	// 不匹配不耗次数；替换不重复绑定，最后一次仍减伤，移除后下一次恢复原伤害。
	test(`sex damage: replacement and last use outgoing=${outgoing}`, () => {
		const s = setup(false, 1);
		const other = outgoing ? s.target : s.actor;
		const holder = outgoing ? s.actor : s.target;
		const id = outgoing ? 400 : 401;
		s.add(outgoing);
		s.add(outgoing);
		assert.equal(s.hit().damage, 100);
		assert.equal(holder.findBuff(id).times, 1);
		other.attrOri.sex = outgoing ? SexEnum.Famale : SexEnum.Male;
		other.calcAttr();
		assert.equal(s.hit().damage, 50);
		assert.equal(holder.findBuff(id), undefined);
		assert.equal(holder.contextEmitter.listenerCount(outgoing ? 'beforeDamage' : 'beforeHurt'), 0);
		assert.equal(s.hit().damage, 100);
	});
}
