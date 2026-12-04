import { getFightGameId } from './FightDB';
import { strict as assert } from 'node:assert';
import { Fight } from './Fight';
import type { FightData } from './Datas/FightDatas';
import type { DeepReadonly } from '../public/DeepReadonly';

const fights = new Map<number, Fight>();
const maxFid = 1_000_000;
let nextFid = 1;

/** 全局分配1～1,000,000的运行fid，回绕后跳过仍在管理表中的编号；全部占用时抛错。 */
export function allocateFightFid(): number {
	assert.ok(fights.size < maxFid, 'Fight fid capacity exhausted');
	for (let i = 0; i < maxFid; i++) {
		const fid = nextFid;
		nextFid = fid === maxFid ? 1 : fid + 1;
		if (!fights.has(fid)) return fid;
	}

	throw new Error('Fight fid capacity exhausted');
}

/** 创建并登记战斗，seed默认0，gameId省略时取FightDB配置；配置表ID保存在xls.id，不自动创建阵营或启动循环。 */
export function CreateFight(
	data: DeepReadonly<FightData>,
	seed = 0,
	gameId = getFightGameId(),
): Fight {
	const fight = new Fight(allocateFightFid(), data, seed, gameId);
	fights.set(fight.fid, fight);
	return fight;
}

/** 按运行fid查找战斗；不存在或已移除时返回undefined。 */
export function getFight(fid: number): Fight | undefined {
	return fights.get(fid);
}

/** 删除战斗登记；expected提供时只移除同一实例，避免旧实例结束误删复用fid的新战斗。返回是否删除。 */
export function removeFight(fid: number, expected?: Fight): boolean {
	if (expected !== undefined && fights.get(fid) !== expected) {
		return false;
	}

	return fights.delete(fid);
}
