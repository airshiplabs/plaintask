import { addTask, complete, fileOf, listTasks, localDate, save, type FileId, type ListId, type Storage } from '@plaintask/core';

interface DeviceFiles {
  read(file: FileId): string | null;
  write(file: FileId, text: string): boolean;
  remove(file: FileId): void;
}

interface Row { readonly title: string; readonly occurrence: number }

const storageOn = (files: DeviceFiles): Storage => ({
  read: async file => files.read(file),
  write: async (file, text) => files.write(file, text),
  remove: async file => files.remove(file),
});

const today = () => localDate(new Date());

const rules = {
  view: (files: DeviceFiles, view: ListId): Promise<Row[]> =>
    listTasks(storageOn(files), view, today()).then(tasks => tasks.map(task => ({ title: task.title, occurrence: task.id.occurrence }))),
  capture: (files: DeviceFiles, title: string): Promise<string> => addTask(storageOn(files), 'inbox', title, today()),
  done: (files: DeviceFiles, view: ListId, title: string, occurrence: number): Promise<string> =>
    save(storageOn(files), complete(fileOf(view), { title, occurrence }, today())).then(() => 'Completed: ' + title),
};

(globalThis as { PlaintaskRules?: typeof rules }).PlaintaskRules = rules;
