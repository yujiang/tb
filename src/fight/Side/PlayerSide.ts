import type { MonsterData } from '../Datas/MonsterDatas';
import { FightSide } from './FightSide';
import { buildPlayerSide } from './BuildPlayerSide';

/** 玩家、宠物和战士的战斗快照；复用MonsterData的完整属性、技能及表现结构，不读取单位模板。 */
export interface PlayerUnitData extends MonsterData {
	/** 来源数据ID，玩家/宠物/战士使用宿主数据UID，非负安全整数，0有效；保存在unit.dataId及display.dataId，战斗uid另行统一分配。 */
	id: number;
}

export interface PlayerData {
	/** 玩家本人当前属性，id为来源数据ID，0有效；当前HP/MP与上限分别保留，阶段属性不再叠加base。 */
	attr: PlayerUnitData;
	/** 出战宠物的自有数据id；省略不出战，0有效。 */
	fightSummon?: number;
	/** 自有普通宠物快照，省略为空；含出战及备用宠物，按id选择，各自库存内的数据ID不能重复，不同玩家或类型可以相同。 */
	summons?: PlayerUnitData[];
	/** 单人队出战战士的自有数据id列表，省略为空；TeamSide忽略，不能重复出战。 */
	fightSoldiers?: number[];
	/** 自有战士快照，省略为空；字段名沿用现有soliders，不能按XLS查找。 */
	soliders?: PlayerUnitData[];
	/** 主阵位槽位，单人按本人、出战战士排序；TeamSide忽略成员自身配置；省略按0、1、2依次分配。 */
	zhenPos?: number[];
	/** 已注册阵法ID，0有效；单人队须提供，TeamSide忽略此字段；阵法须提供mapsize。 */
	zhen?: number;
}

export class PlayerSide extends FightSide {
	constructor(
		public readonly playerData: PlayerData,
		random?: () => number,
	) {
		super();
		buildPlayerSide(this, [playerData], false, playerData, random);
	}
}

/** 从宿主玩家快照建队；random只在宠物四邻皆满且有多个空位时使用，须传战斗随机源。 */
export function CreatePlayerSide(playerData: PlayerData, random?: () => number): PlayerSide {
	return new PlayerSide(playerData, random);
}
