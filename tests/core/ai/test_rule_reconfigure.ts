import { hpBuff } from '../../fixtures/hp_buff';
import { EmptyAI } from '../../fixtures/empty_ai';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
	FightRule,
	FightUnit,
	FightAITarget,
	FightRuleHp,
	FightRuleHurt,
	FightRuleTurn,
	FightCmdEnum,
	InsertActionPos,
	RuleData,
	initFightContex,
	initSkills,
	fightMsg,
} from '../../../src';
import { setupChain, chainIds } from '../../fixtures/skill_chain';

function setup() {
	const s = setupChain({
		rootSelfBuff: false,
		finalReactions: false,
		change: (data) => {
			data[0].combo = undefined;
			data[0].attack = { ...data[0].attack, hurtP: 0 };
		},
	});
	s.target.addSkill(chainIds.first, 1);
	const hurt = (amount: number) => {
		const ctx = initFightContex(s.fight);
		s.fight.resolveAction(() =>
			s.target.onHurt(s.actor, 'test', amount, ctx, { source: 'skill' }),
		);
		s.flush(ctx);
		return ctx;
	};
	const setRules = (values: Parameters<typeof s.target.setRules>[0]) => {
		const ctx = initFightContex(s.fight);
		s.target.setRules(values, ctx);
		s.flush(ctx);
	};
	const clearRules = () => setRules([]);
	return { ...s, hurt, setRules, clearRules };
}

// 测试：同一组XLS平铺字段可配置三种规则，各类型只读取适用字段，装配不修改原表行。
test('rule data: a single flat row schema configures all rule types', () => {
	const s = setup();
	const rows: RuleData[] = ['hp', 'turn', 'hurt'].map((type) => ({
		id: 0,
		name: `${type}测试规则`,
		type,
		prior: 1,
		lines: [{ hp: 0.5, buff: hpBuff(0.2) }],
		everyTurn: 2,
		everyHurt: 2,
		skill: chainIds.first,
		pos: InsertActionPos.last,
	}));
	const data: RuleData[] = JSON.parse(JSON.stringify(rows));
	s.setRules(data);
	const [hp, turn, hurt] = s.target.rules;
	assert.ok(hp instanceof FightRuleHp);
	assert.ok(turn instanceof FightRuleTurn);
	assert.ok(hurt instanceof FightRuleHurt);
	assert.equal(turn.everyTurn, 2);
	assert.equal(turn.skill, chainIds.first);
	assert.equal(turn.pos, InsertActionPos.last);
	assert.equal(hurt.everyHurt, 2);
	assert.equal(hurt.skill, chainIds.first);
	assert.deepEqual(data, rows);
});

// 规则初始化抛错时必须解绑刚注册的监听，不能留下没有加入列表却仍生效的旧行为。
test('rule replacement: a failed bind cleans up its partial listeners', () => {
	const s = setupChain();
	class BrokenRule extends FightRule {
		protected override onAdded(unit: FightUnit) {
			this.listen(unit, 'hp', () => {});
			throw new Error('broken rule setup');
		}
	}
	const before = s.target.contextEmitter.listenerCount('hp');
	const rule = new BrokenRule();
	assert.throws(() => s.target.addRule(rule), /broken rule setup/);
	assert.equal(s.target.rules.length, 0);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), before);
});

// 狂暴时从数据整体切换规则，旧规则的Buff保留，新规则Buff按普通规则叠加，旧监听不再残留且 AI 不变。
test('rule replacement: a new phase replaces all rules and recalculates attributes', () => {
	const s = setup(),
		ai = new EmptyAI();
	s.target.setAI(ai);
	s.setRules([
		{ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 0.7, buff: hpBuff(0.2) }] },
		{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 5 },
	]);
	const old = s.target.rules;
	s.hurt(400);
	assert.equal(s.target.attr.magic.base.attack, 120);
	const phase: RuleData[] = [
		{ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 0.8, buff: hpBuff(0.5) }], prior: 10 },
		{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 3, prior: -1 },
	];
	const original = structuredClone(phase);
	s.setRules(phase);
	assert.ok(s.target.rules[0] instanceof FightRuleHurt);
	assert.ok(s.target.rules[1] instanceof FightRuleHp);
	assert.ok(s.target.rules.every((rule) => !old.includes(rule)));
	assert.equal(s.target.attr.magic.base.attack, 170);
	assert.equal(s.target.attrOri.magic.base.attack, 100);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), 1);
	assert.equal(s.target.contextEmitter.listenerCount('hurt'), 1);
	assert.equal(s.target.ai, ai);
	assert.deepEqual(phase, original);
	s.clearRules();
	assert.equal(s.target.rules.length, 0);
	assert.equal(s.target.attr.magic.base.attack, 170);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), 0);
	assert.equal(s.target.contextEmitter.listenerCount('hurt'), 0);
	assert.equal(s.target.ai, ai);
});

// 重用规则实例时保留计数与血线阶段，不因整组设置而重复绑定或重置。
test('rule replacement: retained instances preserve phase and listeners', () => {
	const s = setup(),
		hp = new FightRuleHp({ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 0.7, buff: hpBuff(0.3) }] });
	s.setRules([hp]);
	s.hurt(400);
	const healed = initFightContex(s.fight);
	s.target.onHeal(s.actor, 'test', 400, healed);
	s.flush(healed);
	assert.equal(s.target.getHp(), 1000);
	s.setRules([hp]);
	assert.equal(s.target.attr.magic.base.attack, 130);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), 1);
	assert.deepEqual(s.target.rules, [hp]);
});

// 新配置非法或包含重复实例时不拆掉旧规则，也不泄漏新监听。
test('rule replacement: invalid definitions leave the original rules intact', () => {
	const s = setup(),
		hp = new FightRuleHp({ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 0.8, buff: hpBuff(0.2) }] });
	s.setRules([hp]);
	assert.throws(() => s.setRules([{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 0 }]), /positive/);
	assert.throws(() => s.setRules([{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 2, prior: NaN }]), /finite/);
	assert.throws(() => s.setRules([{ id: 0, name: 'hp测试配置', type: 'hp' }]), /lines.*array/);
	assert.throws(() => s.setRules([{ id: 0, name: 'turn测试配置', type: 'turn', skill: chainIds.first }]), /positive/);
	assert.throws(() => s.setRules([{ id: 0, name: 'turn测试配置', type: 'turn', everyTurn: 1 }]), /positive/);
	assert.throws(() => s.setRules([{ id: 0, name: 'hurt测试配置', type: 'hurt' }]), /positive/);
	assert.throws(() => s.setRules([{ id: 0, name: 'unregistered测试配置', type: 'unregistered' }]), /Unknown rule type/);
	assert.throws(() => s.setRules([hp, hp]), /duplicate/);
	assert.throws(() => s.setRules([new EmptyAI() as never]), /AI/);
	assert.deepEqual(s.target.rules, [hp]);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), 1);
	assert.equal(s.target.contextEmitter.listenerCount('hurt'), 0);
});

// 新列表中后面的实例属于别的单位时，回滚前面已绑定的新规则，旧规则继续生效。
test('rule replacement: a foreign instance rolls back newly bound rules', () => {
	const s = setup(),
		old = new FightRuleHp({ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 0.8, buff: hpBuff(0.2) }] });
	s.setRules([old]);
	const foreign = new FightRuleHurt({ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 2 });
	s.other.addRule(foreign);
	const next = new FightRuleHurt({ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 3 });
	assert.throws(() => s.setRules([next, foreign]), /cannot be shared/);
	assert.deepEqual(s.target.rules, [old]);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), 1);
	assert.equal(s.target.contextEmitter.listenerCount('hurt'), 0);
	assert.equal(s.other.contextEmitter.listenerCount('hurt'), 1);
	assert.equal(next.bind(s.actor), true);
	next.unbind(s.actor);
});

// 新规则初始化中抛错时整组替换失败，清理本次新监听并保持原列表。
test('rule replacement: initialization failures roll back the entire new set', () => {
	const s = setup(),
		old = new FightRuleHp({ id: 0, name: 'hp测试配置', type: 'hp', lines: [{ hp: 0.7, buff: hpBuff(0.2) }] });
	s.setRules([old]);
	class Broken extends FightRule {
		protected override onAdded(unit: FightUnit) {
			this.listen(unit, 'die', () => {});
			throw new Error('phase setup failed');
		}
	}
	assert.throws(
		() => s.setRules([new FightRuleHurt({ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 2 }), new Broken()]),
		/phase setup failed/,
	);
	assert.deepEqual(s.target.rules, [old]);
	assert.equal(s.target.contextEmitter.listenerCount('hurt'), 0);
	assert.equal(s.target.contextEmitter.listenerCount('die'), 0);
	s.hurt(400);
	assert.equal(s.target.attr.magic.base.attack, 120);
});

// AI 支持实例、数据和清空，替换失败时旧 AI 与独立规则均保留。
test('AI replacement: configure replace and clear without changing rules', () => {
	const s = setup();
	s.setRules([{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 2 }]);
	s.target.setAI({ name: 'target测试配置', id: 1, type: 'target', career: '医生', pos: 'back' });
	assert.ok(s.target.ai instanceof FightAITarget);
	class DefendAI extends EmptyAI {
		override waitInput() {
			return { cmd: FightCmdEnum.defend };
		}
	}
	const ai = new DefendAI();
	s.target.setAI(ai);
	s.target.inputStart(1, initFightContex(s.fight));
	assert.equal(s.target.input.cmd, FightCmdEnum.defend);
	class BrokenAI extends EmptyAI {
		protected override onAdded(unit: FightUnit) {
			this.listen(unit, 'hp', () => {});
			throw new Error('AI setup failed');
		}
	}
	assert.throws(() => s.target.setAI(new BrokenAI()), /AI setup failed/);
	assert.equal(s.target.ai, ai);
	assert.equal(s.target.contextEmitter.listenerCount('hp'), 0);
	s.target.setAI();
	assert.equal(s.target.ai, undefined);
	assert.equal(s.target.rules.length, 1);
	assert.equal(s.target.contextEmitter.listenerCount('hurt'), 1);
});

// 切换规则仍保留已插入的旧行动，旧行动照常执行；下一回合由新规则安排新技能。
test('rule replacement: already inserted actions survive a phase switch', async () => {
	const s = setup(),
		rage = 401;
	initSkills([{ ...s.skills[0], id: rage, name: '狂暴攻击', attack: { attack: 50 } }]);
	s.target.addSkill(rage, 1);
	s.setRules([
		new FightRuleTurn({
			id: 0, name: 'turn测试配置',
			type: 'turn',
			everyTurn: 1,
			skill: chainIds.first,
			pos: InsertActionPos.first,
		}),
	]);
	const before = initFightContex(s.fight);
	s.loop.processBeforeTurn(1, before);
	s.flush(before);
	const old = s.loop.actions.find((action) => action.inserted);
	const bar = structuredClone(s.client.actions);
	s.setRules([{ id: 0, name: 'turn测试配置', type: 'turn', everyTurn: 1, skill: rage }]);
	assert.ok(s.loop.actions.includes(old));
	assert.deepEqual(s.client.actions, bar);
	const messages: fightMsg[] = [];
	s.loop.onMsg((msgs) =>
		messages.push(...(typeof msgs[0] === 'string' ? [msgs as fightMsg] : (msgs as fightMsg[]))),
	);
	for (const unit of s.fight.getAllUnits()) unit.input = { cmd: FightCmdEnum.defend };
	await s.loop.processOneTurn(1);
	assert.equal(
		messages.filter((msg) => msg[0] === 'skill' && msg[1] === chainIds.first).length,
		1,
	);
	assert.ok(!messages.some((msg) => msg[0] === 'skill' && msg[1] === rage));
	s.loop.nextTurn();
	const next = initFightContex(s.fight);
	s.loop.processBeforeTurn(2, next);
	s.flush(next);
	assert.equal(s.loop.actions.filter((action) => action.inserted).length, 1);
	assert.equal(s.loop.actions.find((action) => action.inserted).input.skill, rage);
	await s.loop.processOneTurn(2);
	assert.equal(messages.filter((msg) => msg[0] === 'skill' && msg[1] === rage).length, 1);
	assert.ok(s.client.checkSame(s.fight));
});

// 清空规则会终止旧受伤规则尚未执行的即时回调，不影响已经独立进入行动条的行动。
test('rule replacement: clearing rules cancels their deferred event callbacks', () => {
	const s = setup();
	s.setRules([{ id: 0, name: 'hurt测试配置', type: 'hurt', everyHurt: 1, skill: chainIds.first }]);
	s.target.onContex('hurt', (_unit, ctx) => s.target.clearRules(ctx), 1);
	const ctx = s.hurt(100);
	assert.ok(!ctx.msgs.some((msg) => msg[0] === 'aiAttack'));
	assert.equal(s.actor.getHp(), 1000);
	assert.deepEqual(s.target.rules, []);
});
