/* (Mac version) VaultHub.app/Contents/MacOS/VaultHub
 *
 * Starts the Python that comes inside the app (Contents/Resources/runtime) and
 * runs the app (Contents/Resources/app/main.py) in this same program, so the
 * Dock and Activity Monitor show "VaultHub" with its icon instead of "Python".
 */
#include <Python.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void fail(PyConfig *config, PyStatus status) {
    PyConfig_Clear(config);
    if (PyStatus_IsExit(status)) exit(status.exitcode);
    Py_ExitStatusException(status);
}

int main(int argc, char **argv) {
    char exe[PATH_MAX], real[PATH_MAX], resources[PATH_MAX], home[PATH_MAX], python[PATH_MAX], script[PATH_MAX];
    uint32_t size = sizeof(exe);
    if (_NSGetExecutablePath(exe, &size) != 0 || !realpath(exe, real)) {
        fprintf(stderr, "VaultHub: can't find itself\n");
        return 1;
    }
    char *slash = strrchr(real, '/');  /* .../Contents/MacOS/VaultHub -> .../Contents/MacOS */
    if (!slash) return 1;
    *slash = 0;
    snprintf(resources, sizeof(resources), "%s/../Resources", real);
    snprintf(home, sizeof(home), "%s/runtime", resources);
    snprintf(python, sizeof(python), "%s/runtime/bin/python3", resources);
    snprintf(script, sizeof(script), "%s/app/main.py", resources);

    /* Finder used to add -psn_0_12345 when opening an app: not for the app. */
    char **args = calloc(argc + 2, sizeof(char *));
    int n = 0;
    args[n++] = exe;
    args[n++] = script;
    for (int i = 1; i < argc; i++)
        if (strncmp(argv[i], "-psn_", 5) != 0) args[n++] = argv[i];

    PyConfig config;
    PyConfig_InitPythonConfig(&config);
    config.user_site_directory = 0;  /* only what came with the app */
    config.use_environment = 0;      /* PYTHONPATH and co. on this Mac don't change the app */
    config.buffered_stdio = 0;       /* its log lines get written straight away */
    PyStatus status;
    status = PyConfig_SetBytesString(&config, &config.home, home);
    if (PyStatus_Exception(status)) fail(&config, status);
    status = PyConfig_SetBytesString(&config, &config.executable, python);
    if (PyStatus_Exception(status)) fail(&config, status);
    status = PyConfig_SetBytesString(&config, &config.run_filename, script);
    if (PyStatus_Exception(status)) fail(&config, status);
    status = PyConfig_SetBytesArgv(&config, n, args);
    if (PyStatus_Exception(status)) fail(&config, status);
    status = Py_InitializeFromConfig(&config);
    if (PyStatus_Exception(status)) fail(&config, status);
    PyConfig_Clear(&config);
    return Py_RunMain();
}
