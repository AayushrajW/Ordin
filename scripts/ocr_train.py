"""Fine-tune Tesseract on the verified line crops, measure it, and install it (ADR 0046).

    python -m scripts.ocr_train train   --lang mar [--iterations 400]
    python -m scripts.ocr_train eval    --lang mar
    python -m scripts.ocr_train install --lang mar
    python -m scripts.ocr_train status

Runs in the `trainer` container (`tasks.py ocr-train` / `ocr-eval` / `ocr-install` /
`ocr-status`), which has no network. It uses only Tesseract's own training tools -
`lstmtraining`, `lstmeval`, `combine_tessdata` - and starts from the official float
("best") model pinned into the trainer image; no custom maths.

**What it trains on:** the stems in `ground-truth/held.txt`, which the worker rewrites
from the database on every tick - so a sample retired because its document was raised,
sealed or disposed is never trained on, even if a file were left behind. Sealed files
are opened with the master key into `ORDIN_OCR_TRAINING_WORK`, a tmpfs in compose, and
never written back in clear. Output is counts, model ids and error rates - never a line.

**Install is refused unless the fine-tuned model has a lower character error rate than
the stock one on the held-out lines.** The worker uses an installed model on its next
start and records it on every page (`model` = "... [eng+hin+mar ft:<id>]").
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(os.environ.get("ORDIN_OCR_TRAINING_ROOT", "/app/var/ocr-training"))
GT = ROOT / "ground-truth"
CANDIDATE = ROOT / "models" / "candidate"
ACTIVE = ROOT / "models" / "active"
WORK = Path(os.environ.get("ORDIN_OCR_TRAINING_WORK", "/tmp/ordin-train"))
STOCK = Path(os.environ.get("TESSDATA_PREFIX", "/usr/share/tesseract-ocr/5/tessdata"))
# Fine-tuning needs the float ("best") model: the packaged ones are integer ("fast"), which
# lstmtraining refuses to continue from. The result is converted back to an integer model,
# so it is compared with - and replaces - exactly the kind the worker reads with.
BEST = Path(os.environ.get("ORDIN_TESSDATA_BEST", "/opt/tessdata_best"))
HELD_OUT_SHARE = 10  # one line in ten is never trained on; it measures
SEALED = ".sealed"


# Tesseract's tools print a line per sample, and lstmeval, given lines its model cannot
# encode, retries them for ever: on 2026-12-18 it wrote 5 GB of the same error in a few
# minutes, and holding that output in memory killed the trainer. So output is never held
# whole - only the last lines are kept - and a run that floods or overruns is stopped.
MAX_OUTPUT_LINES = 200_000
TAIL_LINES = 50


def _run(args: list[str], timeout: float = 4 * 3600) -> subprocess.CompletedProcess:
    """Run a tool, keeping only the tail of its output (it can carry document text, so it is
    never echoed whole - invariant 12). Returns code -9 if it had to be stopped."""
    import collections
    import threading

    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            encoding="utf-8", errors="replace")
    tail: collections.deque[str] = collections.deque(maxlen=TAIL_LINES)
    stopped = {"why": None}
    timer = threading.Timer(timeout, lambda: (stopped.update(why="timeout"), proc.kill()))
    timer.start()
    try:
        for n, line in enumerate(proc.stdout, 1):
            tail.append(line)
            if n > MAX_OUTPUT_LINES:
                stopped["why"] = "output flood"
                proc.kill()
                break
        code = proc.wait()
    finally:
        timer.cancel()
    if stopped["why"]:
        tail.append(f"[stopped: {stopped['why']}]\n")
        code = -9
    return subprocess.CompletedProcess(args, code, "".join(tail), "")


def held_out(stem: str) -> bool:
    """Deterministic split by file name, so evaluation lines never drift into training."""
    return int(hashlib.sha256(stem.encode()).hexdigest(), 16) % HELD_OUT_SHARE == 0


def box_lines(text: str, width: int, height: int) -> str:
    """Tesseract's line-level box format for LSTM training: one WordStr line, then a tab line.

    The format Tesseract's own `generate_line_box` writes: the whole line's text against
    the whole image, so no character positions are invented."""
    return f"WordStr 0 0 {width} {height} 0 #{text}\n\t 0 0 {width} {height} 0\n"


def model_codepoints(traineddata: Path, workdir: Path) -> set[str]:
    """Every character the model's unicharset can produce (Tesseract's own file, read as data)."""
    prefix = workdir / "uc"
    _run(["combine_tessdata", "-u", str(traineddata), str(prefix)])
    sets = [p for p in workdir.glob("uc*unicharset")]
    chars: set[str] = set()
    for path in sets:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines()[1:]:
            token = line.split(" ", 1)[0]
            if token and token != "NULL":
                chars.update(token)
    return chars


def encodable(text: str, chars: set[str]) -> bool:
    """Whether every character of a line is one the model knows. A line it cannot encode
    teaches nothing, and in an evaluation list it sends lstmeval into an endless retry."""
    return bool(chars) and all(c.isspace() or c in chars for c in text)


def parse_cer(output: str) -> float | None:
    """lstmeval prints e.g. 'BCER eval=4.375, BWER eval=12.5'. Returns the CER as a fraction."""
    m = re.search(r"BCER eval=([0-9.]+)", output)
    return float(m.group(1)) / 100 if m else None


def _master():
    from infra.crypto import EnvironmentMasterKey

    return EnvironmentMasterKey.from_setting(os.environ.get("ORDIN_MASTER_KEY"))


def _read(base: Path, master) -> bytes | None:
    """A sample file, opened if sealed. None if absent."""
    sealed = base.parent / (base.name + SEALED)
    if sealed.exists():
        if master is None:
            raise SystemExit("the set is sealed and ORDIN_MASTER_KEY is not available to the trainer")
        from infra.crypto import unseal

        return unseal(sealed.read_bytes(), master)
    return base.read_bytes() if base.exists() else None


def _prepare(lang: str) -> tuple[Path, Path, int, int]:
    import fitz

    manifest = GT / "held.txt"
    if not manifest.exists():
        raise SystemExit("no training set: build one in the app (ocr.training_build) first")
    stems = [s for s in manifest.read_text(encoding="utf-8").split() if s]
    lines = WORK / lang / "lines"
    lines.mkdir(parents=True, exist_ok=True)
    master = _master()
    chars = model_codepoints(BEST / f"{lang}.traineddata", WORK / lang)
    train, evaluate = [], []
    unencodable = 0
    for stem in stems:
        png, gt = _read(GT / f"{stem}.png", master), _read(GT / f"{stem}.gt.txt", master)
        text = gt.decode("utf-8").strip() if gt else ""
        if png is None or not text:
            continue
        if not encodable(text, chars):
            unencodable += 1
            continue
        (lines / f"{stem}.png").write_bytes(png)
        pix = fitz.Pixmap(str(lines / f"{stem}.png"))
        (lines / f"{stem}.box").write_text(box_lines(text, pix.width, pix.height), encoding="utf-8", newline="\n")
        done = _run(["tesseract", str(lines / f"{stem}.png"), str(lines / stem), "--psm", "7", "-l", lang,
                     "lstm.train"])
        if done.returncode != 0 or not (lines / f"{stem}.lstmf").exists():
            continue
        (evaluate if held_out(stem) else train).append(str(lines / f"{stem}.lstmf"))
    # A small set may draw no held-out line by the hash; then the last one (by name) is
    # held out, so there is always something the model was not trained on to measure.
    if not evaluate and len(train) >= 5:
        evaluate.append(train.pop())
    if not train or not evaluate:
        raise SystemExit(f"too few {lang} lines to train and measure: {len(train)} train, {len(evaluate)} held "
                         f"out, {unencodable} in a script the {lang} model cannot write")
    train_list, eval_list = WORK / lang / "train.txt", WORK / lang / "eval.txt"
    train_list.write_text("\n".join(train) + "\n", encoding="utf-8", newline="\n")
    eval_list.write_text("\n".join(evaluate) + "\n", encoding="utf-8", newline="\n")
    return train_list, eval_list, len(train), len(evaluate)


def _cer(model: Path, eval_list: Path) -> float | None:
    run = _run(["lstmeval", "--model", str(model), "--eval_listfile", str(eval_list)])
    return parse_cer(run.stdout + run.stderr)


def train(lang: str, iterations: int) -> dict:
    best = BEST / f"{lang}.traineddata"
    if not best.exists():
        raise SystemExit(f"no float model at {best}: fine-tuning starts from tessdata_best (ADR 0046)")
    train_list, eval_list, n_train, n_eval = _prepare(lang)
    out = WORK / lang
    _run(["combine_tessdata", "-e", str(best), str(out / f"{lang}.lstm")]).check_returncode()
    run = _run(["lstmtraining", "--continue_from", str(out / f"{lang}.lstm"),
                "--traineddata", str(best), "--model_output", str(out / "ft"),
                "--train_listfile", str(train_list), "--eval_listfile", str(eval_list),
                "--max_iterations", str(iterations),
                # lstmtraining caches decoded line images up to this many MB, and the
                # default is 6000: inside the trainer's 3 GB cap it was killed (exit 137)
                # even at 20 iterations. 512 MB holds tens of thousands of line crops.
                "--max_image_MB", "512"])
    if run.returncode != 0:
        raise SystemExit(f"lstmtraining failed (exit {run.returncode})")
    CANDIDATE.mkdir(parents=True, exist_ok=True)
    model = CANDIDATE / f"{lang}.traineddata"
    # --convert_to_int: the integer form the packaged model has, so speed and the
    # comparison below are like for like.
    _run(["lstmtraining", "--stop_training", "--convert_to_int", "--continue_from", str(out / "ft_checkpoint"),
          "--traineddata", str(best), "--model_output", str(model)]).check_returncode()
    result = {"trained": lang, "lines_trained": n_train, "lines_held_out": n_eval, "iterations": iterations,
              "cer_stock": _cer(STOCK / f"{lang}.traineddata", eval_list), "cer_fine_tuned": _cer(model, eval_list),
              "id": hashlib.sha256(model.read_bytes()).hexdigest()[:12]}
    (CANDIDATE / f"{lang}.json").write_text(json.dumps(result), encoding="utf-8")
    print(json.dumps(result))
    return result


def evaluate(lang: str) -> dict:
    model = CANDIDATE / f"{lang}.traineddata"
    if not model.exists():
        raise SystemExit("nothing trained yet: run `train` first")
    _, eval_list, _, n_eval = _prepare(lang)
    result = {"lang": lang, "held_out_lines": n_eval,
              "cer_stock": _cer(STOCK / f"{lang}.traineddata", eval_list), "cer_fine_tuned": _cer(model, eval_list),
              "id": hashlib.sha256(model.read_bytes()).hexdigest()[:12]}
    print(json.dumps(result))
    return result


def install(lang: str) -> None:
    result = evaluate(lang)
    stock, tuned = result["cer_stock"], result["cer_fine_tuned"]
    if stock is None or tuned is None or not tuned < stock:
        raise SystemExit(f"not installed: fine-tuned CER {tuned} is not below stock CER {stock}")
    ACTIVE.mkdir(parents=True, exist_ok=True)
    # The worker reads every language from one directory, so the stock models come too.
    for name in os.listdir(STOCK):
        if name.endswith(".traineddata") and name != f"{lang}.traineddata":
            shutil.copy(STOCK / name, ACTIVE / name)
    if (STOCK / "configs").is_dir():
        shutil.copytree(STOCK / "configs", ACTIVE / "configs", dirs_exist_ok=True)
    shutil.copy(CANDIDATE / f"{lang}.traineddata", ACTIVE / f"{lang}.traineddata")
    (ACTIVE / "MODEL").write_text(json.dumps({"fine_tuned": lang, **result}), encoding="utf-8")
    print(json.dumps({"installed": lang, "id": result["id"], "restart": "the worker uses it on its next start"}))


def status() -> None:
    manifest = GT / "held.txt"
    held = len(manifest.read_text(encoding="utf-8").split()) if manifest.exists() else 0
    active = json.loads((ACTIVE / "MODEL").read_text(encoding="utf-8")) if (ACTIVE / "MODEL").exists() else None
    print(json.dumps({"lines_in_set": held, "installed": active}))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="ocr_train")
    p.add_argument("command", choices=["train", "eval", "install", "status"])
    # The float models pinned in the trainer image (scripts/fetch_tessdata_best.py).
    p.add_argument("--lang", default="mar", choices=["mar", "hin"])
    p.add_argument("--iterations", type=int, default=400)
    a = p.parse_args(argv)
    if a.command == "train":
        train(a.lang, a.iterations)
    elif a.command == "eval":
        evaluate(a.lang)
    elif a.command == "install":
        install(a.lang)
    else:
        status()
    return 0


if __name__ == "__main__":
    sys.exit(main())
