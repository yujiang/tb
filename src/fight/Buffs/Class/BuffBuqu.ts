// 不屈：如果要死亡，hp=>1
// 不屈固定在保命阶段执行，prior仅控制保命阶段内的先后。

import { FightBuff } from '../FightBuff';
import type { FightUnit, UnitContextEventFunc, UnitEventArgs } from '../../Unit/FightUnit';

export class BuffBuqu extends FightBuff {
	override func: UnitContextEventFunc<'beforeHurt'>;

	override onAdded(unit: FightUnit) {
		this.times = 1;
		this.func = this.onEvent.bind(this);
		this.bindContextEvent(unit, 'beforeHurt', this.func, 1000);
	}

	override onRemoved(unit: FightUnit) {
		if (this.func) {
			unit.offContex('beforeHurt', this.func);
			this.func = null;
		}
	}

	override onEvent(...[unit, ctx, attacker, pending]: UnitEventArgs<'beforeHurt'>) {
		if (pending.cancelled) return;

		if (unit.getUsed("buqu") > 0) {
			this.times = 0;
			unit.expireBuff(this, 'used', ctx);
			return;
		}

		// 已有锁血不会死亡，也不消耗不屈。小数伤害按最终向下取整的结果判断。
		if (unit.minHp > 0 || unit.getHp() <= 0 || Math.floor(pending.damage) < unit.getHp()) {
			return;
		}

		// 这里保证一场战斗只触发一次
		unit.addUsed("buqu");
		pending.damage = Math.max(0, unit.getHp() - 1);
		ctx.msgs.push(['buffTrigger', unit.uid, this.getId(), 'buqu']);
		this.consumeTimes(unit, ctx);
	}
}
