import type { SkillFuncType } from '../SkillFuncType';

export const tempSummonFunc: SkillFuncType = (attacker, defender, skill, ctx) => {
	ctx.msgs.push(['skill', skill.getId(), attacker.uid, defender.uid]);
	return !!ctx.fight.exeTempSummon(attacker, skill.getXls().tempSummon, ctx);
};
