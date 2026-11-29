// 宠物

import { FightContex, initFightContex } from '../Fight';
import { UnitType } from './FightUnit';
import { FightUnitCost, FightUnitUser } from './FightUnitUser';


export class FightUnitSummon extends FightUnitCost {
	override type = UnitType.summon;
	override inputStart(turn: number, ctx: FightContex) {
		super.inputStart(turn, ctx);
		if (this.ai) this.input = this.getActionInput(turn, ctx);
	}
	override processOneTurn(turn: number) {
		if (!this.ai) return super.processOneTurn(turn);

		if (this.isDied()) return;

		// 整轮收输入之后可能改变主人的目标，AI在实际出手时重新决策。
		return this.fight.processUnit(this, this.getActionInput(turn, initFightContex(this.fight)));
	}

	/** 主人FightUnit的uid，由宿主创建召唤物时设置，0有效；dismiss通过此字段校验操作者，不配置时不能被指令移除。 */
	user: number;
	findUser() {
		return this.fight?.getUnitById(this.user) as FightUnitUser;
	}

	override hintClient(msg: string) {
		this.findUser()?.hintClient(msg);
	}
}

