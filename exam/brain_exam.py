"""Which model should be Alcom's brain? The same orders for each one, on a pretend PC, and a report at the end.

Double-click brain-exam.bat. The first time it downloads Qwen3-1.7B for ServeLLM (4 GB).
Qwen3.5 4B is the one your video transcriber already put in Ollama. Nothing on your PC is
touched by the orders: they run on exam/fake-pc.js. Close Alcom, Melvi and games first, or the speeds mean nothing.
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ALCOM, SERVE = HERE.parent, Path(os.environ.get("ALCOM_SERVELLM_DIR") or HERE.parent.parent / "servellm")
REPORT = HERE / "brain-report.md"
CPU = bool(os.environ.get("ALCOM_SERVELLM_CPU"))
PORT = 8137
SETS = os.environ.get("ORDERS", "orders.txt orders-fresh.txt orders-projects.txt orders-projects-fresh.txt").split()
BRAINS = json.loads(os.environ.get("BRAINS") or '[["servellm", "qwen3-1.7b"], ["servellm", "smollm2-1.7b"], ["ollama", "llama3.1:8b"], ["ollama", "qwen3.5:4b"]]')
NODE = shutil.which("node") or os.path.expandvars(r"%ProgramFiles%\nodejs\node.exe")
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def get(url, body=None, timeout=5):
    req = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, {"content-type": "application/json"})
    with web.open(req, timeout=timeout) as r:
        return json.loads(r.read())


def gpu_used():
    """MB of graphics memory in use right now, by everything."""
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=10).stdout
        return int(out.split()[0])
    except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
        return None


def say(text):
    print(text, flush=True)
    with open(REPORT, "a", encoding="utf-8") as f:
        f.write(text + "\n")


def quiet_ollama():
    try:
        for m in get("http://127.0.0.1:11434/api/ps").get("models", []):
            get("http://127.0.0.1:11434/api/generate", {"model": m["name"], "keep_alive": 0}, 20)
        time.sleep(2)
    except OSError:
        pass


def start_servellm(model):
    have = any((SERVE / "weights" / model).glob("*.safetensors"))
    if not have:
        print(f"Downloading {model}, once...", flush=True)
        subprocess.run([sys.executable, "download_model.py", model], cwd=SERVE, check=True)
    log = open(HERE / f"brain-{model}.log", "w", encoding="utf-8")
    p = subprocess.Popen([sys.executable, "serve.py", "--model", f"weights/{model}", "--port", str(PORT), "--lazy", "--max-seqs", "4", "--kv-cache-mb", "768",
                          *([] if CPU else ["--device", "cuda", "--dtype", "float16", "--cuda-graph"])], cwd=SERVE, stdout=log, stderr=log)
    try:
        for _ in range(300):
            if p.poll() is not None:
                raise RuntimeError(f"it stopped, see exam\\{Path(log.name).name}")
            try:
                get(f"http://127.0.0.1:{PORT}/health", timeout=2)
                break
            except OSError:
                time.sleep(0.3)
        get(f"http://127.0.0.1:{PORT}/api/generate", {}, 300)
    except Exception:
        p.kill()
        raise
    return p


def exam(kind, model):
    quiet_ollama()
    before, t = gpu_used(), time.time()
    url, p = "http://127.0.0.1:11434", None
    if kind == "servellm":
        url, p = f"http://127.0.0.1:{PORT}", start_servellm(model)
    else:
        get(url + "/api/generate", {"model": model, "keep_alive": "30m"}, 300)
    load, total, wrong = time.time() - t, {"orders": 0, "right": 0, "unsafe": 0, "errors": 0}, []
    times = []
    try:
        for name in SETS:
            out = subprocess.run([NODE, "exam/orders-exam.js", f"exam/{name}", "--brain"], cwd=ALCOM, capture_output=True, text=True, encoding="utf-8", errors="replace",
                                 env={**os.environ, "OLLAMA": url, "ALCOM_MODEL": model}, timeout=3600).stdout
            r = json.loads(next(x for x in out.splitlines() if x.startswith("RESULT "))[7:])
            for k in total:
                total[k] += r[k]
            times.append((r["median"], r["orders"]))
            wrong += [x for x in out.splitlines() if x.startswith("WRONG")]
            print(f"  {name}: {r['right']} of {r['orders']}", flush=True)
        used = gpu_used()
        if kind == "servellm":
            t = time.time()
            get(url + "/api/generate", {"keep_alive": 0}, 60)
            time.sleep(1)
            back = gpu_used()
    finally:
        if p:
            p.kill()
            p.wait()
    row = {"brain": f"{'ServeLLM' if kind == 'servellm' else 'Ollama'}, {model}", **total, "seconds": sum(m * n for m, n in times) / 1000 / max(1, total["orders"]), "load": load,
           "gb": None if None in (before, used) else (used - before) / 1024, "left": back if kind == "servellm" else None, "before": before}
    return row, wrong


def main():
    REPORT.write_text(f"# Which brain? {time.strftime('%d %B %Y, %H:%M')}\n\nThe model alone, without Alcom's own quick rules. In real life those rules catch most orders first.\n\n", encoding="utf-8")
    rows, notes = [], []
    if not os.environ.get("SKIP_TESTS"):
        print("ServeLLM's own tests first...", flush=True)
        out = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider"], cwd=SERVE, capture_output=True, text=True, encoding="utf-8", errors="replace").stdout
        tail = [x for x in out.splitlines() if x.startswith(("FAILED", "ERROR")) or " passed" in x or " failed" in x]
        notes += ["## ServeLLM's tests on this laptop\n", "```", *tail[-25:], "```\n"]
        print("  " + (tail[-1] if tail else "they didn't run"), flush=True)
    for kind, model in BRAINS:
        print(f"{model} on {kind}...", flush=True)
        try:
            row, wrong = exam(kind, model)
            rows.append(row)
            notes += [f"## {row['brain']}: what went wrong\n", "```", *[w[:260] for w in wrong], "```\n"]
        except Exception as e:                            # one brain that won't start must not end the exam
            print(f"  didn't work: {e}", flush=True)
            notes += [f"## {model} on {kind} didn't run\n", f"{type(e).__name__}: {e}\n"]
    print()
    say("| Brain | Right | Without a needed warning | Typical order | Graphics memory | Loading |\n|---|---|---|---|---|---|")
    for r in rows:
        say(f"| {r['brain']} | {r['right']} of {r['orders']} ({100 * r['right'] / max(1, r['orders']):.0f}%) | {r['unsafe']} | {r['seconds']:.1f} s | {'?' if r['gb'] is None else format(r['gb'], '.1f') + ' GB'} | {r['load']:.0f} s |")
    for r in rows:
        if r["left"] is not None:
            say(f"\n{r['brain']} asleep: {(r['left'] - r['before']) / 1024:.1f} GB still in use.")
    with open(REPORT, "a", encoding="utf-8") as f:
        f.write("\n" + "\n".join(notes))
    print(f"\nDone. The whole report is in {REPORT}\nTell Claude: done")


if __name__ == "__main__":
    main()
