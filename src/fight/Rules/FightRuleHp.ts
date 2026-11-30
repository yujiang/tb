import type { DeepReadonly } from '../../public/DeepReadonly';
// 血线轴，到达一定的血线给自己加buff，移除上一个血线的buff
// 可以跳跃，比如3->1，跳过2段

import { FightRule } from './FightRule';
import type { FightContex } from '../Fight';
import type { FightUnit } from '../Unit/FightUnit';
import type { IdLevel } from '../struct';
import type { FightBuff } from '../Buffs/FightBuff';
import { HpAxisLine, RuleData } from '../Datas/RuleDatas';


export class FightRuleHp extends FightRule {
	private readonly lines: HpAxisLine[];
	private reached = -1;
	private phaseBuff: FightBuff | undefined;
	private checking = false;

	constructor(xls: DeepReadonly<RuleData>) {
		super(xls);
		this.lines = xls.lines.map((line) => ({ hp: line.hp, buff: [...line.buff] as IdLevel }));
	}

	protected override onAdded(unit: FightUnit) {
		this.listen(unit, 'hp', (owner, ctx) => this.checkLines(owner, ctx));
	}

	override startFight(unit: FightUnit, ctx?: FightContex) {
		this.removePhaseBuff(unit, ctx);
		this.reached = -1;
		this.checkLines(unit, ctx);
	}

	private removePhaseBuff(unit: FightUnit, ctx?: FightContex) {
		const previous = this.phaseBuff;
		this.phaseBuff = undefined;
		if (!previous || unit.findBuff(previous.getId()) !== previous) {
			return;
		}

		if (ctx) unit.expireBuff(previous, 'hp', ctx);
		else {
			// 初始化阶段没有消息上下文，初始单位快照会包含最终Buff状态。
			unit.deleteBuff(previous);
			unit.onBuffChanged('hp', previous);
		}
	}

	private checkLines(unit: FightUnit, ctx?: FightContex) {
		if (this.checking || unit.getHpMax() <= 0) {
			return;
		}

		const percent = unit.getHpPercent();
		let next = this.reached;
		for (let index = this.reached + 1; index < this.lines.length; index++) {
			if (percent > this.lines[index].hp) break;

			next = index;
		}
		if (next === this.reached) return;

		this.checking = true;
		try {
			this.reached = next;
			const line = this.lines[next];
			this.removePhaseBuff(unit, ctx);
			if (!this.isBoundTo(unit)) return;

			this.phaseBuff = unit.addBuff(unit, 'hp', line.buff[0], line.buff[1], ctx);
			ctx?.msgs.push(['aiHp', unit.uid, line.hp, ...line.buff]);
		} finally {
			this.checking = false;
		}
	}
}
