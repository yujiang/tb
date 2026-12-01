let nextUid = 1;

/** 所有FightUnit共用的进程级战斗UID，范围1～1,000,000；达到上限后从1继续。 */
export function allocateFightUnitUid(): number {
	const uid = nextUid;
	nextUid = uid === 1_000_000 ? 1 : uid + 1;
	return uid;
}
