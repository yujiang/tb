import type { DeepReadonly } from '../../public/DeepReadonly';
import type { SkillData } from '../Datas/SkillDatas';

// 原创展示文案；动作只写攻势，不预先宣告命中、伤口、位移成功或状态效果。
const physical = [
	'{施放者}凝神蓄势，使出{技能}，腰间劲力骤发，攻向{目标}！',
	'{施放者}肩头微沉，使出{技能}，招中藏着一股暗劲，攻向{目标}！',
	'{施放者}虚晃一招，使出{技能}，劲力忽从另一侧攻向{目标}！',
	'{施放者}吐气开声，使出{技能}，这一式收得极紧，径直攻向{目标}！',
] as const;

const magic = [
	'{施放者}凝神运气，使出{技能}，一道无形劲气破空，直取{目标}！',
	'{施放者}并指凝诀，使出{技能}，气机遥遥锁向{目标}，劲气随之涌出！',
	'{施放者}将真气缓缓收拢，忽然使出{技能}，隔空向{目标}发难！',
] as const;

const functions: Readonly<Record<string, readonly string[]>> = {
	heal: [
		'{施放者}凝神使出{技能}，掌间真气徐徐流转，为{目标}疏导气血。',
		'{施放者}以{技能}引动一缕柔和真气，缓缓渡向{目标}。',
	],
	relife: ['{施放者}敛息凝神，使出{技能}，将一缕真气送向{目标}，试图续回生机。'],
	poison: [
		'{施放者}悄然使出{技能}，指间逸出一缕异气，向{目标}逼去。',
		'{施放者}使出{技能}，手法轻巧无声，暗将毒劲递向{目标}。',
	],
	nohurt: ['{施放者}使出{技能}，手中法诀变换，一股气机绕向{目标}。'],
	observe: ['{施放者}运起{技能}，目光紧盯{目标}，细察其气息与招式。'],
	entrust: ['{施放者}以{技能}收住自己的攻势，示意{目标}接应。'],
	mimic: ['{施放者}默运{技能}，将适才所见的招式在心中过了一遍。'],
};

/** 未配置技能action及角色出手文本时，按效果函数与魔法/物理选择通用出招。 */
export function mudActionTexts(skill: DeepReadonly<SkillData> | undefined): readonly string[] {
	if (Object.prototype.hasOwnProperty.call(functions, skill?.func)) return functions[skill.func];

	if (skill?.magic) return magic;

	return physical;
}

export const mudMissTexts = [
	'{施放者}这一式{技能}来得甚急，{目标}侧身让过锋芒，{未命中}。',
	'{目标}看准来势，身形轻轻一转，避开了{施放者}的{技能}，{未命中}。',
	'{施放者}使出{技能}，{目标}却已错开半步，这一招落在空处，{未命中}。',
] as const;

// 受创力度只参考此次实际损血占最大生命的比例，不虚构流血、击退或无法行动等规则。
export const mudImpactTexts = {
	light: ['身上略感一痛，受到 ', '被余劲扫中，受到 ', '气息微微一滞，受到 '],
	medium: ['被劲力震得身形一晃，受到 ', '闷哼一声，受到 ', '肩头一沉，呼吸为之一顿，受到 '],
	heavy: [
		'闷哼一声，气血翻涌，受到 ',
		'身形剧震，一口气险些提不上来，受到 ',
		'只觉劲力透体而来，胸间气血翻腾，受到 ',
	],
} as const;
