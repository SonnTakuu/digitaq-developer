# Card text conventions (board)

Rules for whoever writes board cards (PM and tools). The board renders the card
text shown to the Owner: "what to do" (`todo`), "what happens if not" (`ifNot`),
"what to look at" (`see.text`), the "how to" steps (`do` / `expect`) and "more"
(`more`).

1. **Anything the Owner must type, paste or enter goes in `` `inline code` ``**
   (single backticks): hostnames, bundle IDs, keys' names, commands, file paths,
   values to fill in. The board draws it as a small capsule; one tap copies the
   exact text and shows "Copied". Without backticks nothing is tappable, so do
   not leave a fill-in value as plain text.
2. **Web addresses are clickable.** A bare `https://…` is linked automatically;
   to give a page a name write `[Key page](https://…)`. Both open in a new
   window. Only http, https and mailto links are accepted.
3. Several lines of code or a command sequence: use a fenced block
   (three backticks). It gets a copy button for the whole block.
4. Keep each backtick span to one value; do not put explanations inside it,
   and do not wrap normal words or whole sentences in backticks.
5. The same rendering applies to Markdown in the explanation area and to PM
   chat messages.

## Upload cards (reply by sending files)

When the Owner must hand you a file (a key, a screenshot, a report), do not ask
him to paste it in chat. Issue a card whose reply is an upload:

```sh
nweb-pm card issue --ticket T-123 --kind unblock --todo "Upload the key file" --if-not "Build waits" \
  --try-none "Nothing to try" --mode upload --accept .p8 --max-files 1 --secret \
  --upload-label "APNs key (AuthKey_….p8)"
```

- `--mode upload` puts an upload button on the card (iPhone Safari / PWA and desktop). Sending
  the files is the reply: the card is answered and a `card_reply` item reaches your inbox,
  with `reply.files` = `[{n, id, name, size, secret}]`.
- `--accept .p8,.pem` limits the types (checked in the browser and again on the server);
  without it any type is taken. `--max-files N` is 1–10 (default 1); each file is at most 10 MiB.
- Fetch the original with `nweb-pm inbox file <seq> <n> --out PATH`.
- Plain files stay on the card; the Owner can open them from the card.
- `--secret` marks key files. The card, history, notifications and previews show only the
  file name, never the content. **`nweb-pm inbox ack <seq>` deletes the original from the
  database and the disk**; the ack output lists `deleted`, and `inbox show <seq>` / `inbox file`
  then read back `deleted: true` / not found. Take the file first, then ack. Unacked secret files stay until acked.
