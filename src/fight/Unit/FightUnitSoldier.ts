// 战士（佣兵）

import { getFightGlobalData } from '../Datas/FightGlobalData';
import { UnitType } from './FightUnit';
import { FightUnitSummon } from './FightUnitSummon';

export class FightUnitSoldier extends FightUnitSummon {
	override type = UnitType.soldier;
	/** 由共享loopType决定控制权：pc逐单位接受指令，yanyu接受即时技能，west自动行动，不改变玩家和普通宠物的控制方式。 */
	override needInput() {
		return getFightGlobalData().loopType !== 'west';
	}
}
