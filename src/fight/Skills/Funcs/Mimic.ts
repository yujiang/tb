// 模仿：
// 初级模仿： 使用上一个行动的友方的技能（normal,skill)。
// 高级模仿： 使用任意id的上一个技能。
// 不校验学会技能，不cost和添加cd
import type { SkillFuncType } from '../SkillFuncType';

export const mimicFunc: SkillFuncType = (attacker, defender, skill, ctx) => {
	ctx.msgs.push(['skill', skill.getId(), attacker.uid, defender.uid]);
	const source = skill.isMimicAny() ? defender : undefined;
	return ctx.fight.mimicSkill(attacker, ctx, source);
};
