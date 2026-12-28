import { defineStore, getActivePinia } from 'pinia';
import { markRaw, toRaw } from 'vue';
import { useErrorStore } from '../ErrorStore';
import { settingsFor } from '../../repositories/storage';
import { UploadRepository } from '../../repositories/uploadRepository';
import { extractFile, UnreadableFile, type UploadedDocument } from '../../services/extractFile';

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The files that the person added. What fails is said in the ErrorStore. */
export const useUploadStore = defineStore('UploadStore', {
    state: () => {
        const settings = settingsFor(getActivePinia());
        return {
            repository: markRaw(new UploadRepository(settings.key('Uploads'))),
            files: [] as UploadedDocument[],
            /** what was kept has been read */
            loaded: false,
            // the reading of what was kept, once
            loading: null as Promise<void> | null,
        };
    },
    actions: {
        /** reads the files that were kept, the first time that it is called */
        load(): Promise<void> {
            // (a page with no IndexedDB never kept any: there is nothing to read or to say)
            if(!globalThis.indexedDB){
                this.loaded = true;
                return Promise.resolve();
            }
            this.loading ??= markRaw(this.repository.all()
                .then((kept) => {
                    // one that was added meanwhile is newer than what was read
                    const added = new Set(this.files.map((file) => file.name));
                    this.files = [...kept.filter((file) => !added.has(file.name)), ...toRaw(this.files)];
                })
                .catch((error) => { useErrorStore().push(`The files that were added could not be read: ${reason(error)}`); })
                .finally(() => { this.loaded = true; }));
            return toRaw(this.loading) as Promise<void>;
        },
        /** adds a file, in the place of one of the same name. Says whether it was added. */
        async add(file: File): Promise<boolean> {
            try{
                const document = await extractFile(file);
                await this.repository.save(document);
                this.files = [...this.files.filter((kept) => kept.name !== document.name), document];
                return true;
            }catch(error){
                useErrorStore().push(error instanceof UnreadableFile ? error.message : `${file.name} could not be saved: ${reason(error)}`);
                return false;
            }
        },
        async remove(name: string): Promise<void> {
            try{
                await this.repository.remove(name);
                this.files = this.files.filter((file) => file.name !== name);
            }catch(error){
                useErrorStore().push(`${name} could not be removed: ${reason(error)}`);
            }
        },
    },
});
