#!/bin/sh
# ADR 007 diagnostics: what does an AMS fleet VM look like to our process? Every DS image so far exited 3-8 ms
# after launch with nothing in the watchdog log. This entrypoint records the environment and launches the same
# Node runtime step by step, writing to stdout AND to the file the watchdog passes as -log=${log_file} (the file
# AMS collects; stdout may not be). Then it stays alive for a while so the watchdog sees a running process.
# No secrets: the package carries no credentials, and environment variables are listed by name only.
LOG=""
for a in "$@"; do
  case "$a" in -log=*) LOG="${a#-log=}" ;; esac
done
[ -n "$LOG" ] && mkdir -p "$(dirname "$LOG")" 2>/dev/null

out() {
  echo "$*"
  [ -n "$LOG" ] && echo "$*" >>"$LOG"
}
run() {
  out "\$ $*"
  r=$("$@" 2>&1)
  c=$?
  out "$r"
  out "-> exit $c"
}

out "probe: start $(date -u +%Y-%m-%dT%H:%M:%SZ)"
out "probe: argv $*"
out "probe: \$0 $0"
run uname -a
run id
run pwd
run ls -la . lib
run sh -c 'grep -E "^(Seccomp|NoNewPrivs|CapEff|CapBnd)" /proc/self/status'
run sh -c 'ulimit -a'
run sh -c 'cat /proc/self/cgroup; for f in memory.max pids.max cpu.max; do [ -r /sys/fs/cgroup/$f ] && echo "$f $(cat /sys/fs/cgroup/$f)"; done'
run sh -c 'grep -E " / | /tmp " /proc/self/mounts; df -h . 2>/dev/null'
run sh -c 'env | cut -d= -f1 | sort | tr "\n" " "'
run sh -c 'ls -la /lib64/ld-linux-x86-64.so.2 /bin/sh 2>&1; cat /etc/os-release 2>/dev/null | head -3'
run ./probe-static
run ./lib/ld-linux-x86-64.so.2 --version
# The bundled loader and libc running one of the VM's own dynamic binaries: the same path node takes.
run ./lib/ld-linux-x86-64.so.2 --library-path ./lib /bin/true
if [ -f ./node ]; then
  run ./lib/ld-linux-x86-64.so.2 --library-path ./lib ./node --version
  run ./node --version
  run ./lib/ld-linux-x86-64.so.2 --library-path ./lib ./node -e 'console.log("node ok, rss", process.memoryUsage().rss)'
  run ./lib/ld-linux-x86-64.so.2 --library-path ./lib ./node -e 'require("node:http").createServer().listen(0, function () { console.log("listen ok", this.address().port); this.close(); })'
else
  out "probe: node steps skipped (lite probe: no ./node in this image)"
fi
out "probe: staying alive 45 s"
sleep 45
out "probe: done"
exit 0
