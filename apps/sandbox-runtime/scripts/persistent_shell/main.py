#!/usr/bin/env python3
"""Launch or contact the container-owned persistent shell supervisor."""
import base64
import json
import os
import socket
import subprocess
import sys
import time


def request(directory, payload):
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(8)
        client.connect(os.path.join(directory, "control.sock"))
        client.sendall(json.dumps(payload).encode() + b"\n")
        with client.makefile("rb") as reader:
            return json.loads(reader.readline())


# Startup creates the output log and starts the shell in the working directory, both of which can
# sit on network storage, so the first contact waits well past a local start.
STARTUP_TIMEOUT_SECONDS = 30


def fail(message, log_path):
    try:
        with open(log_path, "rb") as stream:
            stream.seek(max(0, os.path.getsize(log_path) - 2000))
            tail = stream.read().decode(errors="replace").strip()
    except OSError:
        tail = ""
    sys.stderr.write(message + ("\nSupervisor log:\n" + tail if tail else "") + "\n")
    sys.exit(1)


def launch(payload, encoded):
    directory = payload["directory"]
    os.makedirs(directory, mode=0o700, exist_ok=True)
    log_path = os.path.join(directory, "supervisor.log")
    with open(log_path, "ab") as log:
        child = subprocess.Popen([sys.executable, __file__, "serve", encoded],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=log, start_new_session=True,
                                 env={**os.environ, **payload.get("env", {})})
    deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        if child.poll() is not None:
            fail(f"Persistent shell supervisor exited during startup (exit code {child.returncode}).", log_path)
        try:
            print(json.dumps(request(directory, {"action": "status"})))
            return
        except (FileNotFoundError, ConnectionRefusedError):
            time.sleep(0.05)
    fail(f"Persistent shell supervisor did not become ready within {STARTUP_TIMEOUT_SECONDS}s.", log_path)


def main():
    action = sys.argv[1]
    payload = json.loads(base64.b64decode(sys.argv[2]))
    if action == "serve":
        from server import serve
        serve(payload)
    elif action == "launch":
        launch(payload, sys.argv[2])
    else:
        print(json.dumps(request(payload.pop("directory"), payload)))


if __name__ == "__main__":
    main()
