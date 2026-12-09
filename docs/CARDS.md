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
   window. A long bare address is shown shortened (domain, `…`, last path segment); the click
   still opens the full address. Text inside `` `backticks` `` is never shortened and copies whole. Only http, https and mailto links are accepted.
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

## A picture per item (yes-no) or per option (choice)

When he has to judge several pictures one by one, give each line its own picture instead of
putting them all in "what to look at": upload each with `nweb-pm file put PATH` (PNG / JPEG / WebP)
and end the line with `::FILEID`.

```sh
nweb-pm card issue … --mode yesno --item "视频离线：下载键放右上角::yes::cf_…" --item "深色模式：纯黑底::cf_…"
nweb-pm card issue … --mode choice --option "a::转圈::最省地方::cf_…" --option "b::进度条::能看到第几张::rec::cf_…"
```

- `card revise` takes the same flags. Lines without `::FILEID` and cards without any picture look and answer as before.
- The card shows each picture on the left of its line; tapping it opens the viewer with that line's
  answer under the picture (paging the viewer moves the card to the same line).
- Yes-no cards with pictures: every item has its own input bar (type, or hold to record). One button
  sends: all yes and nothing said = `ok: true`; any no or any note = `ok: false` with `text` listing
  every line. Either way `reply.picks` has every item and `reply.notes` = `{<item key>: {text, voice}}`
  for the items he wrote or recorded on; `voice.n` is the attachment number:
  `nweb-pm inbox file <seq> <n> --out PATH` fetches the recording.

## Plan cards from the prototype designer (T-156)

The designer's 「提交」 issues these itself (kind `proto`, yes-no, one before|after picture per changed
tier, kit ids and acceptance items under "more"); nobody writes them by hand. The same card can be answered
on the board or in the designer: once every item has a yes/no the plan is decided and written back into the
design document (`decisions`, with the decision pack). Read it with `nweb-pm adv doc plan --adv <conversation>`.

## Held cards (the Owner wrote instead of tapping)

When the Owner sends text or voice in a card's window, the card is not decided: it becomes
`held` ("replied, PM is handling it"), leaves "waiting for you", and a `card_hold` item reaches
your inbox with his words and the option he tagged (`label`: fix / stuck / lack / hold / neither,
default fix). More messages on the same card are added to the hold. Read his words, then settle it:

```sh
nweb-pm card settle C-042 --pass                          # his words mean pass: same as if he had tapped it
nweb-pm card settle C-042 --pass --choice B               # choice card: the option he named
nweb-pm card settle C-042 --pass --pick 1=yes --pick 2=no # yes-no card: every line
nweb-pm card settle C-042 --reject                        # needs changes etc.: his words become the reply
```

The card and the ticket then show "PM recorded it as … from your words" with his original words.
Only the PM token can settle; the Owner cannot answer a held card. Issuing a new card on the
ticket, closing or dropping the ticket withdraws a held card like a pending one.
