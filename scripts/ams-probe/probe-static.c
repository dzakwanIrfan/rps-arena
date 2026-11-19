// ADR 007 diagnostics: a statically linked binary with no loader and no libraries. If even this does not run on
// the fleet VM, the problem is how the process is launched, not what our package contains.
#include <stdio.h>
#include <sys/utsname.h>
#include <unistd.h>

int main(void) {
  struct utsname u;
  char cwd[4096];
  uname(&u);
  printf("probe-static: running on %s %s %s, uid %d, cwd %s\n", u.sysname, u.release, u.machine, (int)getuid(),
         getcwd(cwd, sizeof cwd) ? cwd : "?");
  return 0;
}
