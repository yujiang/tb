import { checkAIData } from './AIDatas';
import { checkRules } from './RuleDatas';
import type { DeepReadonly } from '../../public/DeepReadonly';
import { FightAttr } from '../FightAttr';
import { FightDisplayInput, IdLevelArray, SpeedSkill, XlsData } from '../struct';
import { RuleData } from './RuleDatas';
import { AIData } from './AIDatas';

export interface MonsterData extends XlsData, FightDisplayInput {
	/** 怪物模板 ID，0 有效；不是运行单位 uid；同模板可以重复生成，战斗uid由FightUnit统一分配，原id保存在dataId及display.dataId。 */
	id: number;

	/** 完整初始 FightAttr，可来自同结构 JSON；生成时恢复为 FightAttr 并深拷贝，各实例独立。 */
	attr: FightAttr;
	/** 已学主动技能 [技能 ID, 等级][]，缺省空；0 级有效，必须先注册对应技能。 */
	skills?: IdLevelArray;
	/** 初始被动 [被动 ID, 等级][]，缺省空；先学习主动技能，再初始化被动附加 Buff 和装配。 */
	passiveSkills?: IdLevelArray;
	/** 初始替代普攻技能 ID；缺省保留被动装配，0 卸下；只装配，不自动学习。 */
	attackSkill?: number;
	/** 初始反击技能 ID；缺省保留被动装配，0 卸下，需在 skills 中学习。 */
	fbackSkill?: number;
	/** 初始协战技能ID；缺省保留被动装配，0卸下；须已注册且func为normal（省略同normal），否则断言失败；只装配不学习，未学时不参与协战。 */
	supportSkill?: number;
	/** 初始装配的已学招架技能ID，省略不变，0卸下；其attack.parry叠加单位招架率，fbackSkill在招架成功后临时装配反击，整action结束恢复。只装配不学习。 */
	parrySkill?: number;
	/** 初始破盾大招 ID；缺省保留被动装配，0 卸下，仍需全体破盾机会及独立输入。 */
	ultimateSkill?: number;
	/** 无 AI 和规则时的固定主动输入技能；缺省/0 使用技能首项，再无技能则普通攻击。 */
	inputSkill?: number;
	/** 唯一决策 AI 配置，缺省无 AI；每只怪物由 createAI 新建实例，可用 setAI 战斗中替换。 */
	ai?: AIData;
	/** 固定行为规则列表，缺省空；各规则独立实例，按 prior/添加顺序执行，支持整组切换。 */
	rules?: RuleData[];

	/** 怪物、战士、普通及临时宠物死亡是否保留尸体；默认false（省略同false），死亡回调后立即dismiss并同步离场，无法再被复活；true保留尸体供复活/守尸；玩家忽略此字段。 */
	dieStay: boolean;

	/** 每回合额外行动[当前速度倍率,已学技能ID][]，缺省空；倍率非负有限数，随减速重排；技能0重新走AI、无AI普攻；单回合与动态插队合计最多64条。 */
	extraAction?: SpeedSkill[];
}

const monsters = new Map<number, DeepReadonly<MonsterData>>();
export function initMonsters(datas: readonly DeepReadonly<MonsterData>[]) {
	for (const data of datas) {
		if (data.ai) checkAIData(data.ai);
		if (data.rules) checkRules(data.rules);
	}

	for (const data of datas) monsters.set(data.id, data);
}
export function getMonsterData(id: number): DeepReadonly<MonsterData | undefined> {
	return monsters.get(id);
}
