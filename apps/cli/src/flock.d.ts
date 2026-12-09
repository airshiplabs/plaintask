declare module '@deepseek-ai/node-addon-system/flock' {
  /** `flock(fd, LOCK_EX | LOCK_NB)`. The lock ends when the last descriptor for this open is closed. */
  export function tryLockExclusive(fd: number): Promise<void>;
}
