import { strict as assert } from 'node:assert';
import type { DeepReadonly } from '../../public/DeepReadonly';
import { ZhenData } from '../Datas/ZhenDatas';
import { IdLevelArray } from '../struct';

/** 校验主阵位并预留全部主单位的位置；宠物稍后统一避让。 */
export function createSideFormation(
	zhen: DeepReadonly<ZhenData>,
	count: number,
	zhenPos?: readonly number[],
) {
	assert.ok(zhen, 'Unknown formation');
	assert.ok(zhen.mapsize?.length === 2, 'Formation mapsize is required');
	const map = { nx: zhen.mapsize[0], ny: zhen.mapsize[1] };
	assert.ok(
		Number.isSafeInteger(map.nx) && map.nx > 0 && Number.isSafeInteger(map.ny) && map.ny > 0,
		'Invalid map dimensions',
	);
	const slots = zhenPos?.slice(0, count) ?? Array.from({ length: count }, (_, i) => i);
	assert.ok(zhen.pos.length >= count && slots.length >= count, 'Formation has too few positions');
	assert.ok(
		slots.every((slot) => Number.isSafeInteger(slot) && slot >= 0 && slot < zhen.pos.length),
		'Invalid formation slot',
	);
	const positions = slots.map((slot) => zhen.pos[slot]);
	const reserved = new Set(positions);
	assert.equal(reserved.size, count, 'Occupied position in formation');
	assert.ok(
		positions.every((pos) => Number.isSafeInteger(pos) && pos >= 0 && pos < map.nx * map.ny),
		'Invalid formation position',
	);
	return { map, slots, positions, reserved };
}

/** 模板被动和阵法被动共用装配顺序；未占主阵位的宠物不继承阵法被动。 */
export function getFormationPassives(
	zhen: DeepReadonly<ZhenData>,
	slot?: number,
	skills: DeepReadonly<IdLevelArray> = [],
): IdLevelArray {
	const result: IdLevelArray = skills.map(([id, level]) => [id, level]);
	if (slot !== undefined) {
		if (zhen.zhenSkill) result.push([zhen.zhenSkill, zhen.zhenLevel ?? 1]);

		const id = zhen.posSkills?.[slot];
		if (id) result.push([id, 1]);
	}
	return result;
}
