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

### Measured again, 2026-12-25: Docker shut, the model's own prompt format, smaller packings

The first test used a guessed prompt format and ran beside Docker, which can hold 10 GB. This one
used the template stored in the model file, with an empty thinking block prefilled so it answers
directly, and Docker Desktop stopped. The smaller files were repacked locally from the same download
(`llama-quantize --allow-requantize`), so they lose a little more than a fresh packing would.

| Packing | File | One summary, start to finish | Writing speed |
|---|---|---|---|
| Q2_K | 12.2 GB | 76 s English, 50 s Marathi | about 5 tokens/s |
| Q3_K_S | 14.3 GB | 66 s English, 71 s Marathi | about 4 tokens/s |
| Q4_K_M (original) | 19.6 GB | 195 s English, 163 s Marathi | about 1.7 tokens/s |
| Q4_K_M, Docker running (first test) | 19.6 GB | about 12 min | 0.29 tokens/s |

- **Docker's share of the memory was the main cause of the first test's slowness.** With it shut,
  the original is about 5 times faster; packed small enough to sit in memory, about 15 times faster.
- **All three sizes keep the facts, with the same slip.** Each calls 4471 the scooter's number,
  where the text says only its last four digits. The Marathi answers are real Marathi. The 14.3 GB
  version's third sentence reads as though the thief noted the number. The original left out that
  the man stole the phone, saying only that he came into the shop.
- **None of them stops by itself:** they repeat the answer or add an unrequested list. The model's
  end-of-turn token is not marked as one (llama.cpp warns of this), so the end has to be set by hand.
  That is a setting, not a quality problem.
- **This PC cannot run Ordin and the model at once comfortably:** 16 GB is not enough for both. For
  trying things here, Q2_K with Docker shut is usable, at about a minute an answer. For officers,
  a GPU server is still the plan.

### Scored on Ordin's practice documents, 2026-12-25

Seven documents from `fixtures/corpus`, each with an answer file of its facts: English, Hindi and
Marathi complaints, witness statements and a seizure memo. The model was asked for a two-sentence
summary and the facts as JSON; each fact is right only if it matches the document's own words.
Docker was shut.

- **Ending its answers.** The model does not end its turn after answering: it writes `---` and
  repeats itself. Declaring its end-of-turn token (26) to llama.cpp did not change that. **Stopping at
  `\n---` does:** every answer ended cleanly after the fix.
- **Facts:**

| Packing | English (10 facts) | Hindi and Marathi (10 facts) | Per document |
|---|---|---|---|
| Q2_K, 12.2 GB | 9 | 4 | about 30 s |
| Q3_K_S, 14.3 GB | **10** | 4 | about 33 s |
| Q3_K_S, told to keep the document's script | - | **9** | about 37 s |

- **What went wrong.** Without the instruction, Devanagari names came back in English letters
  ("Meera Joshi" for मीरा जोशी), and twice a year was garbled ("2526", "226"). One village name was
  changed (वरुणगाव to "Varunagar"). With the instruction, Q3_K_S copied names and addresses in
  Devanagari; one Marathi name still came back in English letters. Q2_K followed the instruction but
  its formatting broke.
- **Verdict:** Q3_K_S, told to keep the script, is the one to build on, at about half a minute per
  short document on this PC with Docker shut. **A wrong year in a seizure memo is exactly why every
  value it gives stays a draft until an officer confirms it** (invariant 9). Seven short documents
  are not a measurement of accuracy; a larger test set comes before anything is built on it.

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
