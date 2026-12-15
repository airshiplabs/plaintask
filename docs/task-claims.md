# Task claims

How an agent takes a task, how two claims become one, and how writers on one machine avoid losing each other's edits.

## What Pro sync does today

Pro sync is not built. `apps/sync` in the private repo is a reserved folder: "Not started." This repository's format says sync copies files. There is no operation log, no server-side model of a task, and no version vector or CRDT ([file-format.md](file-format.md), principles 4). Conflict copies from Dropbox, iCloud, Google Drive and Syncthing are left for a person to merge. Nothing orders edits, and nothing merges them.

A server receive-time would be a new service. The claim carries its own order instead, so the merge needs no server change.

## The claim field

One field, on any list:

```
claimed:{agent}@{millis}.{counter}/{expires}
```

| Part | Meaning |
| --- | --- |
| `agent` | Who holds the task. A letter or digit, then up to 63 of those or `.`, `_`, `-`. The CLI and MCP use `$PLAINTASK_AGENT`, or `cli` and `mcp` when it is unset. The app's lock says `app`; the app does not claim tasks. |
| `millis.counter` | A hybrid logical clock. `millis` is the unix millisecond the writer's clock offered, and `counter` is a whole number. Inside one process the stamp never moves backward: a later tick with a smaller or equal millisecond keeps the physical part and adds one to the counter. |
| `expires` | The unix millisecond the lease ends. `15` minutes after the claim or the last renewal. A number JavaScript cannot hold exactly is not a claim: it is a word in the title. `evil@0.0/9007199254740993` is one of those. |

Example: `claimed:ada@1733680000000.0/1733680900000`.

The field is single-valued, like every other field: the first valid `claimed:` is the claim and a second is a word. A value that does not match the grammar is a word in the title. A claim adds an id when the task has none, so a merge can find the same task after a rename ([file-format.md](file-format.md) 5.7).

## Which claim wins

Compare the stamps already stored on the claims. Do not read either device's clock to decide.

1. The smaller `millis` wins.
2. The same `millis`: the smaller `counter` wins.
3. The same stamp: the agent id that sorts first, byte by byte, wins.
4. The same stamp and agent id: the later `expires` wins, preserving a renewal.

A claim whose `expires` is not after the reader's now is absent. The task is open, and a new claim may take it. Two expired claims leave the task with no live claim. When removing an expired token would turn a title word into a claim or an id, keep that expired token. If both copies provide one for the same task line, keep the field value that sorts first, byte by byte. This retained token grants no hold. A live claim beats an expired one. An equal instant has expired. The stamp is not part of that decision: a renewal keeps the original stamp, and the hold lasts until the new end.

The reader decides liveness at the moment it checks, not from a clock it read when the process started. A claim written a few milliseconds later is still a hold. The end may sit up to 15 minutes plus 2 minutes ahead of that check. The 2 minutes is skew: one writer's clock, or its moment of writing, a little ahead of the reader's. An end further ahead than that is not a hold. A stamp in the future does not, by itself, end a hold.

Renewal keeps the original stamp and only moves `expires`, to 15 minutes after the renewal. A renewal that took a new stamp would become the later claim and lose the task. `plaintask claim` renews when 5 minutes or less remain, so running it twice in a row writes nothing. An agent that is still working runs it again at least every 5 minutes. A crashed agent frees the task 15 minutes after its last renewal, not 15 minutes after the original stamp.

## The clock, and how far it can be wrong

`millis` starts as the writer's wall clock. Ordering still compares the stamps already stored. It does not read a clock to pick a winner.

A clock also absorbs stamps it reads or merges. It moves to the later of its own time and the stamp it saw, then adds one to the counter. The next stamp it issues is after that. A device whose clock is a few minutes slow does not keep winning after it has seen a later stamp: the earlier stamp still wins the merge it is already in, and the next claim from the slow clock comes out later.

What that does not fix:

- A stamp this device has never read or merged cannot move its clock. The first claim a slow clock makes, before it has seen a later one, can still be earlier. Today the sync step is a re-read, so a stamp that lost the merge and was not written is gone, and a device that never held both copies never absorbs it.
- A clock an hour slow writes a lease that has already ended on a correct clock, so that claim is open. A clock more than about 17 minutes fast writes an end the other device does not treat as a hold. Two minutes of that is the skew allowance above; the rest is the lease.
- There is no server receive time. A server stamp, when Pro sync exists, is what would order two claims that never meet on one device.

## Claims and the other edits

`mergeTexts` in `packages/core/src/merge.ts` merges one file's claim fields on their own.

- Matched tasks (same id, or else the same title, or else the same number of leftover tasks in file order) keep one claim, the winner above.
- With the common ancestor: a side that did not change the other tokens yields to the side that did. A rename on one side and a claim on the other both survive.
- Without the ancestor: the other tokens stay with the copy being updated, and the winning claim is written onto them. A claim still does not delete those tokens, and a text edit still does not delete a live claim.

Pro sync, when it reconciles two copies, calls `mergeTexts` with the ancestor when it has one.

## Claim, then sync, then read

`plaintask claim` and `plan`, action `claim`:

1. Under the write lock, read the files, move the clock past every stamp in them, and write the claim when the task is open, the claim has expired, or this agent holds it and the renewal window is open. Someone else's live claim is left as it is.
2. Sync. Today that is a re-read: a sync client that replaced the file in between is what the next step sees. A caller can pass a merge of the other copy (`ClaimSync`).
3. Read the task again. This agent still holds it: print `Claimed: {title}` and exit 0. Someone else holds it: exit 1, write nothing of ours, and say who holds it. `release` takes this agent's claim off, and leaves someone else's.

Offline, both agents can hold the task until the next sync. The merge then leaves one, and the other backs off at its next claim. The file is never half-written.

## The local write lock

Every read-modify-write of the task files holds one lock for the whole read and the writes, then re-reads after the lock is taken. The new text still goes to a temporary file that is renamed into place, and the directory is synced after the rename so the name itself survives a crash. A reader sees the old file or the new file, never a torn one.

The lock is an exclusive kernel advisory lock (`flock`) on one file, not a claim, and nobody deletes that file. It lives at `{home}/.config/plaintask/locks/{fnv1a}/write.lock`, where `fnv1a` is the FNV-1a 64 hex of the folder's canonical path and `{home}` is the person's real home from the user database (`getpwuid_r`), not from `$HOME`. In the sandbox `$HOME` is the app container, and a lock built from it would not be the one the command holds. The directory is one the app is already allowed to write. It is not in the task folder, so sync does not copy it. While a writer holds the lock it may write `v1 {agent}` into the file so a waiter can name who is busy. That text is not how the lock is decided.

The lock is advisory and only for this machine, on macOS and Linux. It is unreliable on NFS and SMB. Two machines do not share it. Cross-machine safety is the claim merge rule, not this lock.

The command's `flock` call is `@deepseek-ai/node-addon-system` pinned at `0.1.2`, a third-party binary. `npm install --global plaintask` installs it. A downloaded `plaintask.mjs` can read, and can show `--help` and `--version`, without it. A save without it fails and names that install command. If the package cannot be trusted, vendor its `flock.c` and build the binary in this repo's CI. The app does not use that package: its lock is `std::fs::File::try_lock`. A new page drops a lock the previous page still held, so a reload does not block the command until the app quits.

A waiter tries the lock without blocking, then sleeps 20 to 59 milliseconds, and tries again. The app's wait runs off the UI thread. If the holder is killed, the kernel releases the lock and the next writer takes it at once.

- For the CLI, once the wait passes about 2 seconds, stderr gets `tasks.md is busy (held by {agent}), retrying…`. At about 4 seconds it exits 1 with `tasks.md is busy (held by {agent}). Try again: plaintask {the same command}`, and the files are unchanged.
- MCP answers a tool error whose text starts `file busy:`, which the caller can retry. It does not fail the protocol connection.
- The app shows `Saving…` beside the list title once a save has waited about 2 seconds, and takes the save off the screen when it finishes. The app waits up to 30 seconds.
