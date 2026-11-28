// 嘲讽：把buff挂在被嘲讽者身上，施加者是被强制选择的目标。
// 当施展一个对象是敌方的技能（非群攻）时，自动把主目标变为嘲讽者。

import { FightBuff } from '../FightBuff';
import type { FightUnit, UnitContextEventFunc, UnitEventArgs } from '../../Unit/FightUnit';

export class BuffTaunt extends FightBuff {
	override func: UnitContextEventFunc<'taunt'>;
	override onAdded(unit: FightUnit) {
		if (this.times <= 0) return;

		this.func = this.onEvent.bind(this);
		unit.onContex('taunt', this.func, this.xls.prior ?? 0);
	}

	override onRemoved(unit: FightUnit) {
		if (this.func) unit.offContex('taunt', this.func);
		this.func = null;
	}

	override onEvent(...[unit, ctx, selected]: UnitEventArgs<'taunt'>) {
		if (selected === this) super.onEvent(unit, ctx);
	}

	override getTauntTarget(): FightUnit {
		return this.attacker;
	}
}
