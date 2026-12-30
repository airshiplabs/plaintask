# Pro sync protocol

Pro sync keeps one task folder the same on a person's devices. Each device runs the sync engine in `packages/core/src/sync.ts`. The server stores only encrypted files, so it cannot read a path or a task.

This document is the contract between the two. Change it in the same pull request as the code on either side.

## Words

- An **upload** is one request that stores one or more files.
- A **server copy** is the newest version of a file the server holds.
- A **device** is one installation signed in to the account. It has its own id and token.
- The **base** of a file is the last version this device and the server agreed on. It holds that version's text, or no text when that version removed the file.

## Tokens

A token is `pt1.<customerId>.<secret>`. The secret is 32 random bytes as base64url. The server stores only the SHA-256 of the secret. A request sends the token in `Authorization: Bearer <token>`. A WebSocket sends it in `Sec-WebSocket-Protocol`, because a browser WebSocket cannot set `Authorization`. The server names the same protocol in its answer.

## Routes

Every error body is `{"error":"<code>","message":"<plain sentence>"}`.

| Route | Token | In | Out |
| --- | --- | --- | --- |
| `POST /v1/sign-in-code` | none | `{email}` | `202 {}`, and a 6-digit sign-in code goes to the email |
| `POST /v1/sign-in` | none | `{email, code}` | `200 {token, device}` |
| `GET /v1/account-key` | yes | none | `200 {sealed}`, or `404 none` when no device stored one |
| `PUT /v1/account-key` | yes | `{sealed}` | `201 {}`, or `409 taken` when a sealed key is already stored |
| `GET /v1/uploads?after=<seq>` | yes | none | `200 {seq, files:[{id, version, device, box}], more}` |
| `POST /v1/uploads` | yes | `{files:[{id, base, box}]}` | `200 {seq}`, or `409 stale` with `files`, the ids whose `base` is not the current version, or `413 too_large` for a body over 8 MiB |
| `GET /v1/upload-notices` | in `Sec-WebSocket-Protocol` | WebSocket | a message `{seq}` after each upload from another device, and `{error: "signed_out", message}` when this device is signed out |
| `GET /v1/devices` | yes | none | `200 {devices:[{id, name, signedIn, lastSeen, current}]}` |
| `PUT /v1/devices/{id}/name` | yes | `{name}`, a box | `204`, or `404 no_device` |
| `DELETE /v1/devices/{id}` | yes | none | `204`, or `404 no_device` for an id that is not a device of this account |

### Sign out

`DELETE /v1/devices/{id}` signs one of the account's devices out, this one or another. Its token then gets `401 signed_out` on every route, its notice socket gets the message `{error: "signed_out", message}` and then closes with code 4401, and a new socket is refused with `401`. The device stays in `GET /v1/devices` with `signedIn: false`.

- Settings lists each device by name, with `Sign out` beside each one signed in. Signing this device out sends the `DELETE`, then signs out on this device, then tells the main window. With no network the sign out on this device goes on, and the device stays in the list until another device signs it out.
- Signing out on this device moves the sync generation on, deletes `device.json` and `state.json`, and writes the status `off`. Choosing another task folder moves the generation on too. Every sync read and write (a task file, a record or the status) names the generation its engine started with. The app refuses a write with an older generation, and a read during which the generation moved, so a round that ends after a sign out or a folder change writes nothing back.
- The engine runs one round or scan at a time. Once it stops, a round or scan still running makes no more reads, writes, uploads or status changes.
- When a request gets `401 signed_out`, or the notice socket gets the `signed_out` message or closes with 4401, the engine stops and signs this device out with the reason `revoked`. The message comes first because a WebSocket reports the close only once the connection ends, and the Workers runtime keeps a closed socket's connection open until the Durable Object hibernates, about 10 seconds later. The status is then the error "This device was signed out of Pro sync. Sign in again." The task files stay. That sign-out names the engine's generation. When the generation has moved on, because this device already signed out or chose another task folder, the app skips it and changes nothing, so a device the person signed out stays `off`.
- A WebSocket cannot read the `401` that refuses a new socket: it only fails to open. So when the socket does not open, the engine still runs the round, and the round's pull gets the `401 signed_out`. A device signed out while it was not running signs itself out when it starts.

### Sign-in

The server checks the IP limits, then the `@`, then Stripe, then stores and emails the code. `POST /v1/sign-in` asks only the stored code, never Stripe.

| Status and code | When |
| --- | --- |
| `400 bad_email` | The email has no `@`. |
| `400 bad_code` | The sign-in code is not 6 digits. The waiting code keeps all its tries. |
| `404 no_customer` | No Stripe customer with this email has a Plaintask Pro subscription. The oldest customer that has one opens the account. |
| `429 too_many`, with `retryAfter` in seconds | More than 5 codes for one email, 20 codes from one IP address, or 30 code checks from one IP address, in an hour. |
| `502 email_failed` | The email did not send. The code is dropped. |
| `503 stripe_unavailable` | Stripe did not answer. |
| `401 wrong_code`, with `left` | A wrong code. Each code takes 5 tries; the fifth wrong one drops it. |
| `410 code_expired` | No code is waiting for this email, or it is 10 minutes old. A new code replaces an older one. |
| `503 try_again` | The code was right, and the account could not add the device. Ask for a new code. |

The app checks for the `@` and for the code's 6 digits before it sends anything, and says each refusal in plain words, never its code.

### Versions

- Each file has a version number. A file the server never had is at version 0.
- An upload names each file's `base`, the version the device last agreed on. The server stores each file as version `base + 1`.
- The server stores the whole upload or none of it. When any `base` is not that file's current version, it answers `409 stale` and stores nothing.
- After a `409 stale`, the device pulls, decides each file again, seals new boxes for the new versions, and uploads again. After three in one round, it waits for the next round.
- Each upload moves the account's sequence number `seq` up by one.

### Pulls

`GET /v1/uploads?after=<seq>` gives the newest version of each file whose newest version came after `seq`. It never gives an older version. `device` is the device that uploaded that version. `seq` in the answer is where the next pull starts. When `more` is true, ask again with that `seq`.

- A page holds at most 8 MiB of boxes, and never splits one upload across two pages. A page with `more: true` ends at the last upload it holds.
- The engine reads every page before it decides any file.

### Limits

| Limit | Size | Past it |
| --- | --- | --- |
| One file | 4 MiB of text | The engine leaves the file out and says so in the status. |
| One upload request | 8 MiB | The server answers `413 too_large`. The engine splits a larger set into several uploads of at most 8 MiB each. |
| One task folder | 10,000 synced files | The engine stops with an error status that names the count. |
| Versions kept | the newest 20 of each file | After each upload the server deletes the boxes of older versions. |

## Encryption

Each account has one account key: 32 random bytes. The server never holds it.

HKDF-SHA256, with an empty salt, makes two keys from the account key:

| Key | HKDF `info` | Use |
| --- | --- | --- |
| content key | `plaintask sync v1 content` | AES-256-GCM key for file boxes |
| path key | `plaintask sync v1 path` | HMAC-SHA256 key for file ids |

### The recovery key

The first device makes the account key and a recovery key: 32 more random bytes, shown to the person as 24 words. The words follow BIP-39: the 32 bytes, then the first byte of their SHA-256, cut into 24 groups of 11 bits. Each group is an index into the BIP-39 English word list (`packages/core/src/recovery-words.ts`).

HKDF-SHA256 of the recovery key, with an empty salt and `info` `plaintask sync v1 recovery`, gives an AES-256-GCM key. That key seals the account key in a box with the additional authenticated data `pt1|account-key`. The device stores the sealed key with `PUT /v1/account-key`. The first sealed key stored wins. A later device reads it with `GET /v1/account-key` and opens it with the words the person types.

Typed words are refused in this order:

1. A word not in the list: "Word 7 is not a recovery key word."
2. Not 24 words, or a wrong checksum: "These words do not make a recovery key. Check each word."
3. Words that do not open the sealed key: "These words do not open this account's key."

While `device.json` contains `words`, the engine stays idle, even on relaunch. Confirmation removes `words` before a new engine starts.

### File ids

A file id is the base64url HMAC-SHA256, under the path key, of the path in Unicode NFC and in lower case. So `Inbox.md` and `inbox.md` are one file, as `docs/file-format.md` §4.3 says.

### Boxes

A box is base64url, with no padding, of these bytes:

1. The version byte `1`.
2. A random 12-byte nonce.
3. The AES-256-GCM output, with its 16-byte tag at the end.

A device's name is a box of its UTF-8 bytes with the additional authenticated data `pt1|device|<deviceId>`. Each device sends its own name once, with `PUT /v1/devices/{id}/name`, so the other devices can name the conflict copies of its text.

A file's plaintext is the JSON `{"p":<path>,"t":<text>}`. `t` is null when the version removes the file. The additional authenticated data is `pt1|<fileId>|<version>`. So a box opens only as its own file at its own version, and the server cannot swap two boxes.

## The engine

### The files that sync

- Every file whose name ends in `.md`, with case ignored, at any depth outside hidden folders.
- Every regular file directly in `.plaintask/`.

A path is refused when it starts with `/`, holds `.` or `..` as a part, holds an empty part, or holds a hidden part other than a first `.plaintask`. The engine refuses such a path in a box from the server, and writes nothing for it.

Pro sync leaves out a symbolic link and every path under it, a file that is not UTF-8 and a file larger than 4 MiB. The scan names each symbolic link at a path Pro sync keeps, or at a folder path that could hold one, without reading where the link points, so a link to a missing or unreadable target is named too. A round never writes, removes or uploads a file it leaves out, so the other devices keep their copy, and the status is an error that names the file or the link. The app refuses a sync read, write or removal of a path that is a symbolic link or passes through one.

### A round

1. Pull every page.
2. Open each box. Leave out a box that does not open, a refused path, and a version lower than the base. A version this device uploaded becomes the base, and nothing is written.
3. Settle the tasks both sides moved (below). Under the folder lock, write each conflict copy, then this device's changed files. A write that fails ends the round with no upload, and the next round settles again.
4. Decide each file with the table below. Write the server's text, remove the file, or merge it. The writes go in order of how much each grows its file, most first, as a save does, so a task that moves between two files is never in neither. Under the folder lock, each write reads its file again first. A file that changed since the decision, such as one the command line wrote, is skipped this round and synced the next. A write that fails keeps that file's base, and the round ends with an error after it saves what it did.
5. When the upload window has closed, send every file that the table uploads in one upload. Seal each box for version `base + 1`.

The engine saves `seq` only when it took every pulled version.

A write skipped in one round can leave a task in two lists, or in none, until the next round:

- The server moved a task between two files this device had not changed, and the command line wrote the file the task left. After the round the task is in both files. The next round merges the file it left and removes it there.
- The server moved a task, and the command line wrote the file the task went to. After the round the task is in neither file. The next round merges the file it went to, with the command line's lines.

A crash during a pull writes nothing, and the next start pulls from the saved `seq`. A crash after the server stored an upload and before `state.json` was saved is safe: the next pull brings that version back, and a version this device uploaded becomes the base.

### The upload window

The first change that is not on the server opens an upload window (5 seconds by default). Later changes join it and do not restart it. When the window closes, one upload carries every changed file. The engine also scans the folder every 5 seconds, so it finds changes that the command line, an agent or Finder made.

On resume the engine cancels backoff, reconnects if needed and pulls immediately. A flush checks for unsent edits and attempts one upload without waiting for the window.

### The sync status

The app writes `sync-status` in the command's config folder (`~/.config/plaintask/`) on each change and every 60 seconds:

```json
{"v":1,"state":"synced","message":"","folder":"/Users/ada/Tasks","since":1765375320000,"synced":1765375320000,"updated":1765375380000}
```

- `state` is `off`, `synced`, `syncing`, `offline` or `error`. `message` holds the plain reason of an error.
- `since` is when the state began, `synced` the last full sync (0 for never), and `updated` the last write.
- A status whose `updated` is more than 120 seconds old means the app is not running. `off` and the signed-out error are written once, when the engine stops, so their age means nothing.
- `syncing`: an upload window is open, or a round runs. `synced`: the last round worked, nothing waits to upload, and the notice socket is open.
- `offline`: the server cannot be reached. If the app reports an active connection, show a retryable error instead. Retries wait 1, 2 and 4 seconds, then double up to 60 seconds.
- `error`: three server errors (5xx) in a row, after which the engine tries each minute. Also a file Pro sync leaves out (a symbolic link or a file under one, a file that is not UTF-8, or one larger than 4 MiB), a file from the server it refused, or a task folder that cannot be found.
- The engine stops with an error when `.plaintask/format` is above 1, or when the app's task folder is not the one `device.json` names.

### The decision table

This device's file, against the base:

- unchanged: the file equals the base text, or there is no file and the base has no text.
- new: there is a file, and the base has no text.
- changed: there is a file, and it differs from the base text.
- removed: there is no file, and the base has text.

The server copy, against the base:

- unchanged: the pull brought no version newer than the base.
- text: the pull brought a newer version with text.
- removed: the pull brought a newer version that removes the file.

One check comes first. When this device's file and the newer server version hold the same text, or neither has a file, that version becomes the base. Nothing is written or uploaded.

| This device | Server | Result |
| --- | --- | --- |
| unchanged | unchanged | Nothing. |
| unchanged | text | Write the server text. |
| unchanged | removed | Remove the file. |
| new | unchanged | Upload as version 1, or as `base + 1`. |
| new | text | Merge with no base. The first sync on a second device takes this row. |
| new | removed | Keep the file, and upload it on top of the removal. |
| changed | unchanged | Upload on top of the base. |
| changed | text | Merge with the base. |
| changed | removed | Keep the file, and upload it on top of the removal. |
| removed | unchanged | Upload a removal. |
| removed | text | Write the server text back. |
| removed | removed | The first check covers this row. |

After a write or a removal, the base becomes that server version.

### Merging a file both devices changed

The server's version becomes the base, and the merged text uploads on top of it when it differs from the server's.

- `.plaintask/format` keeps the higher number.
- Another `.plaintask/` file keeps this device's lines, drops the lines the server removed, and adds the lines it added.
- A task file merges task by task (`packages/core/src/merge.ts`). The server's text is the copy being updated: its lines outside tasks and its task order stay.

Each side's tasks match the base's tasks: by id, then by title in file order, then across files by move (below), then the leftovers between the same matched tasks, in file order, when both have the same number (a rename). A task with no id never takes a base task that has one by its title. The rename step skips moved tasks, and never pairs two different ids. Tasks new on both sides match each other by id, then by title. With no base, the two sides match each other only by id and title.

A task has two parts: its line without the claim and the id, and the lines under it.

| Base | This device | Server | Result | Conflict copy of |
| --- | --- | --- | --- | --- |
| no | yes | no | This device's task, with the lines under it, at the end of the file | none |
| no | no | yes | The server's task, where the server has it | none |
| no | yes | yes | The server's task | this device's text, when a part differs |
| yes | yes | yes | Per part: the side that changed it. When both changed it differently, the server's | this device's text, when both changed one part differently |
| yes | yes | no | Gone | this device's text, when this device changed it |
| yes | no | yes | Gone | the server's text, when the server changed it |
| yes | no | no | Gone | none |

- A task in the result takes the winning claim of its two copies (`docs/task-claims.md`), and the id either copy has; the server's wins when both differ. A claim never makes a conflict copy.
- When this device changed the lines outside tasks, its text goes to a conflict copy.

### Moves

A move runs over every task file that changed on either side: a synced `.md` file that is not a conflict copy.

- On one side, a task that matched nothing in its file's base by id or title has arrived. A base task the side no longer has in its file has left.
- A left task and an arrival in another file on the same side are one moved task, when they have the same id, or the same title and the base task has no id. Each left task pairs with one arrival at most, in path order, then file order.
- A base task both sides moved into one file is one task there: the merge matches the two arrivals by title.
- A base task both sides moved into two files stays where the server put it. It leaves this device's file, with the lines under it, and that file's text from before goes to a conflict copy named after this device. The device that uploads first keeps its move, because the other device's upload of the file the task left gets `409 stale`.

### Conflict copies

A conflict copy sits beside the file: `Inbox (<device> conflicted copy <YYYY-MM-DD>).md`, the Dropbox name of `docs/file-format.md` §4.4. A second copy of one file on one day takes ` 2`, then ` 3`, before the `)`. The characters of §4.3 in the device's name become `-`.

- A copy of this device's text takes this device's name.
- A copy of the server's text takes the name of the device that uploaded it, from `GET /v1/devices`, or `another device` when that name cannot be read.
- The engine writes each copy, then the merged file, and uploads them as other files.
