import sys, io, traceback, json

ns = {"__name__": "__main__"}
count = 0
for line in sys.stdin:
    try:
        req = json.loads(line)
    except Exception:
        continue
    code = req.get("code", "")
    count += 1
    out, err = io.StringIO(), io.StringIO()
    old_out, old_err = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    try:
        compiled = compile(code, "<cell>", "exec")
        exec(compiled, ns)
    except BaseException:
        traceback.print_exc(file=err)
    finally:
        sys.stdout, sys.stderr = old_out, old_err
    sys.stdout.write(json.dumps({"count": count, "stdout": out.getvalue(), "stderr": err.getvalue()}) + "\n")
    sys.stdout.flush()
