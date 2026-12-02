import type { XlsData } from '../struct';

/** formation.xlsx的form_type表；保留宿主阵法资料，不自动接入战斗ZhenData或注册其中技能。 */
export interface FormTypeData extends XlsData {
	/** 宿主图标资源编号，可省略；不参与战斗结算。 */
	Icon?: number;
	/** 宿主公共被动编号数组，省略表示无；本库仅保留，不按passive表自动装配或校验引用。 */
	Pskills?: number[];
	/** 宿主站位编号到被动编号数组，键为1～9；省略表示无，保留表格原有Pos分组，不转换为地图坐标。 */
	Pos?: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9, number[]>>;
	/** 可替换的旧form_type行编号，可省略；升级关系由宿主解释。 */
	Replace?: number;
	/** 宿主站位排列，数组中为原表的位置编号；省略表示未配置，不自动创建FightMap。 */
	Places?: number[];
	/** 允许使用的宿主站位编号数组，可省略；编号体系沿用原表，不等同ZhenData.pos。 */
	canUse?: number[];
	/** 宿主最大上阵人数，可省略；本库不以此限制队伍，实际战斗位置仍使用ZhenData。 */
	MaxFight?: number;
	/** 宿主解锁等级，可省略；仅保留数据，本库不执行解锁判断。 */
	unlockGrade?: number;
}
