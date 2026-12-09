# Plaintask task folder format, version 1

This is the specification of how Plaintask stores tasks on disk. Every Plaintask app on every platform reads and writes this format. Today the desktop app implements `Inbox.md`, `Tasks.md` (section 6) and `Trash.md` (section 7): open and done tasks, the fields `when`, `due`, `repeat`, `done`, `from` and `deleted`, tags, ids on a move, and the Inbox, Today, Upcoming, Anytime and Trash views over those three files. It shows `when:someday` tasks in Anytime, as it has no Someday view yet. The rest is the format the apps grow into.

The words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119. A **reader** is any app that reads the folder. A **writer** is any app that changes it.

## 1. Principles

1. The folder is the only source of truth. Everything a person cares about is in plain files in the folder, readable without Plaintask. Anything else an app keeps MUST be rebuildable from the folder.
2. A writer MUST keep every byte it does not mean to change: lines, keys, tokens and files it does not understand stay exactly as they are.
3. No file in the folder holds an absolute path. Every path is relative to the root.
4. Sync copies files. Pro sync, iCloud, Dropbox and git all move the same files. There is no operation log and no server-side model of tasks.

## 2. Terms

| Term | Meaning |
| --- | --- |
| Root | The folder the person picked. |
| Path | A file or folder's location relative to the root, segments joined by `/`, with no leading `/`. Example: `Work/Q1 launch.md`. |
| Hidden | A file or folder whose name starts with `.`. |
| Area | A folder directly in the root that is not hidden. |
| Project | A project file (section 4). |
| List | Inbox or a project: a file whose tasks the app shows. |

## 3. Text encoding

Every file this format defines:

- MUST be UTF-8. A reader MUST refuse to change a file that is not valid UTF-8, and SHOULD say so.
- MAY start with a byte order mark. A writer MUST keep it.
- MAY end lines with LF or CRLF, mixed. A writer MUST keep each line's ending, and MUST end a line it adds with the first line ending the file already uses (LF in a file that has none).
- MAY lack a final line ending. A writer that appends a line MUST first end the last line.

A writer MUST replace a file in one step (write a temporary file beside it, then rename it over the old one), so that another program never sees half a file.

## 4. Folder layout

```
Tasks/                      root
  .plaintask/               app files every device shares (section 9)
    format
    order
    ignore
  Inbox.md                  Inbox (section 6)
  Tasks.md                  tasks in no project that have left the Inbox (section 6.1)
  Trash.md                  Trash (section 7)
  Work/                     area "Work"
    Q1 launch.md            project in area Work
    Clients/
      Acme.md               project in area Work
  Errands.md                project with no area
```

### 4.1 Classifying a path

A reader classifies each path under the root by the first rule that matches:

1. A hidden file or folder, and everything under a hidden folder, is not read. `.plaintask/` is read only as section 9 defines.
2. A path listed in `.plaintask/ignore`, and everything under a listed folder, is not read.
3. A file whose name does not end in `.md` (compared case-insensitively) is not read.
4. A conflict copy (section 4.4) is not a list. A reader SHOULD show it as a warning that offers to merge it into its original.
5. `Inbox.md` in the root is Inbox. `Tasks.md` in the root is the list of tasks in no project. `Trash.md` in the root is Trash. The three names are compared case-insensitively.
6. Any other `.md` file is a project.

### 4.2 Areas

- An area's name is its folder's name.
- An empty area folder is an empty area.
- A project directly in the root has no area.
- A project at any depth under an area folder belongs to that area. Folders below the area only group files; a reader SHOULD show them in the project's subtitle (for `Work/Clients/Acme.md`, "Clients/"). Format 1 has no nested areas.
- Format 1 stores no area details other than its name and its place in `.plaintask/order`.

### 4.3 File and folder names

- `Inbox.md` and `Trash.md` are the same English names on every device, whatever language the app shows.
- A project's name is its `title` front matter key (section 5.1), or else its filename without `.md`.
- A writer that makes a file or folder from a name MUST replace each of `/ \ : * ? " < > |` and each control character with `-`, and MUST remove spaces and dots at the end of the name. If that changes the name, it MUST write the full name in `title`.
- A writer MUST NOT create a file whose name differs from an existing file's only in letter case.

### 4.4 Conflict copies

A file is a conflict copy when its name matches one of these patterns and the original it names exists in the same folder:

| Sync tool | Name of the copy | Original |
| --- | --- | --- |
| Dropbox | `<base> (<anything>conflicted copy<anything>).md` | `<base>.md` |
| iCloud Drive | `<base> <n>.md`, where `<n>` is a number 2 or higher | `<base>.md` |
| Google Drive | `<base> (<n>).md` | `<base>.md` |
| Syncthing | `<base>.sync-conflict-<date>-<time>-<device>.md` | `<base>.md` |

The match is a guess: `Phase 2.md` next to `Phase.md` matches. A reader MUST let the person keep such a file as a project, by listing it in `.plaintask/ignore` under a `!keep` line (section 9.3).

### 4.5 Merging a conflict copy

Section 4.4 names a copy and says a reader should offer to merge it. It does not say what the merge writes. A merge does this:

- It appends each task line of the copy that is not already a byte-identical line of the original. The line's bytes are compared without the line ending. The lines that belong to that task (section 5.6) go with it. A task line the original already has is not appended, and neither are the lines that belong to it: they stay in the copy.
- It appends those lines under the same heading the copy had them under (`#` through `######`), after the original's own lines of that section, so the original's order does not change. A heading the original lacks is added at the end of the file, in the order the copy has those headings, with a blank line before it.
- It adds no id. A merge is not an edit of a task (section 5.7).
- It then moves the copy to `.plaintask/conflicts/<name> <timestamp>.md` and does not delete it. `<name>` is the copy's filename without `.md`. `<timestamp>` is UTC `YYYY-MM-DDTHHMMSSZ` with the colons removed. The moved file keeps the copy's bytes.

A reader warns only when the original is in the same folder. The original's name matches case-insensitively. iCloud's `<n>` is an integer 2 or higher with no leading zero. Google Drive's `<n>` is an integer 1 or higher with no leading zero. Syncthing's `<date>`, `<time>` and `<device>` are eight digits, six digits and letters or digits. A `!keep` line matches the copy's name exactly.

## 5. Lists

Inbox, Trash and every project share one structure: optional front matter, then a body.

### 5.1 Front matter

Front matter is a first line of `---` up to and including the next line of `---` (trailing whitespace allowed on both). A first `---` with no closing line is not front matter; it is a horizontal rule, and the lines after it are body. A byte order mark before the first `---` is allowed.

Front matter is YAML. A reader reads only the keys below, and only when the value is a plain scalar on the key's own line. A writer that changes a key MUST change only that key's line, or add one line before the closing `---`, and MUST keep every other line. A writer that adds the first key to a file with no front matter MUST add both `---` lines.

Project keys:

| Key | Value | Missing means |
| --- | --- | --- |
| `title` | Text | The filename without `.md` |
| `deadline` | Date (section 5.4) | No deadline |
| `status` | `active`, `someday`, `done` or `cancelled` | `active` |

A finished project keeps its place and gets `status: done`. Inbox and Trash have no keys in format 1; a reader ignores their front matter and a writer keeps it.

### 5.2 Body

The body is every line after the front matter. A reader skips these blocks, and a writer never changes lines inside them:

- A fenced code block: a line of 0–3 spaces then three or more `` ` `` (with no `` ` `` after them on the line) or three or more `~`, up to a line of 0–3 spaces then at least as many of the same character and only whitespace after them.
- An HTML comment: a line of 0–3 spaces then `<!--`, up to the first line that contains `-->` and is not a task line. A comment that opens and closes on one line hides only that line.

A block with no closing line hides nothing: the lines after its opening line are read as usual.

Other lines:

- A task line (section 5.3) starts a task.
- A line that starts with a space or tab, directly below a task or below a line that belongs to it, belongs to that task (section 5.6). A blank line belongs to the task only if the next line that is not blank is indented.
- A `##` heading starts a section of a project. A reader MAY show sections; it shows tasks in file order either way.
- Any other line (headings, paragraphs, other list items) is text the reader does not show and a writer keeps.

Task order is line order. A writer reorders tasks by moving their lines, together with the lines that belong to them.

### 5.3 Task line

```
task-line = "- [" mark "] " content
mark      = " " | "x" | "X"
content   = token *( whitespace token )
token     = field | tag | id | word
```

- The `-` is the first character on the line (after a byte order mark on line 1). `*` and `+` bullets are not tasks. An indented task line is a checklist item (section 5.6).
- `mark` is a space for an open task and `x` or `X` for a closed one. A writer that ticks a task MUST write `x` and change only that character.
- `content` splits on runs of spaces and tabs. Each token is a field (5.4), a tag (5.5), an id (5.7) or a word, checked in that order.
- The **title** is the words, in order, joined by single spaces. A line whose title is empty is not a task.

A reader reads fields, tags and an id anywhere in `content`. A writer adds a new field after the last token that is not an id, so the id stays last, and changes an existing field in place. Renaming a task changes its words and its tags to match the typed text: a tag the text leaves out is removed, a tag it keeps stays where it is, and a new tag is added. A field the typed text names replaces that field, or is added when the line has none; a later copy of the same key in the typed text is dropped. A field the typed text does not name stays, and so do the id, the box and the tick.

### 5.4 Fields

```
field  = key ":" value
key    = one of the keys in the table below
value  = 1*( any character except space and tab )
       | '"' *( any character except '"' and '\' | '\"' | '\\' ) '"'
```

- Only the keys in the table are fields. Any other `word:word` token (`http://example.com`, `ratio:3`, `10:30`) is a word in the title. A key a later format adds therefore reads as title text in a format 1 reader, and is kept.
- The Lists column names the files in which a key is a field. A key listed for "All" is a field in every file. A key listed for "Trash" is a field only in `Trash.md`, and in any other file a token with that key is a word in the title: `from:amazon` is a field in `Trash.md` and a word in `Inbox.md`.
- A token whose key is in the table but whose value does not parse as that key's type is a word, not a field.
- A task has at most one of each field. If a key appears twice, the first is the field and the rest are words.
- A writer MUST quote a value that contains a space, tab or `"`, and MAY quote any value.

Value types:

| Type | Form | Example |
| --- | --- | --- |
| Date | `YYYY-MM-DD` | `2026-12-01` |
| Date-time | `YYYY-MM-DDTHH:MM`, 24-hour, no time zone | `2026-11-24T18:00` |
| Claim | `agent@millis.counter/expires` (docs/task-claims.md) | `ada@1733680000000.0/1733680900000` |
| Path | A path (section 2) | `"Work/Q1 launch.md"` |
| Repeat rule | `daily`, `weekly`, `monthly`, `yearly`, or `<n>d`, `<n>w`, `<n>m`, `<n>y` for every n days, weeks, months or years, on a fixed schedule; or `after-<n>d`, `after-<n>w`, `after-<n>m`, `after-<n>y` for n days, weeks, months or years after the task is completed. A fixed-schedule rule on weeks, months or years may name the days it lands on after `@` (section 5.9). Any rule may end on a date or after a number of times, after `/` (section 5.10) | `2w`, `after-10d`, `weekly@mon,thu`, `daily/5x` |

Dates and date-times are local to the person wherever they are: `when:2026-11-24T18:00` is 6pm in the device's current time zone. A writer writes the current date in the device's time zone.

Field registry:

| Key | Type | Meaning | Lists |
| --- | --- | --- | --- |
| `when` | Date, date-time, or `someday` | The day the person plans to do the task, or that it is for some day | All |
| `due` | Date | The day the task must be done by | All |
| `repeat` | Repeat rule | How often the task comes back (section 5.8) | All |
| `done` | Date | The day it was completed | All |
| `cancelled` | Date | The day it was cancelled | All |
| `from` | Path | The list it was deleted from | Trash |
| `deleted` | Date | The day it was deleted | Trash |
| `claimed` | Claim | Who holds the task, the hybrid clock that orders that hold, and the unix millisecond the lease ends. A claim whose `expires` is not after the reader's now is no claim: the task is open. One task has one claim (section 5.4). Ordering and the lease are in docs/task-claims.md | All |

### 5.5 Tags

```
tag = "#" 1*( letter | digit | "_" | "-" | "/" )
```

- `letter` and `digit` are any Unicode letter or number. A tag has at least one letter, so `#1` is a word.
- Tags compare case-insensitively; a reader shows a tag as written.
- `/` in a tag groups tags (`#work/calls`). Format 1 gives the grouping no other meaning.

### 5.6 Checklist items and notes

Lines that belong to a task (section 5.2):

- An indented line that would be a task line without its indent is a **checklist item**. Its mark is open or closed as in 5.3. It has no fields, tags or id: those tokens are words in its title. Deeper indents are checklist items of the same task.
- Any other line that belongs to the task is part of its **notes**.

A writer that moves or deletes a task MUST move or delete every line that belongs to it.

### 5.7 Ids

```
id = "^" 1*( lowercase-letter | digit | "-" )
```

- An id is only an id as the last token on the line. Elsewhere, `^abc` is a word.
- This is the Markdown block-reference syntax, so other editors can link to a task.
- A writer adds an id only when it needs to track the task: when it moves the task to another file, when it writes a repeating task's next copy, when it claims the task, or when it edits a task during a sync conflict. A writer MUST NOT add ids to tasks it does not otherwise change.
- A writer makes a new id of 6 characters from `a`–`z` and `0`–`9`, unique within the root. A reader MUST accept any id that matches the grammar.
- If two tasks in the root have the same id, a writer MUST give the one in the file written later a new id.

A task with no id is named by its title and the number of tasks with the same title above it in the same file. That name survives ticking the task and adding fields, because neither changes the title.

### 5.8 Task state

| State | Line |
| --- | --- |
| Open | mark is a space |
| Done | mark is `x` or `X`, and the task has no `cancelled` |
| Cancelled | mark is `x` or `X`, and the task has `cancelled` |
| Deleted | the task is in `Trash.md` |

- A writer that completes a task MUST write `x` and add `done:<today>`.
- A writer that cancels a task MUST write `x` and add `cancelled:<today>`.
- A writer that reopens a task MUST write a space and remove `done` and `cancelled`.
- A closed task with neither `done` nor `cancelled` is done on an unknown date. An open task with `done` or `cancelled` is open; a reader ignores the field and a writer keeps it.

A writer that completes a task with `repeat`:

1. removes `repeat` from that line and completes it;
2. writes a new open task directly after that task's lines, with the same title, tags, checklist items (all open) and notes, and the same `repeat`. A rule with an end (section 5.10) may change the new task's `repeat`, or leave steps 2 and 3 out;
3. gives the new task an id (section 5.7) and sets its `when` and `due`. Below, the old `when` counts only when it is a date or date-time, not `someday`, and "the next date" of a date on a fixed schedule is that date plus the fewest whole intervals, at least one, that put it after the completion date.
   - Fixed-schedule rule (`weekly`, `2w`) with no `@`: the new `when` is the next date of the old `when`, or the completion date plus one interval if there is no old `when`. The new `due` is the next date of the old `due`.
   - `after-` rule: the new `when` is the completion date plus one interval. The new `due` is the old `due` moved by as many days as `when` moved, or the new `when` if there is no old `when`.
   - Rule with `@`: section 5.9.
   - The new task has a `due` only if the old one had. A `when:someday` is replaced.

A `when` with a time keeps its time. Only the open copy carries `repeat`, so editing it edits the series. Adding a month to a day the target month lacks gives that month's last day (2026-01-31 plus `monthly` is 2026-02-28), and each interval is added to the old date, not to the date one interval before (2026-01-31 plus two months is 2026-03-31).

### 5.9 Repeat rules with named days

A fixed-schedule rule may name the days it lands on, after `@`:

| Rule | Meaning |
| --- | --- |
| `weekly@mon,wed,fri` | Every week, on Monday, Wednesday and Friday |
| `2w@tue` | Every 2 weeks, on Tuesday |
| `monthly@1,15` | Every month, on the 1st and the 15th |
| `monthly@last` | Every month, on its last day |
| `3m@2tue` | Every 3 months, on the second Tuesday |
| `monthly@lastfri` | Every month, on the last Friday |
| `yearly@may-25` | Every year, on 25 May |
| `yearly@may-lastmon` | Every year, on the last Monday of May |

```
named-rule  = interval "@" days
interval    = "weekly" | "monthly" | "yearly" | count ( "w" | "m" | "y" )
days        = week-days        ; with a week interval
            | month-days       ; with a month interval
            | month "-" month-day   ; with a year interval
week-days   = weekday *( "," weekday )
month-days  = month-day *( "," month-day )
month-day   = "1"–"31" | "last" | ( "1" | "2" | "3" | "4" | "last" ) weekday
weekday     = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun"
month       = "jan" | "feb" | "mar" | "apr" | "may" | "jun" | "jul" | "aug" | "sep" | "oct" | "nov" | "dec"
```

Day intervals and `after-` rules take no `@`. Names are lowercase. A day named twice counts once. A day number past a month's end is that month's last day: `monthly@31` lands on 30 April and 28 February.

**Periods.** A period is a week, Monday to Sunday on every device, a calendar month or a calendar year, by the rule's unit. A rule's periods start at an anchor period and repeat every n-th period after it. A rule's candidate days are its named days in each of its periods.

**Completing.** In section 5.8 step 3, a rule with `@`:

- sets the new `when` to the first candidate day after both the completion date and the old `when` day, with the anchor period holding the old `when` day. With no old `when` day, the anchor period holds the completion date and the new `when` is the first candidate day after it. The new `when` keeps the old one's time.
- moves the new `due` by as many days as `when` moved. With no old `when` day, the new `due` is the first candidate day after both the completion date and the old `due`, with the anchor period holding the old `due`.

**Setting.** A writer that gives an open task a rule with `@` while its `when` day is not one of the rule's candidate days moves that `when` to the first candidate day on or after it, with the anchor period holding it, and moves `due` by as many days. A task with no `when` day keeps none.

Ticked on Tue 1 Dec 2026:

| Old `when` | Rule | New `when` |
| --- | --- | --- |
| Mon 30 Nov | `weekly@mon,thu` | Thu 3 Dec |
| Thu 3 Dec | `weekly@mon,thu` | Mon 7 Dec |
| Mon 16 Nov | `2w@mon` | Mon 14 Dec |
| none | `monthly@1` | Fri 1 Jan 2027 |
| Fri 27 Nov | `monthly@lastfri` | Fri 25 Dec |
| none | `yearly@may-lastmon` | Mon 31 May 2027 |

A reader that predates this section reads a rule with `@` as title words and keeps it (section 5.4). It does not write a next copy.

### 5.10 Repeat rules with an end

Any repeat rule may end, after `/`:

| Rule | Meaning |
| --- | --- |
| `weekly/until-2027-06-30` | Every week, with no copy planned after 30 June 2027 |
| `weekly@mon,thu/until-2027-06-30` | Every week, on Monday and Thursday, with no copy planned after 30 June 2027 |
| `daily/5x` | Every day, 5 times: this task and 4 more |
| `after-10d/3x` | 10 days after it is completed, 3 times: this task and 2 more |

```
ended-rule = rule "/" end       ; rule is any rule of sections 5.4 and 5.9
end        = "until-" date      ; date is a Date (section 5.4)
           | times "x"
times      = a whole number, 1 or more, with no leading zero
```

A rule has at most one end. `until` and `x` are lowercase. A rule with no `/` never ends.

**Times.** `<n>x` is how many times the task is still to be done, the task that carries the rule included. Only the open copy carries the rule (section 5.8), so each new copy carries one fewer: `5x`, `4x`, `3x`, `2x`, `1x`.

**Completing.** In section 5.8, a writer that completes a task whose rule has an end works out the new `when` as for the same rule with no end. Then:

- `until-<date>`: if the day of the new `when` is after the date, the rule has ended. Otherwise the new task carries the same rule.
- `<n>x`: if n is 1, the rule has ended. Otherwise the new task carries the rule with n − 1 in place of n.

When the rule has ended, the writer does step 1 only: it completes the task, removes `repeat`, and writes no new task and no id.

The end date is compared with the new `when` only, not with `due` or the completion date. The end date itself is in: a copy planned for that day is written. A task whose own `when` is after the end date is the last one.

**Setting.** An end moves no date. A rule with `@` and an end moves `when` and `due` as section 5.9 says.

Ticked on Tue 1 Dec 2026:

| Old `when` | Rule | Written |
| --- | --- | --- |
| Tue 1 Dec | `daily/3x` | A copy with `when` Wed 2 Dec and `repeat:daily/2x` |
| Tue 1 Dec | `daily/1x` | No copy |
| Mon 30 Nov | `weekly/until-2026-12-07` | A copy with `when` Mon 7 Dec and the same `repeat` |
| Mon 30 Nov | `weekly/until-2026-12-06` | No copy |
| none | `after-10d/until-2026-12-10` | No copy: it would be planned for Fri 11 Dec |

A reader that predates this section reads a rule with `/` as title words and keeps it (section 5.4). It does not write a next copy.

## 6. Inbox

`Inbox.md` holds tasks the person has captured and not yet planned or filed. It follows section 5. A root with no `Inbox.md` has an empty Inbox; a reader MUST NOT create the file until a writer adds a task to it.

The Inbox view is `Inbox.md` line for line: every open task in the file shows in Inbox, whatever its fields say, and in no other view.

### 6.1 Tasks.md

`Tasks.md` holds tasks that have left the Inbox and are in no project. It follows section 5. A root with no `Tasks.md` has none; a reader MUST NOT create the file until a writer puts a task in it.

- A writer that takes a task out of the Inbox and does not put it in a project moves its lines to the end of `Tasks.md`, and adds an id if it has none (section 5.7). Planning an Inbox task for today is such a move: the writer also sets `when` to the current date. Giving an Inbox task a `when` of any day is such a move too. Giving it only a `due` is not: the task stays in `Inbox.md`.
- A writer that moves a task between two files writes the file that gains the task first, so that a failure between the two writes leaves the task in both files and never in neither.

## 7. Trash

`Trash.md` holds deleted tasks. It follows section 5.

- A writer that deletes a task moves its lines to the end of `Trash.md`, adds `from:<path of its list>` and `deleted:<today>`, and adds an id if it has none.
- If the task's title holds a word that `Trash.md` reads as `from` or `deleted`, such as `from:amazon`, the writer writes its own field just before that word instead of after the last token, so its field comes first and is the field (section 5.4) and the word stays in the title.
- A writer that restores a task moves its lines to the end of its `from` list, or to Inbox if that list is gone, and removes `from` and `deleted`.
- Emptying Trash removes every task in `Trash.md` and the lines that belong to them, and keeps every other line.

## 8. Views

Views are computed. None has a file of its own except Inbox and Trash.

| View | Shows |
| --- | --- |
| Inbox | Open tasks in `Inbox.md` |
| Today | Open tasks in any list except Inbox and Trash whose `when` is a date or date-time on or before today, or whose `due` is on or before today |
| Upcoming | Open tasks in any list except Inbox and Trash whose `when` is after today |
| Anytime | Open tasks in `Tasks.md`, and in projects with `status: active`, that have no `when` |
| Someday | Open tasks in any list except Inbox and Trash with `when:someday`, and open tasks in projects with `status: someday` that have no `when` |
| Completed | Closed tasks in any list except Trash, grouped by `done` or `cancelled` date |
| Trash | Tasks in `Trash.md`, grouped by `deleted` date |

A task is never in both Inbox and another view: `Inbox.md` holds exactly what Inbox shows, and moving a task from Inbox to Today moves its lines to `Tasks.md` and sets its `when` to the current date (section 6.1). A task that is due or overdue shows in Today whatever its `when` says. A reader MAY then leave it out of Upcoming and Someday.

A project with `status: done` or `cancelled` shows its open tasks only in its own list.

## 9. `.plaintask/`

Holds the app files that every device shares. Every file in it is UTF-8 text, one entry per line, with `#` lines and blank lines ignored. A reader keeps files in it that it does not know.

Per-device state (caches, window state, the folder choice) MUST NOT be written in the root. It belongs in the app's own data folder.

### 9.1 `format`

One line: the format version, a whole number. A root with no `.plaintask/format` is format 1.

- A version is raised only by a change that would make an older writer damage the folder. Adding a field, a front matter key, a view or an optional file does not raise it.
- A reader that finds a version higher than its own MUST open the folder read-only and say why.
- A writer MUST NOT lower the version.

### 9.2 `order`

The sidebar order of areas and projects: one path per line. An area is written as its folder path ending in `/` (`Work/`). A project is written as its file path.

- Entries for root-level projects and areas order the top of the sidebar. Entries under an area order that area's projects.
- Things not listed sort after the listed ones, alphabetically by name, case-insensitively.
- A reader ignores a line that names nothing. A writer SHOULD remove such lines when it next writes the file.

### 9.3 `ignore`

Paths that are not lists: one path per line. A path names a file, or a folder and everything under it. Format 1 has no patterns or wildcards.

A line `!keep <path>` marks a file that looks like a conflict copy (section 4.4) as a project.

## 10. Conformance

A format 1 reader:

- classifies paths as section 4.1 says;
- reads front matter, task lines, fields, tags, ids, checklist items and notes as section 5 says;
- refuses to write a file that is not UTF-8 and a folder whose version is higher than its own.

A format 1 writer, in addition:

- changes only the bytes an edit needs (sections 3, 5.1, 5.3);
- keeps every line, token, key and file it does not understand;
- replaces files in one step (section 3).

A reader MAY implement only some features (Inbox only, say). It MUST still keep what it does not implement when it writes.
