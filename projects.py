"""What Alcom can do with the other projects, except the ones that bring their own orders (see skills.js).

He sends one JSON line and reads one back. Each project stays its own program: this file only starts it,
asks it something, reads what it wrote down, or runs its tests. The spoken names are in alcom.json.
"""
import csv
import difflib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
SEAS = Path(os.environ.get("ALCOM_SEAS") or HERE.parent)
NAMES = json.loads((HERE / "alcom.json").read_text(encoding="utf-8"))["names"]["project"]
WIN = os.name == "nt"
QUIET, CONSOLE = 0x08000000, 0x10          # no window at all / a black window of its own

SMALL = {"chess-engine", "compressor", "mini-git", "miniredis", "myshell", "tinyhttp"}
# the programs with a window or a page: (file to start, "quiet" or "console")
APPS = {
    "page-reader": ("run.bat", "quiet"), "video-transcriber": ("app.bat", "quiet"), "push-button": ("PUSH.bat", "quiet"), "algo-engine": ("Algo Engine.bat", "console"),
    "magic-box": ("run.bat", "console"), "streaming-mate": ("run.bat", "console"), "abyssal-system": ("game/run.bat", "console"), "launcher": ("run.bat", "quiet"),
    "claude-usage-widget": ("usage_widget.pyw", "quiet"), "keeper": ("run.bat", "quiet"), "autopilot": ("run.bat", "quiet"), "undo-button": ("run.bat", "quiet"),
    "project-memory": ("run.bat", "quiet"), "explain-back": ("run.bat", "quiet"), "night-shift": ("run.bat", "quiet"), "quests": ("run.bat", "quiet"),
}
# the ones without a window: how to show them off. (what to type, page to open once it's up)
DEMOS = {
    "raftkv": ("{python} demo.py", ""), "servellm": ("{python} serve.py --model weights/smollm2", ""), "livedocs": ("npm start", "http://localhost:3000"),
    "chess-engine": ("{python} -m chessengine play", ""), "miniredis": ("{python} -m miniredis", ""), "tinyhttp": ("{python} examples/app.py 8001", "http://127.0.0.1:8001"),
    "terminal-dive": ("{python} dive.py", ""), "repopilot": ("run_agent_bench.bat", ""), "smartsignal": ("", "results/replay.html"),
}
PORTS = {"streaming-mate": 7777, "magic-box": 4477, "servellm": 8000, "livedocs": 3000, "chess-engine": 8000, "tinyhttp": 8001, "miniredis": 6379}


class Cant(Exception):
    """Something he should hear about, in words you'd say."""


# ---------- which project? ----------
def find(said):
    said = re.sub(r"\s+", " ", str(said or "").lower()).strip(" .")
    if said in NAMES:
        return said
    for key, n in NAMES.items():
        if any(re.fullmatch(p, said) for p in n["say"]) or said == n["title"].lower():
            return key
    flat = lambda s: re.sub(r"[^a-z0-9]|^the ", "", s.lower())
    near = max(NAMES, key=lambda k: max(difflib.SequenceMatcher(None, flat(said), flat(x)).ratio() for x in (k, NAMES[k]["title"])))
    if said and max(difflib.SequenceMatcher(None, flat(said), flat(x)).ratio() for x in (near, NAMES[near]["title"])) >= 0.75:
        return near
    raise Cant(f"I don't know a project called {said}." if said else "Which project?")


def folder(key):
    p = SEAS / "small-projects" / key if key in SMALL else SEAS / key
    if not p.is_dir():
        raise Cant(f"I can't find the folder of {title(key)}.")
    return p


def title(key):
    return NAMES[key]["title"] if key in NAMES else key.replace("-", " ")


def cap(s):
    return s[:1].upper() + s[1:]


def some(names, most=8):
    names = [title(n) for n in names]
    more = len(names) - most
    names = names[:most] + ([f"{more} more"] if more > 0 else [])
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def many(n, one):
    return f"{n} {one}{'' if n == 1 else 's'}"


def day(t, now=None):
    now = now or time.time()
    days = (datetime.fromtimestamp(now).date() - datetime.fromtimestamp(t).date()).days
    return "today" if days <= 0 else "yesterday" if days == 1 else f"on {datetime.fromtimestamp(t):%A}" if days < 7 else f"on {datetime.fromtimestamp(t).day} {datetime.fromtimestamp(t):%B}"


def clock(t):
    d = datetime.fromtimestamp(t)
    return f"{d.hour % 12 or 12}{f':{d.minute:02}' if d.minute else ''} {'am' if d.hour < 12 else 'pm'}"


# ---------- starting things ----------
def launch(what, cwd, how="quiet"):
    """what: a list of words, or one line for a console window that stays open. Outlives this program."""
    if os.environ.get("ALCOM_DRY"):                       # the tests: write down what would start
        with open(os.environ["ALCOM_DRY"], "a", encoding="utf-8") as f:
            f.write(json.dumps([what, str(cwd), how]) + "\n")
        return
    if not WIN:
        raise Cant("I can only start programs on Windows.")
    if how == "console":
        # cmd /k keeps the window open afterwards, so an error can be read
        subprocess.Popen(what if isinstance(what, list) else f'cmd /k "{what}"', cwd=cwd, creationflags=CONSOLE, close_fds=True)
    else:
        subprocess.Popen(what, cwd=cwd, creationflags=QUIET, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def show(target):
    """A web page or a file, in whatever opens it normally."""
    if os.environ.get("ALCOM_DRY"):
        return launch(["show", str(target)], SEAS)
    if WIN and not str(target).startswith("http"):
        os.startfile(target)
    else:
        webbrowser.open(str(target))


def is_up(port):
    try:
        with socket.create_connection(("127.0.0.1", port), 0.4):
            return True
    except OSError:
        return False


def wait_up(port, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if is_up(port):
            return True
        time.sleep(0.3)
    return False


def pythons(key):
    """Every Python that could run this project, the best guess first."""
    d, user = folder(key), Path(os.environ.get("USERPROFILE") or Path.home())
    homes = [user / "anaconda3", user / "miniconda3", Path(os.environ.get("ProgramData") or "/none") / "anaconda3", Path(os.environ.get("LOCALAPPDATA") or "/none") / "anaconda3"]
    env = [h / "envs/servellm/python.exe" for h in [user / ".conda", *homes]]
    mine = Path(sys.executable).with_name("python.exe") if WIN else Path(sys.executable)
    return [p for p in [d / ".venv/Scripts/python.exe", *env, mine, *(h / "python.exe" for h in homes)] if p.is_file()]


def python_with(key, module=""):
    for p in pythons(key):
        # looks if they are installed without loading them: loading torch takes ten seconds
        look = f"import sys, importlib.util as u; sys.exit(not all(u.find_spec(m) for m in {module.split()!r}))"
        if not module or subprocess.run([str(p), "-c", look], capture_output=True, creationflags=QUIET if WIN else 0).returncode == 0:
            return str(p)
    return ""


def editor():
    for p in (r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe", r"%ProgramFiles%\Microsoft VS Code\Code.exe"):
        if Path(os.path.expandvars(p)).is_file():
            return os.path.expandvars(p)
    return ""


def open_code(key):
    d, code = folder(key), editor()
    if code or os.environ.get("ALCOM_DRY"):
        launch([code or "code", str(d)], d)
    else:
        show(d)
    return f"Here's the code of {title(key)}."


def open_app(key):
    d, (file, how) = folder(key), APPS[key]
    if key in PORTS and is_up(PORTS[key]):
        show(f"http://localhost:{PORTS[key]}")
        return f"{cap(title(key))} is running already. Here's its page."
    path = d / file
    if not path.is_file():
        raise Cant(f"{cap(title(key))} has no {path.name}, so I can't start it.")
    if path.suffix == ".pyw":
        pyw = Path(sys.executable).with_name("pythonw.exe")
        launch([str(pyw if pyw.is_file() else sys.executable), str(path)], path.parent)
    else:
        launch(["cmd", "/c", path.name], path.parent, how)
    return f"Opening {title(key)}."


def open_project(a):
    key, how = find(a.get("name")), str(a.get("how") or "open").lower()
    if key == "alcom-mate" or re.search(r"code|folder|work|continue|back", how):
        return {"say": open_code(key), "proof": "yes"}
    if key in APPS:
        return {"say": open_app(key)}
    return show_project(a) if how != "open" and key in DEMOS else {"say": open_code(key), "proof": "yes"}


def show_project(a):
    key = find(a.get("name"))
    if key in APPS:
        return {"say": open_app(key)}
    if key == "myshell":
        raise Cant("MyShell needs Linux, so I can't run it on Windows.")
    if key not in DEMOS:
        return {"say": f"{cap(title(key))} has no demo. " + open_code(key)}
    if key == "repopilot" and not a.get("sure"):
        return {"ask": "RepoPilot's benchmark takes one to two hours and needs the graphics card, so I'll be slow meanwhile. Start it?", "again": {"name": key}}
    d, (line, page) = folder(key), DEMOS[key]
    if not line:
        if not (d / page).is_file():
            raise Cant(f"{cap(title(key))} has no replay to show yet.")
        show(d / page)
        return {"say": f"Here's {title(key)}.", "proof": "yes"}
    if key in PORTS and is_up(PORTS[key]):
        if key == "servellm":
            return {"say": "ServeLLM is up already. Ask it something."} if servellm_up((8000,)) else cant(f"Something else is using ServeLLM's port, {PORTS[key]}.")
        if key == "miniredis":
            return {"say": "MiniRedis is running already."}
        show(page or f"http://127.0.0.1:{PORTS[key]}")
        return {"say": f"Something is running on {title(key)}'s address already. Here it is."}
    if "{python}" in line:
        py = python_with(key, "torch uvicorn" if key == "servellm" else "")
        if not py:
            raise Cant(f"I couldn't find a Python that can run {title(key)}.")
        line = line.replace("{python}", f'"{py}"')
    launch(line, d, "console")
    if page:
        if not os.environ.get("ALCOM_DRY") and not wait_up(PORTS[key], 12):
            return {"ok": False, "say": f"I started {title(key)}, but its page isn't up yet. Look at the black window."}
        show(page)
    return {"say": {"servellm": "Starting ServeLLM. Give it half a minute, then say: ask ServeLLM something.", "repopilot": "The benchmark is running. It writes its results into the RepoPilot folder."}.get(key, f"Here's {title(key)}.")}


def cant(text):
    raise Cant(text)


def project_on_github(a):
    key = find(a.get("name"))
    try:
        text = (folder(key) / ".git/config").read_text(encoding="utf-8")
    except OSError:
        raise Cant(f"{cap(title(key))} isn't on GitHub yet. Open the push button to put it there.") from None
    m = re.search(r"github\.com[:/]([\w.-]+)/([\w.-]+?)(?:\.git)?\s*$", text, re.M)
    if not m:
        raise Cant(f"{cap(title(key))} has no GitHub address yet.")
    show(f"https://github.com/{m[1]}/{m[2]}")
    return {"say": f"Here's {title(key)} on GitHub.", "proof": "yes"}


# ---------- tests ----------
def result(text):
    """'1 failed, 58 passed, 68 skipped in 81s' as something you can listen to."""
    n = {w: int(c) for c, w in re.findall(r"(\d+) (passed|failed|errors?)", text)}
    bad = n.get("failed", 0) + n.get("error", 0) + n.get("errors", 0)
    return f"{bad} of {bad + n.get('passed', 0)} tests {'fails' if bad == 1 else 'fail'}" if bad else f"all {n['passed']} tests pass" if n.get("passed") else text


def run_tests(key, limit=900):
    d = folder(key)
    try:
        npm = "test" in json.loads((d / "package.json").read_text(encoding="utf-8")).get("scripts", {})
    except (OSError, ValueError):
        npm = False
    if key == "alcom-mate":
        words = [node(), "exam/logic-test.js"]
    elif npm:
        words = ["cmd", "/c", "npm", "test"] if WIN else ["npm", "test"]
    else:
        py = python_with(key, "pytest")
        if not py:
            return f"I couldn't test {title(key)}, there's no Python with pytest."
        words = [py, "-m", "pytest", "-q", "-p", "no:cacheprovider"]
    # the graphics card stays free for his own brain
    env = {**os.environ, "CUDA_VISIBLE_DEVICES": "-1", "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"}
    p = subprocess.Popen(words, cwd=d, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", env=env, creationflags=QUIET if WIN else 0)
    try:
        out = p.communicate(timeout=limit)[0]
    except subprocess.TimeoutExpired:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True) if WIN else p.kill()
        return f"I stopped {title(key)}'s tests after {limit // 60} minutes."
    name = cap(title(key))
    if npm or key == "alcom-mate":
        m = re.search(r"(\d+) of (\d+) passed", out) or None
        ok, bad = re.search(r"^\S* ?pass (\d+)", out, re.M), re.search(r"^\S* ?fail (\d+)", out, re.M)
        if p.returncode == 0:
            return f"{name}: all {m[2] if m else ok[1]} tests pass." if m or ok else f"{name}: the tests pass."
        return f"{name}: {bad[1]} tests fail." if bad else f"{name}: the tests fail."
    tail = next((x for x in reversed(out.splitlines()) if re.search(r"\d+ (passed|failed|error)", x)), "")
    missing = re.search(r"No module named '?([\w.]+)", out)
    if p.returncode == 5:
        return f"{name} has no tests."
    if missing and "failed" not in tail:
        return f"I couldn't test {title(key)}, it needs {missing[1]}."
    return f"{name}: {result(tail)}." if tail else f"{name}'s tests didn't start."


def tell_later(text):
    """Alcom looks at this file every few seconds and says what is new in it."""
    d = SEAS / "autopilot/data"
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / "say.json.projects"
    tmp.write_text(json.dumps({"at": int(time.time() * 1000), "text": text}, ensure_ascii=False), encoding="utf-8")
    for _ in range(10):
        try:
            return os.replace(tmp, d / "say.json")
        except PermissionError:                           # he is reading it right now
            time.sleep(0.1)


def test_project(a):
    key = find(a.get("name"))
    folder(key)
    launch([str(Path(sys.executable)), "-I", str(HERE / "projects.py"), "--test", key], HERE)
    return {"say": f"Running {title(key)}'s tests. I'll tell you when they're done."}


def check_projects(a):
    file = SEAS / "autopilot/data/projects.json"
    try:
        rows, when = json.loads(file.read_text(encoding="utf-8")), file.stat().st_mtime
    except (OSError, ValueError):
        raise Cant("Autopilot hasn't checked your projects yet. It does that every night.") from None
    said = f"{'Last night' if day(when) == 'yesterday' and datetime.fromtimestamp(when).hour >= 18 else cap(day(when))} at {clock(when)}"
    if a.get("name"):
        key = find(a["name"])
        r = rows.get(key)
        up = " It's running right now." if key in PORTS and is_up(PORTS[key]) and (key != "servellm" or servellm_up((8000,))) else ""
        if not r:
            return {"say": f"Autopilot hasn't checked {title(key)} yet." + up}
        state, text = r["tests"]
        tests = {"ok": f"{result(text)}", "broken": result(text), "none": "it has no tests autopilot can run"}.get(state, f"the tests couldn't run, {text}")
        git = r["github"].replace("has no Git repo of its own", "it isn't on GitHub yet") or "everything is on GitHub"
        return {"say": f"{said}, {title(key)}: {tests}, and {git}.{up}"}
    left = [n for n, r in rows.items() if r.get("github")]
    if a.get("what") and "test" not in str(a["what"]):
        return {"say": f"{said}, {many(len(left), 'project')} {'was' if len(left) == 1 else 'were'} not fully on GitHub: {some(left)}." if left else "Everything is on GitHub."}
    ok, bad, stuck = ([n for n, r in rows.items() if r["tests"][0] == s] for s in ("ok", "broken", "can't run"))
    return {"say": f"{said}, {len(ok)} projects passed their tests. " + (f"{len(bad)} had failing tests: {some(bad)}. " if bad else "Nothing was broken. ") + (f"{cap(some(stuck))} couldn't run. " if stuck else "") + (f"{len(left)} aren't fully on GitHub." if left else "")}


# ---------- autopilot ----------
def autopilot():
    d = SEAS / "autopilot"
    if not (d / "do.py").is_file():
        raise Cant("Autopilot isn't there.")
    sys.path.insert(0, str(d))
    return d


def do(*words):
    d = autopilot()
    p = subprocess.run([sys.executable, "do.py", *words], cwd=d, capture_output=True, text=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL, env={**os.environ, "PYTHONIOENCODING": "utf-8"}, creationflags=QUIET if WIN else 0)
    text = (p.stdout.strip().splitlines() or ["it didn't answer"])[-1]
    if p.returncode:
        raise Cant(f"Autopilot had a problem: {text[:160]}")
    return text


def what_needs_me(a):
    autopilot()
    import needs
    import store
    import win
    todo = needs.collect(store.config(), win.processes())
    return {"say": "Nothing needs you." if not todo else f"{many(len(todo), 'thing')} {'needs' if len(todo) == 1 else 'need'} you: " + ". ".join(x["text"] for x in todo[:3]) + "." + (" The rest is in autopilot." if len(todo) > 3 else "")}


def why_slow(a):
    autopilot()
    import doctor
    import store
    return {"say": doctor.look(store.config())}


def sort_files(a):
    if a.get("back"):
        if not a.get("sure"):
            return {"ask": "You sure? I'd put the files from the last sort back where they were.", "again": {"back": "yes"}}
        return {"say": do("undo")}
    text = do("job", "sort")
    return {"say": text + (" Say undo the sort if you want them back." if re.search(r"Sorted [1-9]", text) else "")}


def newest_video():
    autopilot()
    import store
    found = []
    for root in store.config().get("recordings", []):
        root = store.place(root)
        for p in root.iterdir() if root.is_dir() else ():
            if p.suffix.lower() in (".mp4", ".mkv", ".mov") and p.is_file() and time.time() - p.stat().st_mtime > 20:
                found.append((bool(re.search(r"final|upload", p.stem, re.I)), p.stat().st_mtime, p))
    return max(found)[2] if found else None                # a finished video beats a raw recording


def make_upload_kit(a):
    v = newest_video()
    if not v:
        raise Cant("I can't find any video in your videos folder.")
    do("kit", str(v))
    return {"say": f"I'll make a kit for {v.stem}. It starts when the graphics card is free, and shows up in autopilot when it's done."}


# ---------- videos ----------
def transcripts():
    """[(name, folder)], the newest first."""
    out = SEAS / "video-transcriber/output"
    rows = [d for d in out.iterdir() if d.is_dir() and list(d.glob("*.txt"))] if out.is_dir() else []
    when = lambda d: max(f.stat().st_mtime for f in d.glob("*.txt"))
    return sorted(rows, key=when, reverse=True)


def my_videos(a):
    rows = transcripts()
    if not rows:
        raise Cant("The transcriber hasn't done any video yet.")
    if a.get("find"):
        words = [w for w in re.findall(r"[a-z0-9']+", str(a["find"]).lower()) if w not in ("the", "a", "an", "my", "that", "it")] or [str(a["find"]).lower()]
        for d in rows:
            spots = []
            for f in d.glob("*.txt"):
                for at, line in re.findall(r"^\[([\d:]+)\] (.+)$", f.read_text(encoding="utf-8", errors="replace"), re.M):
                    if all(re.search(rf"\b{re.escape(w.rstrip('s'))}", line.lower()) for w in words):
                        spots.append(at)
            if spots:
                return {"say": f"In {d.name}, at " + ", ".join(spots[:4]) + (f", and {len(spots) - 4} more times." if len(spots) > 4 else ".")}
        return {"ok": False, "say": f"I didn't find {a['find']} in your videos."}
    d = rows[0]
    page = next(iter(d.glob("*summary.md")), None)
    text = page.read_text(encoding="utf-8", errors="replace") if page else ""
    m = re.search(r"## Summary\s+(.+?)(?:\n\s*\n|\Z)", text, re.S)
    if not m:
        return {"ok": False, "say": f"{d.name} has no summary yet. Run it again in the transcriber."}
    said = re.split(r"(?<=[.!?])\s+", " ".join(m[1].split()))
    return {"say": f"{d.name}. " + " ".join(said[:2])}


# ---------- page reader ----------
def read_aloud(a):
    d, exe = folder("page-reader"), HERE / "node_modules/electron/dist/electron.exe"
    if not exe.is_file() and not os.environ.get("ALCOM_DRY"):
        raise Cant("I can't find the engine the Page Reader runs on.")
    if "copied" in str(a.get("what", "")):
        launch([str(exe), str(d), "--read-clipboard"], d)
        return {"say": "Reading what you copied."}
    url = page_address()
    if not url:
        raise Cant("I couldn't see the address of that page. Copy its link and say: read what I copied.")
    launch([str(exe), str(d), f"--read={url}"], d)
    return {"say": "Opening it in the Page Reader."}


def page_address():
    """The address in the front Chrome or Edge window. Windows' own accessibility service reads it, nothing is pressed or copied."""
    if os.environ.get("ALCOM_PAGE"):
        said = os.environ["ALCOM_PAGE"]
    elif WIN:
        try:
            p = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(HERE / "page-address.ps1")], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=15, creationflags=QUIET, stdin=subprocess.DEVNULL)
        except subprocess.TimeoutExpired:
            return ""
        said = (p.stdout.strip().splitlines() or [""])[-1]
    else:
        return ""
    said = said.strip()
    if re.match(r"(?!https?:)[a-z-]+:", said, re.I) and not re.match(r"[\w.-]+:\d+(/|$)", said):
        return ""                                          # chrome://settings, file: and so on
    url = said if re.match(r"https?://", said, re.I) else "https://" + said
    return url if re.fullmatch(r"https?://[^\s/?#]+\.[^\s/?#]{2,}(?:[/?#]\S*)?", url, re.I) else ""


# ---------- Melvi ----------
MOVES = [("laugh", "laugh"), ("gasp", "gasp"), ("hype", "hype"), ("bite|chomp", "chomp"), ("roast", "roast"), ("wake|sleep", "sleep"), ("hide|show (?:up|you|him)|come back", "hide"),
         ("love", "love"), ("sad|cry", "sad"), ("circle|swim|orbit", "orbit")]


def melvi(a):
    if not is_up(PORTS["streaming-mate"]):
        raise Cant("Melvi isn't running. Say open Melvi first.")
    kind, text = ("say", a.get("say")) if a.get("say") else ("ask", a.get("ask")) if a.get("ask") else ("", "")
    if kind:
        fetch(f"http://127.0.0.1:7777/api/{kind}?" + urllib.parse.urlencode({"text": str(text)[:300]}))
        return {"say": "Told him." if kind == "say" else "Asked him.", "proof": "yes"}
    wish = str(a.get("do") or "wake").lower()
    move = next((m for p, m in MOVES if re.search(p, wish)), "")
    if not move:
        raise Cant(f"Melvi doesn't know how to {wish}.")
    fetch(f"http://127.0.0.1:7777/api/react/{move}")
    return {"say": "Okay.", "proof": "yes"}


def fetch(url, body=None, timeout=20):
    """This laptop only: every address in this file is 127.0.0.1."""
    req = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, {"content-type": "application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return {"error": "broken", **json.loads(e.read())}
        except ValueError:
            return {"error": f"HTTP {e.code}"}


# ---------- numbers ----------
def claude_left(a, now=None):
    now = now or time.time()
    try:
        limits = json.loads((SEAS / "claude-usage-widget/state.json").read_text(encoding="utf-8"))["limits"]
    except (OSError, ValueError, KeyError):
        raise Cant("The usage meter hasn't written anything down yet.") from None
    said, seen = [], 0
    for key, name in (("five_hour", "five-hour limit"), ("seven_day", "weekly limit")):
        x = limits.get(key)
        if not x:
            continue
        seen = max(seen, x.get("seen") or 0)
        end = x.get("resets_at") or 0
        said.append(f"your {name} has reset since then" if end and end < now else f"you'd used {x['pct']:g}% of your {name}" + (f", which resets {when_next(end, now)}" if end else ""))
    if not said:
        raise Cant("The usage meter hasn't seen your limits yet.")
    return {"say": f"When Claude Code last reported, {day(seen, now)} at {clock(seen)}, " + ", and ".join(said) + "."}


def when_next(t, now):
    days = (datetime.fromtimestamp(t).date() - datetime.fromtimestamp(now).date()).days
    return ("" if days <= 0 else "tomorrow " if days == 1 else f"{datetime.fromtimestamp(t):%A} ") + f"at {clock(t)}"


def strategy_report(a):
    d = folder("algo-engine")
    if "news" in str(a.get("what", "")):
        rows = table(d / "signals/news.csv")
        if not rows:
            raise Cant("There are no news scores yet.")
        last = max(r["known_at"][:10] for r in rows)
        new = sorted((r for r in rows if r["known_at"][:10] == last), key=lambda r: float(r["score"]))
        tell = lambda r: f"{r['stock']} at {'plus' if float(r['score']) >= 0 else 'minus'} {abs(float(r['score'])):.2f}"
        return {"say": f"News scores from {day(datetime.fromisoformat(last).timestamp())}, from minus one to plus one. Best: {tell(new[-1])}. Worst: {tell(new[0])}. The news AI is {'approved' if approved(d, 'news') else 'still on probation, so no trade uses it'}."}
    rows = [r for r in table(d / "lab/attempts.csv") if not r["strategy"].startswith("example_")] or table(d / "lab/attempts.csv")
    if not rows:
        raise Cant("You haven't tested a strategy on real prices yet.")
    r = max(rows, key=lambda r: r["time"])
    mine, hold = float(r["yearly_pct"]), float(r["same_stocks_pct"])
    return {"say": f"{cap(day(datetime.fromisoformat(r['time']).timestamp()))} you tested {r['strategy'].replace('_', ' ')}, with pretend money: {mine:.1f}% a year over {r['trades']} trades. Just holding the same stocks made {hold:.1f}%, so it {'did better' if mine > hold else 'did worse'} than doing nothing."}


def table(file):
    try:
        with open(file, encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f))
    except OSError:
        return []


def approved(d, ai):
    try:
        return bool(re.search(rf"^\s+{ai}:\s*approved", (d / "config.yaml").read_text(encoding="utf-8"), re.M))
    except OSError:
        return False


# ---------- Magic Box ----------
BOX = "http://127.0.0.1:4477/api/"
ME = ("daksh", "me")                                       # your line under [family] in magic-box/address-book.txt


def node():
    return shutil.which("node") or os.path.expandvars(r"%ProgramFiles%\nodejs\node.exe")


def write_mail(a):
    if not is_up(PORTS["magic-box"]):
        d = folder("magic-box")
        launch([node(), "server.js"], d)
        if not wait_up(PORTS["magic-box"], 8):
            raise Cant("Magic Box didn't start. Say open Magic Box, and look at its window.")
    if a.get("sure"):
        r = fetch(BOX + "send", {k: a.get(k, "") for k in ("me", "to_id", "subject", "body")})
        if r.get("error"):
            raise Cant(f"Magic Box couldn't save it: {r['error']}.")
        return {"say": "Sent." if r.get("sent") else "Saved in Magic Box's outbox. It's still in test mode, so nobody got a mail.", "proof": "yes"}
    me = next((f["id"] for f in fetch(BOX + "hello").get("family", []) if f["id"] in ME), "")
    if not me:                                             # it would sign your mail as the first one in the list: Papa
        raise Cant("You're not in Magic Box yet, so it would sign as somebody else. Add yourself under family in its address book.")
    r = fetch(BOX + "draft", {"me": me, "text": str(a.get("notes") or "")}, 50)
    if r.get("error"):
        raise Cant({"no-key": "Magic Box needs its free Groq key first. Say open Magic Box and paste it in.", "nothing-said": "What should the mail say?"}.get(r["error"], f"Magic Box had a problem: {r['error']}."))
    to = r["to"]
    if to["status"] != "ok":
        names = " or ".join(p["name"] for p in to["options"])
        raise Cant(f"Do you mean {names}? Say it again with the full name." if names else f"{to['said']} isn't in Magic Box's address book." if to["said"] else "Who is it for? Say it again with a name.")
    who, body = to["person"], " ".join(r["body"].split())
    short = body if len(body) <= 220 else body[:220].rsplit(" ", 1)[0] + ", and so on"
    return {"ask": f"To {who['name']}, about {r['subject']}. {short} Good to go?", "detail": f"To: {who['name']} <{who['email']}>\nSubject: {r['subject']}\n\n{r['body']}", "again": {"me": me, "to_id": who["id"], "subject": r["subject"], "body": r["body"]}}


# ---------- ServeLLM ----------
def servellm_up(ports=(8137, 8000)):
    """The address of a running ServeLLM: Alcom's own brain (8137) or the one you started (8000)."""
    for port in ports:
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{port}/metrics", timeout=2) as r:
                if r.status == 200:
                    return f"http://127.0.0.1:{port}"
        except OSError:
            pass
    return ""


def ask_servellm(a):
    base = servellm_up()
    if not base:
        raise Cant("ServeLLM isn't running. Say start ServeLLM first.")
    r = fetch(base + "/v1/chat/completions", {"messages": [{"role": "user", "content": str(a.get("question", ""))[:1000]}], "max_tokens": 90}, 80)
    try:
        text = " ".join(r["choices"][0]["message"]["content"].split())
    except (KeyError, IndexError, TypeError):
        raise Cant(f"ServeLLM had a problem: {r.get('error') or r.get('detail') or 'no answer'}.") from None
    if len(text) > 320:
        text = text[:320].rsplit(" ", 1)[0] + "..."
    return {"say": f"ServeLLM says: {text}" if text else "ServeLLM had nothing to say."}


def what_can_you_do(a):
    return {"say": f"I know {len(NAMES)} of your projects. I can open any of them, test them, show their demos, or tell you what's broken. "
                   "Try: test RaftKV. What's not on GitHub. Why is my laptop slow. Make an upload kit. Or, quiz me."}


ORDERS = {f.__name__: f for f in (open_project, show_project, project_on_github, test_project, check_projects, what_needs_me, why_slow, sort_files, make_upload_kit, my_videos, read_aloud, melvi,
                                  claude_left, strategy_report, write_mail, ask_servellm, what_can_you_do)}


def order(tool, a):
    try:
        r = {"ok": True, **ORDERS[tool](a)}
    except Cant as e:
        r = {"ok": False, "say": str(e)}
    except Exception as e:                                 # he says what went wrong instead of going quiet
        r = {"ok": False, "say": f"That didn't work: {type(e).__name__}, {str(e)[:120]}"}
    return {"result": r.get("say", ""), **r}


if __name__ == "__main__":
    if sys.argv[1:2] == ["--test"]:
        try:
            tell_later(run_tests(sys.argv[2]))
        except Cant as e:
            tell_later(str(e))
    else:
        m = json.loads(sys.stdin.readline())
        print(json.dumps(order(m["tool"], m.get("args") or {})))
