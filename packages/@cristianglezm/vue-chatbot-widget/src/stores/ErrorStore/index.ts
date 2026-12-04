import { defineStore } from 'pinia';

/** What the widget tells the person went wrong: the messages that the error dialog shows, the last one first to be answered. */
export const useErrorStore = defineStore('ErrorStore', {
	state: () => ({
        errors: [] as unknown[],
    }),
    getters:{
        getErrors: (state): unknown[] => {
            return state.errors;
        },
        getLength : (state): number => {
            return state.errors.length;
        }
    },
    actions:{
        push(error: unknown): void{
            this.errors.push(error);
        },
        pop(): void{
            this.errors.pop();
        },
        clear(): void{
            this.errors = [];
        },
    },
});
