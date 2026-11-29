import { FightAI } from './FightAI';
import type { FightUnit } from '../Unit/FightUnit';
import type { FightUnitSummon } from '../Unit/FightUnitSummon';
import type { FightSkill } from '../Skills/FightSkill';

// 跟随主人的本轮攻击输入，其次跟随跨回合保留的上次攻击；无目标时交回普通战斗流程。
export class FightAIOwnerAttack extends FightAI {
	override findTarget(unit: FightUnit, turn: number, skill: FightSkill) {
		const owner = (unit as FightUnitSummon).findUser?.();
		const t1 = owner?.getCurrentInputNormalTarget(turn)
		for (const id of [t1, owner?.lastAttackTarget]) {
			const target = id !== undefined ? unit.fight.getUnitById(id) : undefined;
			if (unit.fight.isLegalTargetNormal(unit, target, skill)) {
				return target;
			}
		}
	}
}
