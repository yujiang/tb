import type { DeepReadonly } from '../../public/DeepReadonly';
// 盾轴，每次破盾下一次盾的层数增加

import { FightRule } from './FightRule';
import type { RuleData } from '../Datas/RuleDatas';
import type { FightUnit } from '../Unit/FightUnit';

export class FightRuleShieldAdd extends FightRule {
	private times = 0;

	constructor(xls: DeepReadonly<RuleData>) {
		super(xls);
	}

	protected override onAdded(unit: FightUnit) {
		this.listen(unit, 'break', (owner) => {
			this.times++;
			owner.setShieldMax(owner.attrOri.shield + this.xls.shieldAdd * this.times);
		});
	}

	override startFight() {
		this.times = 0;
	}
}
