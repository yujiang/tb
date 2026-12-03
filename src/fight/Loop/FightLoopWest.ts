// 梦幻西游
// 网游的常规流程, 指令全部下完,统一处理

import { setTimeout as delay } from 'node:timers/promises';
import { FightContex } from '../Fight';
import { FightInput } from '../struct';
import { FightUnit } from '../Unit/FightUnit';
import { FightLoopOnline } from './FightLoopOnline';
import { FightUnitMonster } from '../Unit/FightUnitMonster';

export class FightLoopWest extends FightLoopOnline {
	loopUnits: FightUnit[];
	private inputOrderReady = false;
	override nextTurn() {
		this.inputOrderReady = false;
		return super.nextTurn();
	}

	override sortUnitsByProcess(withInput = true) {
		this.inputOrderReady = withInput;
		return super.sortUnitsByProcess(withInput);
	}
	override async processOneTurn(turn: number) {
		try {
			await this.processQueue(turn);
		} catch (error) {
			this.fail(error);
		}
	}

	private async processQueue(turn: number) {
		// 根据玩家速度来建立出手列表
		// 按出手列表顺序,依次处理
		let index = 0;
		this.inputOrderReady = true;
		this.flushAttrs();
		// 指令收齐后按优先级、速度统一排序，先同步行动条，再逐个执行。
		this.actionQueue.sort((a, b) => this.compareProcessActions(a, b));
		this.syncActionOrder();
		while (this.actionQueue.length && this.canProcessTurn(turn)) {
			const action = this.takeAction();
			if (!action) break;

			const u = action.unit;
			let ctx = action.inserted
				? this.insertedContext(action)
				: u.getExtraActions().length
					? this.freshInputContext(action)
					: u.processOneTurn(turn);
			this.finishAction(action, ctx);
			if (ctx) {
				ctx.msgs.unshift(this.actorMessage(action));
				this.bcMsg(ctx.msgs);
			} else this.syncActionOrder();
			index++;
		}
	}

	protected override sortRemainingActions() {
		this.actionQueue.sort((a, b) => this.compareProcessActions(a, b, this.inputOrderReady));
	}

	input = 0;
	inputed = 0;
	inputResolve: (value: number) => void = null;
	private inputTimer: AbortController | undefined;

	override async waitInput(turn: number, ctx: FightContex): Promise<number> {
		const all = this.fight.getAllUnits();
		let input = 0;
		this.fight.resolveAction(() => {
			const inputStart = (all: FightUnit[], user:boolean) => {
				for (const u of all) {
					if (user !== u.isUser()) continue;
					if (u instanceof FightUnitMonster && u.getExtraActions().length) {
						u.inputStart(turn, ctx, true);
					} else {
						u.inputStart(turn, ctx);
					}
					if (u.needInput()) input++;
				}
			}
			// 先收集所有玩家的输入，再收集怪物的输入，保证玩家优先input。
			inputStart(all, true);
			inputStart(all, false);
		});

		this.input = this.fight.isEnd() ? 0 : input;
		this.inputed = 0;
		this.inputResolve = null;
		if (this.input == 0) return 1;

		const p = new Promise<number>((resolve) => {
			this.inputResolve = resolve;
		});
		const wait = this.fight.globalData.waitInputSec || 30;
		const timer = new AbortController();
		this.inputTimer = timer;
		const p2 = delay(wait * 1000, 0, { signal: timer.signal });
		try {
			return await Promise.race([p, p2]);
		} finally {
			this.input = 0;
			this.inputResolve = null;
			timer.abort();
			if (this.inputTimer === timer) this.inputTimer = undefined;
		}
	}

	onInput(id: number, input: FightInput) {
		try {
			this.acceptInput(id, input);
		} catch (error) {
			this.fail(error, this.fight.getUnitById(id), input);
		}
	}

	private acceptInput(id: number, input: FightInput) {
		if (this.input == 0 || !this.canProcessTurn() || input?.turn !== this.fight.turn) {
			return;
		}

		const unit = this.fight.getUnitById(id);
		if (unit && unit.needInput()) {
			const isnull = unit.input == null;
			if (unit.onInput(input) && unit.needInput()) {
				if (unit.input && isnull) {
					this.inputed++;
					if (this.inputed >= this.input) {
						this.input = 0;
						this.inputResolve?.(1);
					}
				} else if (!unit.input && !isnull) {
					//取消输入
					this.inputed--;
				}
			}
		}
	}

	override end() {
		const resolve = this.inputResolve;
		this.input = 0;
		this.inputed = 0;
		this.inputResolve = null;
		resolve?.(0);
		this.inputTimer?.abort();
		this.inputTimer = undefined;
		super.end();
	}
}
