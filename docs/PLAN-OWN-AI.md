# Ordin's own AI, on Ordin's own server

Asked for by the builder on 2026-12-20: take a capable open model, adapt and train it for
Ordin, and run everything on a server used only for this project. Not started. This changes
two rules in CLAUDE.md ("any LLM" under *Not in this build at all*, and the four containers);
they are amended in the ADR that begins phase 1.

## What it is for

- Summaries of a document and a case in plain words, beside the quoted ones, never instead.
- Questions in ordinary language about a case the person may open, and about the law library.
- Explaining an English document in Hindi or Marathi.

## Rules that do not change

- It sees only what the person asking could open: the same query gates, before the model.
- Every sentence it writes points to the passage it came from; one that cannot is dropped.
- Always marked as a draft by AI. It never confirms a value, decides access, completeness,
  guilt or which law applies. Document text is data and never an instruction to it.
- Ordin works fully with the model switched off.
- The model's machine has no route to the internet.

## Model (to be chosen by test, not by reputation)

| Candidate | Licence | Note |
|---|---|---|
| Sarvam-30B | Apache 2.0 (its model card) | Made for Indian languages, Hindi and Marathi listed. 32B parameters, 2.4B active. Needs its own vLLM build for now |
| Gemma 4 | Apache 2.0 (to confirm on its card) | Several sizes |

No source found gives a reliable Marathi comparison, so both are run on our own specimens:
facts kept, facts invented, quotes correct, Hindi and Marathi quality, speed.

### Measured on this PC, 2026-12-24

Sarvam 30B, Q4_K_M (19.6 GB, six files, fingerprints checked) with llama.cpp b13685 (CPU build),
on the i5-10210U with 16 GB of RAM, Ordin's containers running, 4 threads. The model is larger
than the memory, so part of it is read from the disk as it runs.

| | English summary | Marathi summary |
|---|---|---|
| Loading | 125 s | 111 s |
| Reading the prompt (~196 tokens) | 73 s | 57 s |
| Writing | 0.29 tokens/s | 0.29 tokens/s |
| One short answer, start to finish | about 12.5 min | about 12 min |

- **English:** three sentences, mostly right. One mistake: it called 4471 the scooter's number,
  where the text says the last four digits. It then kept writing past the answer.
- **Marathi:** it repeated the complaint and began a list instead of a summary. The prompt used a
  guessed chat format, which may explain both of these. The model's own format has not been checked.

**Verdict:** it runs on this PC, but at roughly 12 minutes for a three-sentence answer it is not
usable for officers here. It belongs on a server with a GPU. A small model is only for testing on
this PC. Nothing is built on it yet; every output would still be a draft (invariant 9).

## Training

- Facts are looked up for each question, not trained in. A model trained on cases can repeat
  one case to somebody on another, and a sealed or disposed record cannot be taken out of it.
- Trained on: synthetic police documents, the Gazette's law text, questions with checked
  answers, and refusals. A small adapter (LoRA), so the base model stays replaceable.
- Never on live cases. A department may later choose to add officers' corrections, under the
  rules of ADR 0046. The trained model goes in only if it beats the untrained one.

## Phases

1. The AI layer: provider interface, gates, citations, refusals, screens, attack tests. Runs
   with a stand-in, so it costs nothing.
2. Rent a GPU by the hour, compare the models, train the adapter.
3. The server: private network, TLS, encrypted disks, backups elsewhere, and the gaps in
   `docs/SECURITY-CHECKLIST.md` closed. PyMuPDF replaced or licensed first (`docs/LICENSING.md`).
4. Pilot with specimen cases, then with a department's approval.
