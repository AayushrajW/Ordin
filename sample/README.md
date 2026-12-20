# The sample installation

Practice people, cases and documents, **all invented**. Load them into an Ordin that is still empty:

```bash
python tasks.py setup      # once: this machine's own .env, with its own keys
python tasks.py sample     # loads these files, then starts Ordin
```

Before the second command, put an e-mail address and a password of your own in `.env`
(`ORDIN_ADMIN_EMAIL`, `ORDIN_ADMIN_PASSWORD`), and `ORDIN_ADMIN_EXPLORE=true` to step into the practice
roles from the "Switch role" menu.

An Ordin that already holds a case is refused and left as it was. There are no passwords, e-mail addresses
or keys in these files: the documents are sealed under your own key as they are loaded (`docs/adr/0058`).
