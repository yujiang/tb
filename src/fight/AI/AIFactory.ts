import type { DeepReadonly } from '../../public/DeepReadonly';
import { checkAIData, type AIData } from '../Datas/AIDatas';
import type { FightAI } from './FightAI';
import { FightAITarget } from './FightAITarget';
import { FightAIOwnerAttack } from './FightAIOwnerAttack';

// 具体 AI 的创建集中到工厂；每次创建独立实例，不共享决策状态或监听。
export function createAI(data: DeepReadonly<AIData>): FightAI {
	checkAIData(data);
	switch (data.type) {
		case 'target':
			return new FightAITarget(data);
		case 'ownerAttack':
			return new FightAIOwnerAttack(data);
		default:
			throw new Error(`Unknown AI type: ${data.type}`);
	}
}
