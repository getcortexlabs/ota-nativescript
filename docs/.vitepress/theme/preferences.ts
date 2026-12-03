import type { InjectionKey, Ref } from 'vue';

export const reduceMotionKey: InjectionKey<Ref<boolean>> = Symbol('ota-reduce-motion');
