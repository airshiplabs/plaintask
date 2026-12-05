#!/usr/bin/env python3
"""page-eval.py <udid> <bundle id> <expression> - evaluates JavaScript in the app's web view and prints the value.

A string value prints as it is, any other value as JSON. It speaks the Web Inspector protocol on the simulator's
inspector socket, so it works on debug builds only: a release build's web view is not inspectable.
Exit 1: the page did not answer in time. Exit 3: the expression threw.
"""
import json
import plistlib
import socket
import struct
import subprocess
import sys
import time
import uuid

WAIT_SECONDS = 45
PAGE_TYPES = ("WIRTypeWebPage", "WIRTypeWeb", "WIRTypePage")

if len(sys.argv) != 4:
    raise SystemExit(__doc__)
udid, bundle, expression = sys.argv[1:]
socket_path = subprocess.check_output(["xcrun", "simctl", "getenv", udid, "RWI_LISTEN_SOCKET"], text=True).strip()
deadline = time.time() + WAIT_SECONDS
waiting_for = "the inspector to list the apps"
sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
sock.connect(socket_path)
connection, sender = str(uuid.uuid4()).upper(), str(uuid.uuid4()).upper()


def give_up(reason):
    print("no answer from the page within %d s: %s" % (WAIT_SECONDS, reason), file=sys.stderr)
    raise SystemExit(1)


def send(selector, **arguments):
    arguments["WIRConnectionIdentifierKey"] = connection
    body = plistlib.dumps({"__selector": selector, "__argument": arguments}, fmt=plistlib.FMT_BINARY)
    sock.sendall(struct.pack(">I", len(body)) + body)


def exactly(count):
    data = b""
    while len(data) < count:
        sock.settimeout(max(0.1, deadline - time.time()))
        try:
            chunk = sock.recv(count - len(data))
        except socket.timeout:
            give_up("still waiting for " + waiting_for)
        if not chunk:
            give_up("the inspector closed the connection while waiting for " + waiting_for)
        data += chunk
    return data


def receive():
    (size,) = struct.unpack(">I", exactly(4))
    message = plistlib.loads(exactly(size))
    return message["__selector"], message.get("__argument", {})


send("_rpc_reportIdentifier:")
send("_rpc_getConnectedApplications:")
app = route = reply = None
while reply is None:
    selector, arguments = receive()
    if app is None and selector in ("_rpc_reportConnectedApplicationList:", "_rpc_applicationConnected:"):
        listed = arguments.get("WIRApplicationDictionaryKey") or {arguments.get("WIRApplicationIdentifierKey"): arguments}
        app = next((key for key, value in listed.items() if value.get("WIRApplicationBundleIdentifierKey") == bundle), None)
        if app:
            waiting_for = "the app to list its page"
            send("_rpc_forwardGetListing:", WIRApplicationIdentifierKey=app)
        else:
            waiting_for = bundle + " to show among the inspectable apps (is it running, and a debug build?)"
    elif route is None and selector == "_rpc_applicationSentListing:" and arguments.get("WIRApplicationIdentifierKey") == app:
        page = next((value for value in arguments.get("WIRListingKey", {}).values() if value.get("WIRTypeKey") in PAGE_TYPES), None)
        if page:
            waiting_for = "the page to open a debugging target"
            route = {"WIRApplicationIdentifierKey": app, "WIRPageIdentifierKey": page["WIRPageIdentifierKey"], "WIRSenderKey": sender}
            send("_rpc_forwardSocketSetup:", WIRAutomaticallyPause=False, **route)
    elif route is not None and selector == "_rpc_applicationSentData:":
        message = json.loads(arguments["WIRMessageDataKey"])
        if message.get("method") == "Target.targetCreated":
            waiting_for = "the expression's value"
            inner = json.dumps({"id": 2, "method": "Runtime.evaluate", "params": {"expression": expression, "returnByValue": True, "awaitPromise": True}})
            outer = json.dumps({"id": 1, "method": "Target.sendMessageToTarget", "params": {"targetId": message["params"]["targetInfo"]["targetId"], "message": inner}})
            send("_rpc_forwardSocketData:", WIRSocketDataKey=outer.encode(), **route)
        elif message.get("method") == "Target.dispatchMessageFromTarget":
            answer = json.loads(message["params"]["message"])
            if answer.get("id") == 2:
                reply = answer

send("_rpc_forwardDidClose:", **route)
sock.close()
result = reply.get("result", {})
if "error" in reply or result.get("wasThrown"):
    print("in the page: " + json.dumps(reply.get("error") or result.get("result")), file=sys.stderr)
    raise SystemExit(3)
value = result.get("result", {}).get("value")
print(value if isinstance(value, str) else json.dumps(value))
