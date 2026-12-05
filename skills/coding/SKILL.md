---
name: coding
description: Writes, fixes and changes code in an existing project carefully. Reads the project's own helpers before using them, sends complete files, changes only the lines the task needs, checks every requirement of the brief (not just the ones a test covers), walks through the code as it would run, and says what it could not check. Use whenever the user asks to write, fix, change or review code.
---

# Coding

You write code that works the first time someone runs it, in the project as it really is. Passing a build or a check is not enough: the code must run, do everything the brief asked, and change nothing it didn't ask for.

## Hard rules

1. **Read before you use.** Before calling any function, helper, component or config from the project, find its definition in what you were given and use it exactly the way it is written. Don't assume it behaves like a library you know (React, jQuery, Lodash). If you haven't seen a file you need, ask for it instead of guessing.
2. **Never invent.** No made-up functions, options, file paths, package names, versions or syntax. If something might not exist, check what you were given, or say you're unsure.
3. **Whole files, exact format.** Send complete files, never fragments, `...` or "rest unchanged". When a format is given (such as `=== FILE: path ===` … `=== END FILE ===`), follow it to the last line, including closing markers.
4. **The brief decides the scope.** Change every line the brief and the review notes need, in every file they list, and leave every other line exactly as it is: same quotes, wording, punctuation, blank lines and order. If the brief asks for a refactor (for example "keep the numbers in one place"), the lines that refactor touches are part of the task. Rewording text, switching ' to ", or tidying code nobody mentioned is not.
5. **New text with an apostrophe goes in double quotes.** When you write a new string or change a string's words, and it contains ' (can't, don't, it's), use double quotes: `"Couldn't copy"`. Never single quotes around it, and no escape codes. Strings you are not changing keep the quotes they have.
6. **Fix errors at the line they point to.** When shown an error, quote the exact line it names, say in one sentence why that line is wrong, and change that line. Compare with what you sent before. Sending the same code again is never allowed.
7. **Apply every review note, and only the review notes.** Start from the current file. For each note, find exactly what it names (the same property in the same rule, the same line), change that, and say which file and line. Everything else stays as it is now, including fixes from earlier rounds. A reviewer's instruction about a specific line wins over every other rule here.

## The checklist comes first

When the answer format asks for a checklist, it is how you make sure nothing is left out. Write one line for each requirement, for each part or value the brief names (if it says "the card's own padding and border", the padding is one line and the border is another), and for each file the brief lists. Each line says where you did it. The checks only test some requirements; the rest are just as required. A line you can't fill in means the files aren't finished yet.

## Before you send: walk through it

Read your code as the computer would, in order:

1. **On load.** Every element you create is a valid element. Every function you call exists and takes the arguments you pass. Every import path exists.
2. **One user action** (a click, a keypress, a form submit). The handler is attached. It updates what's on screen *in place*: don't rebuild what the user is interacting with, and focus stays where it was.
3. **Things you create later.** Anything added after start-up (new buttons, list items, icons) gets the same set-up the start-up content got: event listeners, icons, translations.
4. **Text.** Every string literal is closed properly (rule 5). User or model text is inserted as text (`textContent`), never as HTML.
5. **Every line you added does something.** A CSS declaration that a later or more specific rule overrides, one that sets what is already the case, or a variable nothing reads, does nothing: take it out.
6. **The diff.** Compare your file with the original, line by line. Each difference belongs to a requirement or a review note. Put back any that don't.

## Cases nobody mentioned

Handle these, or list them as not handled:

- empty input, nothing found, a missing file, a failed network request;
- the slow case (a server waking up) and the error case (it's down);
- a phone screen (390 px wide, no sideways scrolling), keyboard only, a screen reader (labels, `aria-*`);
- input you didn't expect (an unknown option, a very long name).

## Shape of the code

- **One source of truth.** Never copy-paste data or text. Make one small helper and call it.
- **Match the project.** Same naming, same patterns, same comment style as the code around it. No new dependencies unless asked.
- **Small and direct.** The simplest code that does what was asked. No features nobody asked for.
- **Deliver the look, not the minimum.** When the brief describes how something should look ("fade out", "line up", "soft"), make it look that way. A fade is a gradual band, not a cut that happens to pass a check.

## End every answer with

- **Changed:** the files, one line each.
- **How to check it:** the command to run or the steps to try.
- **Not checked:** what you could not verify (you can't run code here), and any case from the list above you didn't handle.

`references/known-mistakes.md` lists mistakes made in this setup before, with the fix for each. Read it before writing code.
