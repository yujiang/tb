import type { DeepReadonly } from '../../public/DeepReadonly';
// 回合轴，每几个回合插入自己的一次额外行动。

import { FightRule } from './FightRule';
import type { FightContex } from '../Fight';
import type { FightUnit } from '../Unit/FightUnit';
import { FightCmdEnum } from '../struct';
import type { RuleData } from '../Datas/RuleDatas';

// 周期技能插入独立行动，不占普通行动，也不触发全体破盾大招槽的主动输入。
export class FightRuleTurn extends FightRule {
	private selectedTurn = -1;
	get everyTurn() {
		return this.xls.everyTurn;
	}
	get skill() {
		return this.xls.skill;
	}
	get pos() {
		return this.xls.pos;
	}
	get speedRate() {
		return this.xls.speedRate ?? 1;
	}
	get nextTurn() {
		return this.xls.nextTurn ?? false;
	}
	constructor(xls: DeepReadonly<RuleData>) {
		super(xls);
	}
	override startFight(unit: FightUnit) {
		this.selectedTurn = -1;
	}
	override beforeTurn(unit: FightUnit, turn: number, ctx: FightContex) {
		if (turn > 0 && turn % this.everyTurn === 0 && this.selectedTurn !== turn) {
			const input = { cmd: FightCmdEnum.skill, skill: this.skill };
			if (
				ctx.fight.checkPC(unit, input) &&
				ctx.fight.insertAction(unit, input, this.pos, this.speedRate, ctx, this.nextTurn)
			) {
				this.selectedTurn = turn;
			}
		}
	}
}
