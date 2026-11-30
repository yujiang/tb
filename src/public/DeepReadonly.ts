/** 递归只读视图：保护对象字段、数组和元组成员；保留函数调用签名，仅提供编译期约束，不冻结或复制运行时对象。 */
export type DeepReadonly<T> = T extends (...args: any[]) => any
	? T
	: T extends ReadonlyMap<infer K, infer V>
		? ReadonlyMap<DeepReadonly<K>, DeepReadonly<V>>
		: T extends ReadonlySet<infer V>
			? ReadonlySet<DeepReadonly<V>>
			: T extends object
				? { readonly [K in keyof T]: DeepReadonly<T[K]> }
				: T;
