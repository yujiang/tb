import { FightContex } from '../Fight';
import { FightAttr } from '../FightAttr';
import { FightDisplayInput, IdLevelArray, SkillCost } from '../struct';
import { UnitType } from './FightUnit';
import { FightUnitSummon } from './FightUnitSummon';

// 临时宠物保留独立身份和默认AI，决策与自动行动复用普通宠物的AI入口。
export class FightUnitTempSummon extends FightUnitSummon {
	override type = UnitType.tempSummon;
	constructor(
		id: number,
		attr: FightAttr,
		display: FightDisplayInput & { dieStay?: boolean },
		passiveSkills: IdLevelArray = [],
	) {
		super(id, attr, display, passiveSkills);
		this.setAI({ id: 0, name: '跟随主人攻击', type: 'ownerAttack' });
	}

	override canCost(cost: SkillCost) { 
		return true;
	}

	override costSkill(cost: SkillCost, ctx: FightContex): boolean{
		return true;
	}
}
