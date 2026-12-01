import { FightSide } from './FightSide';
import type { PlayerData } from './PlayerSide';
import { buildPlayerSide } from './BuildPlayerSide';

/** 组队数据；阵法配置独立于成员，每人仅带自己的出战宠物，不带战士。 */
export interface TeamData {
	/** 非空玩家列表，按顺序占主阵位；成员自身zhen/zhenPos与战士配置忽略。 */
	players: PlayerData[];
	/** 全队主阵位槽位，按players顺序分配；省略按0、1、2依次分配。 */
	zhenPos?: number[];
	/** 全队使用的已注册阵法ID，0有效，建队时必须提供；阵法须提供mapsize。 */
	zhen?: number;
}

export class TeamSide extends FightSide {
	constructor(
		public readonly teamData: TeamData,
		random?: () => number,
	) {
		super();
		buildPlayerSide(this, teamData.players, true, teamData, random);
	}
}

/** 从玩家列表建队，保留每人的备用宠物；宠物兜底选位需要宿主提供战斗随机源。 */
export function CreateTeamSide(teamData: TeamData, random?: () => number): TeamSide {
	return new TeamSide(teamData, random);
}
