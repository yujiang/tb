import { FightBuff } from '../FightBuff';
import { SexEnum } from '../../FightAttr';
import type { FightUnit, UnitContextEventFunc, UnitEventArgs } from '../../Unit/FightUnit';

// 两种Buff监听方向不同，减伤、计次与解绑流程一致。
abstract class BuffSexDamage extends FightBuff {
	protected abstract readonly damageEvent: 'beforeDamage' | 'beforeHurt';
	protected abstract readonly otherSex: SexEnum.Male | SexEnum.Famale;
	override func: UnitContextEventFunc<'beforeHurt'>;

	override onAdded(unit: FightUnit) {
		this.func = this.onEvent.bind(this);
		this.bindContextEvent(unit, this.damageEvent, this.func);
	}

	override onRemoved(unit: FightUnit) {
		if (this.func) unit.offContex(this.damageEvent, this.func);
		this.func = null;
	}

	override onEvent(...[unit, ctx, other, pending]: UnitEventArgs<'beforeHurt'>) {
		if (
			this.isHpPendingInvalid(unit, pending) ||
			pending.damage <= 0 ||
			other.attr.sex !== this.otherSex
		) {
			return;
		}

		pending.damage *= this.xls.sexDamageRate ?? 0.5;
		this.consumeTimes(unit, ctx);
	}
}

/** 怜香惜玉：攻击者持有，对女性造成的伤害乘配置倍率，默认减半。 */
export class BuffLianxiangxiyu extends BuffSexDamage {
	protected readonly damageEvent = 'beforeDamage';
	protected readonly otherSex = SexEnum.Famale;
}

/** 楚楚可怜：受击者持有，受到男性造成的伤害乘配置倍率，默认减半。 */
export class BuffChuchukelian extends BuffSexDamage {
	protected readonly damageEvent = 'beforeHurt';
	protected readonly otherSex = SexEnum.Male;
}
