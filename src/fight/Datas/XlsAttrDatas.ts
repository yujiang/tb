import { DeepReadonly } from '../../public/DeepReadonly';
import { BaseAttack, FinalAttack, SexEnum } from '../FightAttr';
import { XlsData } from '../struct';

/** 属性预设分类；显式属性引用和组合查找均按单位类型校验。 */
export type XlsUnitType = 'user' | 'summon' | 'monster' | 'soldier';

export interface xlsFightTypeAttr {
	/** 普通攻击/主攻击使用的基础属性。 */
	base?: Partial<BaseAttack>;

	/** 击杀追击相对base的属性增量；initAllDatas导入时逐字段相加，省略或{}沿用base；直接传给resolveXlsAttr时须已合并。 */
	kill?: Partial<BaseAttack>; // 追击
	/** 连击/连招相对base的属性增量；initAllDatas导入时逐字段相加，省略或{}沿用base，例如base.attack=100、next.attack=10得到110。 */
	next?: Partial<BaseAttack>; // 连击
	/** 溅射相对base的属性增量；initAllDatas导入时相加，不额外固定减伤；attackP/hurtP等百分比参数也按加法合并。 */
	spread?: Partial<BaseAttack>; // 溅射！

	/** 反击相对base的属性增量；initAllDatas导入时相加；rand沿用base时也会相加，未配置默认为0。 */
	fback?: Partial<BaseAttack>; // 反击

	/** 本物理/魔法分组共用的吸血、反伤、免伤属性。 */
	final?: Partial<FinalAttack>;
}

/** 属性表预设；可省略的数值与攻击属性默认0，非零值须显式配置。 */
export interface AttrDataBase extends XlsData {
	/** attr传入string是调用。 */
	attrName?: string; 
	/** 初始生命及上限，正数，单位为点。 */
	hp: number;
	hpMax: number;
	/** 初始法力及上限，非负数，单位为点；省略为0。 */
	mp?: number;
	mpMax?: number;
	/** 基础速度点数；省略为0。 */
	speed?: number;
	/** 职业字符串，供AI精确匹配。 */
	career: string;
	/** 战斗性别枚举：Male=0男性、Famale=1女性、Monster=2不参与男女判断；省略亦不触发男女条件，不随等级成长，不从人物描写表推断。 */
	sex?: SexEnum;
	/** WeaponEnum数值；0表示无兵器，省略为0。 */
	weapon?: number;
	/** PropEnum人物五行；0表示无，省略为0。 */
	charProp?: number;
	/** PropEnum武器五行；0表示无，省略为0。 */
	weaponProp?: number;

	/** 物理基础、阶段增量及最终属性；initAllDatas把base加到next/kill/spread/fback，未提供的字段补0；final独立。 */
	physic?: xlsFightTypeAttr;
	/** 魔法基础、阶段增量及最终属性；导入规则同physic，省略整组时各字段补0。 */
	magic?: xlsFightTypeAttr;
	/** 治疗属性，省略字段默认为0。 */
	heal?: Partial<BaseAttack>;
	/** 毒伤属性，省略字段默认为0。 */
	poison?: Partial<BaseAttack>;

	/** 怒气上限点数；初始怒气0；省略为0。 */
	spMax?: number;
	/** 集气上限点数；初始集气0；省略为0。 */
	jpMax?: number;
	/** 单次输出限伤点数，0表示不限，省略为0。 */
	damageLimit?: number;
}

export interface XlsAttrData extends AttrDataBase {
	/** 适用单位类型，必填user/summon/monster/soldier；组合键第一项，soldier用于soldier表中的战士。 */
	type: XlsUnitType;
	/** 每级成长的attr表ID，0有效，省略时仅匹配本档精确等级；目标等级高于本档时=基准+等级差×引用行数值，类型须一致，不递归成长；只增长资源、速度、限伤和嵌套攻击数值，不叠加ID、grade/diff、职业或枚举。显式unit.attr不展开成长。 */
	levelXls?: number;
	/** 基准等级，非负整数，如50或60；组合键第二项，按同type/diff下不超过目标等级的最高档查找。 */
	grade: number;
	/** 难度档位，整数1～5；组合键第三项，同type/grade/diff禁止重复。 */
	diff: number;
}

const attrs = new Map<number, DeepReadonly<XlsAttrData>>();

export function initAttrs(datas: readonly DeepReadonly<XlsAttrData>[]) {
	for (const data of datas) {
		attrs.set(data.id, data);
	}
}

export function getAttrData(id: number): DeepReadonly<XlsAttrData> {
	if (!id) return;

	return attrs.get(id);
}