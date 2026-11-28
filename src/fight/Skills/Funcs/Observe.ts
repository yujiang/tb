// 观察，显示其所有弱点

import type { SkillFuncType } from '../SkillFuncType';

export const observeFunc: SkillFuncType = (attacker, defender, skill, ctx) => {
	ctx.msgs.push(['skill', skill.getId(), attacker.uid, defender.uid]);
	defender.revealAllWeaknesses(ctx);
	return true;
};
