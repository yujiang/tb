import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BuffData, BuffPriorTypeEnum, checkBuffData, initBuffs, initFightContex, SexEnum } from '../../../src';
import { setupChain } from '../../fixtures/skill_chain';

const definition = (id: number, extra: Record<string, unknown> = {}): BuffData => ({
	id, name: '受伤阶段测试', status: [], tags: [], magic: false, attackType: 'base',
	attack: {}, final: {}, overlap: 1, lastTurn: 0, times: 0, event: undefined, ...extra,
});

for (const reversed of [false, true]) {
	for (const reflected of [false, true]) {
		// 故意把prior配置成相反顺序并反转添加顺序，仍应先反射、再减伤、分担，最后判断不屈。
		test(`beforeHurt phases: reversed=${reversed}, reflected=${reflected}`, () => {
			const s = setupChain({ targetHp: 60, rootSelfBuff: false, finalReactions: false });
			s.actor.attrOri.sex = SexEnum.Male;
			s.actor.calcAttr();
			initBuffs([
				definition(400, { class: 'reflect', prior: 1e6, reflectMagicOnly: true }),
				definition(401, { class: 'chuchukelian', prior: 1e5, times: 1 }),
				definition(402, { class: 'protect', prior: -1e6 }),
				definition(403, { class: 'buqu', prior: -2e6 }),
			]);
			const ctx = initFightContex(s.fight);
			const ids = reversed ? [403, 402, 401, 400] : [400, 401, 402, 403];
			for (const id of ids) s.target.addBuff(id === 402 ? s.other : s.target, 'test', id, 1, ctx);
			s.flush(ctx);
			ctx.msgs.length = 0;
			const damage = s.target.onHurt(s.actor, 'test', 100, ctx, { magic: reflected });
			s.flush(ctx);
			assert.equal(damage, reflected ? 0 : 25);
			assert.equal(s.target.getHp(), reflected ? 60 : 35);
			assert.equal(s.other.getHp(), reflected ? 1000 : 975);
			assert.equal(s.actor.getHp(), reflected ? 900 : 1000);
			assert.equal(s.target.getUsed('buqu'), 0);
			assert.ok(s.target.findBuff(403));
			assert.equal(Boolean(s.target.findBuff(401)), reflected);
		});
	}
}

// 阶段优先于任意大小的prior；同阶段仍按prior排序，同prior按注册顺序。
test('beforeHurt phases: phase precedes priority and preserves same-phase ordering', () => {
	const s = setupChain();
	const calls: string[] = [];
	const bind = (name: string, prior: number, priorType: number) => {
		Reflect.apply(s.target.onContex, s.target, ['beforeHurt', () => calls.push(name), prior, priorType]);
	};
	bind('survive', -Number.MAX_VALUE, 3);
	bind('share', -Number.MAX_VALUE, 2);
	bind('reduce-last', 10, 1);
	bind('transfer', Number.MAX_VALUE, 0);
	bind('reduce-first', -10, 1);
	bind('reduce-tie', -10, 1);
	s.target.emitContext('beforeHurt', initFightContex(s.fight), s.actor, { damage: 100 });
	assert.deepEqual(calls, ['transfer', 'reduce-first', 'reduce-tie', 'reduce-last', 'share', 'survive']);
});

for (const priorType of [-1, 4, 0.5, NaN, Infinity]) {
	// 非法阶段在注册配置时拒绝，不允许悄悄归入默认阶段。
	test(`beforeHurt phases: registration rejects invalid phase ${priorType}`, () => {
		assert.throws(() => checkBuffData(definition(404, { event: 'beforeHurt', priorType })), /priorType/);
	});
}

// 普通beforeHurt Buff必须声明阶段；内置特殊类可省略，但不能用表格把不屈改到转移阶段。
test('beforeHurt phases: explicit classification is required and built-in stages cannot be changed', () => {
	assert.throws(() => checkBuffData(definition(404, { event: 'beforeHurt' })), /priorType/);
	assert.throws(() => checkBuffData(definition(404, { class: 'buqu', priorType: 0 })), /priorType/);
	assert.doesNotThrow(() => checkBuffData(definition(404, { class: 'buqu' })));
	assert.doesNotThrow(() => checkBuffData(definition(404, { event: 'beforeHurt', priorType: 0 })));
});

for (const className of ['taunt', 'trap', 'damageByUse', 'relife']) {
	// 固定监听其他事件的特殊Buff仍忽略event配置，不能因无效的beforeHurt字段要求填写受伤阶段。
	test(`beforeHurt phases: ${className} keeps ignoring its configured event`, () => {
		assert.doesNotThrow(() => checkBuffData(definition(404, { class: className, event: 'beforeHurt' })));
	});
}

// 直接扩展监听也必须声明合法阶段，漏填即在绑定边界报错，不留下未分类监听。
test('beforeHurt phases: direct listeners require an explicit valid phase', () => {
	const s = setupChain();
	for (const priorType of [undefined, -1, 4, 0.5, NaN, Infinity]) {
		assert.throws(() => Reflect.apply(s.target.onContex, s.target, ['beforeHurt', () => {}, 0, priorType]), /priorType/);
	}
	assert.equal(s.target.contextEmitter.listenerCount('beforeHurt'), 0);
});

// 普通次数Buff共用阶段绑定，移除消息按阶段顺序发出，不受反向prior配置影响。
test('beforeHurt phases: ordinary counted buffs use configured phases and clean up', () => {
	const s = setupChain();
	initBuffs([0, 1, 2, 3].map((priorType) => definition(410 + priorType, {
		event: 'beforeHurt', times: 1, priorType, prior: -priorType * 1000,
	})));
	const ctx = initFightContex(s.fight);
	for (const id of [413, 412, 411, 410]) s.target.addBuff(s.target, 'test', id, 1, ctx);
	ctx.msgs.length = 0;
	s.target.emitContext('beforeHurt', ctx, s.actor, { damage: 1 });
	assert.deepEqual(ctx.msgs.filter((msg) => msg[0] === 'removeBuff').map((msg) => msg[4]), [410, 411, 412, 413]);
	assert.equal(s.target.contextEmitter.listenerCount('beforeHurt'), 0);
});

for (const [className, priorType] of [
	['reflect', BuffPriorTypeEnum.Transfer], ['chuchukelian', BuffPriorTypeEnum.Reduce],
	['protect', BuffPriorTypeEnum.Share], ['buqu', BuffPriorTypeEnum.Survive],
] as const) {
	// 内置四类允许填写其固定阶段，并在注册阶段拒绝任何跨阶段覆盖。
	test(`beforeHurt phases: ${className} only accepts its fixed phase`, () => {
		assert.doesNotThrow(() => checkBuffData(definition(404, { class: className, priorType })));
		assert.throws(() => checkBuffData(definition(404, { class: className, priorType: (priorType + 1) % 4 })), /priorType/);
	});
}
