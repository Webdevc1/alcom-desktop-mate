"""Checks projects.py against small pretend projects: python exam/projects-test.py. Nothing real is started or changed."""
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
SEAS = Path(tempfile.mkdtemp(prefix="alcom-seas-"))
DRY = SEAS / "started.jsonl"
os.environ.update(ALCOM_SEAS=str(SEAS), ALCOM_DRY=str(DRY))
sys.path.insert(0, str(HERE))
import projects as P  # noqa: E402

bad = 0


def check(name, good, got=""):
    global bad
    bad += not good
    print(("ok    " if good else "FAIL  ") + name + ("" if good else f"\n      {got}"))


def put(path, text):
    f = SEAS / path
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text, encoding="utf-8")


def started():
    return [json.loads(x) for x in DRY.read_text(encoding="utf-8").splitlines()] if DRY.exists() else []


class Web(http.server.BaseHTTPRequestHandler):
    seen, answers = [], {}

    def do_GET(self):
        n = int(self.headers.get("content-length") or 0)
        Web.seen.append((self.path, self.rfile.read(n).decode()))
        code, body = Web.answers.get(self.path.split("?")[0], (200, {"ok": True}))
        self.send_response(code)
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    do_POST = do_GET

    def log_message(self, *a):
        pass


def serve(key):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Web)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_address[1]


# every project he knows by name is really a folder's name, and every spoken name finds its own project
for key, n in P.NAMES.items():
    check(f"'{n['title']}' is found", P.find(n["title"]) == key and P.find(key) == key, P.find(n["title"]))
for said, key in {"raft kv": "raftkv", "serve l.l.m": "servellm", "server llm": "servellm", "melvin": "streaming-mate", "rapa pilot": "repopilot", "the video transcriber": "video-transcriber", "tiny h t t p": "tinyhttp", "raftkb": "raftkv"}.items():
    check(f"'{said}' is heard right", P.find(said) == key, P.find(said))
check("an unknown project is not guessed", "don't know" in P.order("open_project", {"name": "photoshop"})["say"])

# tests: pass, fail, none, missing module. He hears the result through autopilot's file.
put("raftkv/tests/test_a.py", "def test_a(): pass\ndef test_b(): pass\n")
put("repopilot/tests/test_a.py", "def test_a(): pass\ndef test_b(): assert 0\n")
put("smartsignal/tests/test_a.py", "import not_a_real_module\ndef test_a(): pass\n")
put("keeper/readme.md", "x")
for key, want in {"raftkv": "RaftKV: all 2 tests pass.", "repopilot": "RepoPilot: 1 of 2 tests fails.", "smartsignal": "it needs not_a_real_module", "keeper": "The keeper has no tests."}.items():
    subprocess.run([sys.executable, "-I", str(HERE / "projects.py"), "--test", key], env=os.environ, check=True)
    said = json.loads((SEAS / "autopilot/data/say.json").read_text(encoding="utf-8"))
    check(f"tests of {key}", want in said["text"] and abs(said["at"] - time.time() * 1000) < 5000, said)

# Melvi
check("Melvi off", "isn't running" in P.order("melvi", {"do": "laugh"})["say"])
real = P.fetch
port = serve("melvi")
P.PORTS["streaming-mate"] = port
P.fetch = lambda url, *a: real(url.replace(":7777", f":{port}"), *a)
for wish, path in {"roast me": "/api/react/roast", "go to sleep": "/api/react/sleep", "": "/api/react/sleep", "swim around me": "/api/react/orbit", "hype up": "/api/react/hype"}.items():
    P.order("melvi", {"do": wish})
    check(f"Melvi: {wish or 'wake up'}", Web.seen[-1][0] == path, Web.seen[-1])
P.order("melvi", {"say": "good night & bye?"})
check("Melvi says exactly that", Web.seen[-1][0] == "/api/say?text=good+night+%26+bye%3F", Web.seen[-1])

# Magic Box: asks first, sends exactly what was shown, never guesses a person
P.PORTS["magic-box"] = port
P.BOX = f"http://127.0.0.1:{port}/api/"
priya = {"id": "priya", "name": "Priya", "email": "p@example.com", "aliases": []}
Web.answers["/api/draft"] = (200, {"to": {"status": "ok", "said": "Priya", "person": priya, "options": [priya]}, "subject": "Sunday", "body": "Dear Priya,\n\nSorry, I can't come."})
Web.answers["/api/hello"] = (200, {"family": [{"id": "papa", "name": "Papa"}]})
check("it won't sign your mail as Papa", "You're not in Magic Box" in P.order("write_mail", {"notes": "priya hi"})["say"])
Web.answers["/api/hello"] = (200, {"family": [{"id": "papa", "name": "Papa"}, {"id": "daksh", "name": "Daksh"}]})
n = len(Web.seen)
r = P.order("write_mail", {"notes": "priya that i can't come"})
check("a mail is asked about first", "Good to go?" in r["ask"] and [p for p, _ in Web.seen[n:]] == ["/api/hello", "/api/draft"], r)
Web.answers["/api/send"] = (200, {"sent": False, "test": True})
r2 = P.order("write_mail", {"notes": "x", **r["again"], "sure": True})
check("after the yes it sends that same mail", json.loads(Web.seen[-1][1]) == {"me": "daksh", "to_id": "priya", "subject": "Sunday", "body": "Dear Priya,\n\nSorry, I can't come."}, Web.seen[-1])
check("and says it was only a test", "test mode" in r2["say"], r2)
Web.answers["/api/draft"] = (200, {"to": {"status": "none", "said": "Bob", "person": None, "options": []}, "subject": "s", "body": "b"})
check("someone not in the address book", "ask" not in P.order("write_mail", {"notes": "bob hi"}) and "Bob isn't in" in P.order("write_mail", {"notes": "bob hi"})["say"])
Web.answers["/api/draft"] = (503, {"error": "no-key"})
check("no Groq key", "Groq key" in P.order("write_mail", {"notes": "bob hi"})["say"])

# starting things
for key, (file, _) in P.APPS.items():
    put(f"{key}/{file}", "x")
for key, (file, _) in P.APPS.items():
    if key in ("streaming-mate", "magic-box"):
        continue                                          # "running" above, so he shows their page instead
    P.order("open_project", {"name": key, "how": "open"})
    what, cwd, how = started()[-1]
    check(f"opens {key}", Path(cwd) == (SEAS / key / file).parent and Path(what[-1]).name == Path(file).name, started()[-1])
P.order("open_project", {"name": "melvi"})
check("Melvi is up: shows the page, no second copy", started()[-1][0] == ["show", f"http://localhost:{port}"], started()[-1])
check("the benchmark asks first", "Start it?" in P.order("show_project", {"name": "repopilot"})["ask"])
n = len(started())
check("and nothing started before the yes", len(started()) == n)
P.order("show_project", {"name": "repopilot", "sure": True})
check("after the yes it starts", started()[-1][0] == "run_agent_bench.bat", started()[-1])

# the page he reads: only real web addresses
for shown, want in {"en.wikipedia.org/wiki/Raft": "https://en.wikipedia.org/wiki/Raft", "https://a.in/x?y=1&z=2": "https://a.in/x?y=1&z=2", "chrome://settings": "", "file:///C:/x.html": "", "how to cook rice": "", "": ""}.items():
    os.environ["ALCOM_PAGE"] = shown or " "
    check(f"address bar shows '{shown}'", P.page_address() == want, P.page_address())

# GitHub addresses, both ways git writes them
for url in ("https://github.com/Webdevc1/raftkv.git", "git@github.com:Webdevc1/raftkv.git", "https://github.com/Webdevc1/raftkv"):
    put("raftkv/.git/config", f'[remote "origin"]\n\turl = {url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n')
    P.order("project_on_github", {"name": "raftkv"})
    check(f"{url}", started()[-1][0] == ["show", "https://github.com/Webdevc1/raftkv"], started()[-1])

shutil.rmtree(SEAS, ignore_errors=True)
print(f"\n{'All good' if not bad else f'{bad} failed'}")
sys.exit(bool(bad))
