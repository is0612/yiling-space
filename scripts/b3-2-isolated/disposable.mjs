import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

export const containerKey = "YILING_B3_2_ISOLATED_CONTAINER";
export const startKey = "YILING_B3_2_ISOLATED_STARTED_AT";
export const dataDir = "/var/lib/postgresql/data";
export const imageTag = "postgres:16.15-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139";

export function assertVersion(output) {
  if (output !== "16.15\n160015") throw new Error("Expected PostgreSQL 16.15 (160015)");
}

export async function waitForPostgres(id) {
  for (let attempt = 0;; attempt++) {
    try { docker(["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]); break; }
    catch (error) { if (attempt === 59) throw error; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  const output = docker(["exec", "-i", "--user", "postgres", id, "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-d", "postgres"],
    "SHOW server_version;\nSHOW server_version_num;\n");
  assertVersion(output);
  return output.split("\n");
}

export function docker(args, input, environment = {}) {
  const result = spawnSync("docker", args, { input, encoding: "utf8", timeout: 15_000, windowsHide: true,
    env: { ...process.env, ...environment, MSYS2_ARG_CONV_EXCL: "*" } });
  if (result.error || result.status !== 0) {
    const verb = args[0];
    const status = result.error?.code === "ETIMEDOUT" ? "timeout" : result.status ?? "unavailable";
    throw new Error(`B3-2 Docker ${verb} failed (${status})`);
  }
  return result.stdout.trim().replaceAll("\r\n", "\n");
}

export function verifyContainer(env, target) {
  const id = env[containerKey];
  if (!id || !/^[a-f0-9]{64}$/u.test(id) || !env[startKey]) throw new Error("B3-2 disposable container ID and start time are required");
  const inspectLifecycle = () => docker(["container", "inspect", "--format", "{{.Id}} {{.State.Running}} {{.State.Paused}} {{.State.StartedAt}}", id]);
  try {
    const instance = JSON.parse(docker(["container", "inspect", "--format", '{"Id":{{json .Id}},"Image":{{json .Image}},"State":{{json .State}},"RestartCount":{{json .RestartCount}},"Label":{{json (index .Config.Labels "yiling.b32.disposable")}},"AutoRemove":{{json .HostConfig.AutoRemove}},"Privileged":{{json .HostConfig.Privileged}},"RestartPolicy":{{json .HostConfig.RestartPolicy.Name}},"NetworkMode":{{json .HostConfig.NetworkMode}},"Tmpfs":{{json .HostConfig.Tmpfs}},"Ports":{{json .NetworkSettings.Ports}},"Mounts":{{json .Mounts}}}', id]));
    const imageId = docker(["image", "inspect", "--format", "{{.Id}}", imageTag]);
    const { State: state, Ports: ports, Mounts: mounts } = instance;
    const bindings = ports?.["5432/tcp"];
    if (instance.Id !== id || instance.Image !== imageId || !state.Running || state.Paused || instance.RestartCount !== 0
      || state.StartedAt !== env[startKey]
      || !instance.AutoRemove || instance.Privileged || instance.RestartPolicy !== "no"
      || !["default", "bridge"].includes(instance.NetworkMode) || instance.Label !== target.marker
      || mounts.some(mount => mount.Type !== "tmpfs" || mount.Destination !== dataDir)
      || Object.keys(instance.Tmpfs ?? {}).length !== 1 || !Object.hasOwn(instance.Tmpfs, dataDir)
      || Object.keys(ports).length !== 1 || bindings?.length !== 1
      || bindings[0].HostIp !== target.host || bindings[0].HostPort !== String(target.port)) throw new Error();
    const storage = docker(["exec", "--user", "postgres", id, "sh", "-c", 'printf "%s\\n" "$PGDATA"; stat -f -c %T "$PGDATA"; test ! -L "$PGDATA/pg_wal" && test -z "$(ls -A "$PGDATA/pg_tblspc")"']);
    const runningDataDir = docker(["exec", "--user", "postgres", id, "psql", "-XAt", "-d", "postgres", "-c", "SHOW data_directory"]);
    if (storage !== `${dataDir}\ntmpfs` || runningDataDir !== dataDir) throw new Error();
    const local = docker(["exec", "--user", "postgres", id, "pg_controldata", dataDir]);
    if (/^Database system identifier:\s*([0-9]+)\s*$/mu.exec(local)?.[1] !== target.systemIdentifier) throw new Error();
    if (inspectLifecycle() !== `${id} true false ${env[startKey]}`) throw new Error();
  } catch {
    throw new Error("B3-2 disposable container identity or configuration could not be verified");
  }
  return id;
}

// Only called with the exact ID whose disposable lifecycle the runner verified.
export function destroyContainer(id) {
  const list = () => docker(["container", "ls", "-aq", "--no-trunc", "--filter", `id=${id}`]);
  if (list() === "") return;
  if (list() !== id) throw new Error("Unverified disposable container ID");
  try { docker(["container", "rm", "-f", id]); } catch (error) { if (list()) throw error; }
  if (list()) throw new Error("Disposable container still present");
}

const consumptionMarker = "/tmp/yiling-b32-proof-consumed";
const checkCluster = 'control=$(pg_controldata "$2"); actual=$(printf "%s\\n" "$control" | sed -n "s/^Database system identifier:[[:space:]]*//p"); test "$actual" = "$1"';

export function consumeContainer(id, systemIdentifier, exec = docker) {
  const attempt = randomBytes(32).toString("hex");
  const args = ["exec", "--user", "postgres", id, "sh", "-ec"];
  try {
    // Publish the prepared token with one no-overwrite hard link. Unlike mkdir
    // followed by a write, no consumer can observe a partially published token.
    exec([...args, `${checkCluster}
      umask 077
      file=$(mktemp /tmp/yiling-b32-attempt.XXXXXXXX)
      trap 'rm -f "$file"' EXIT
      printf '%s' "$4" > "$file"
      ln -T "$file" "$3"`, "claim", systemIdentifier, dataDir, consumptionMarker, attempt]);
  } catch {
    // Transport failure does not tell us whether the atomic link took effect.
  }
  try {
    const token = exec([...args, `${checkCluster}
      test ! -L "$3"
      test -f "$3"
      test "$(wc -c < "$3")" -eq 64
      cat "$3"`, "inspect-claim", systemIdentifier, dataDir, consumptionMarker]);
    if (/^[a-f0-9]{64}$/u.test(token)) return token === attempt ? "owned" : "other";
  } catch {
    // Missing, unreadable, legacy, or damaged markers are not proof of a winner.
  }
  return "unknown";
}
