# Parlor — Kubernetes Deployment

Deployed at https://parlor.whatsdoom.com on a k3s cluster (donnie, `152.53.90.120`).

The GitHub Action builds and pushes a new image to GHCR on every push to `main`.
Deployment to the cluster is manual — port 6443 is firewalled to the innernet network only.

## Deploy a new version

Wait for **Build & Publish Docker Image** on `main` to succeed before starting a
rollout. The Deployment uses `:main` with `imagePullPolicy: Always`, so a new pod
pulls the published image when it starts.

If local `kubectl` reports that the server requires credentials, SSH to
`donnie` and use the `kubectl` already configured for your server account.
This worked without `sudo` during the November 2026 deploy.

```bash
ssh donnie.mesh-network.wg
kubectl rollout restart deployment/parlor -n parlor
kubectl rollout status deployment/parlor -n parlor
```

If `k8s/deployment.yaml` changed, apply the manifest from the published commit
from your local checkout. A change to the pod template starts the rollout.

```bash
ssh donnie.mesh-network.wg 'kubectl diff -f -' < k8s/deployment.yaml
ssh donnie.mesh-network.wg 'kubectl apply -f - && kubectl rollout status deployment/parlor -n parlor' < k8s/deployment.yaml
```

`kubectl diff` exits with status 1 when it finds changes. After the rollout,
compare the ready pod's `IMAGE_ID` with the digest in the workflow's **Build and
push** log and check the public health endpoint.

```bash
ssh donnie.mesh-network.wg 'kubectl get pods -n parlor -l app=parlor -o custom-columns=NAME:.metadata.name,READY:.status.containerStatuses[0].ready,IMAGE_ID:.status.containerStatuses[0].imageID'
curl -fsS https://parlor.whatsdoom.com/healthz
```

The Deployment uses the `Recreate` strategy. Expect a brief outage while the
old pod shuts down and the new pod opens the SQLite volume.

The previous pod can still appear as ready while it terminates, even after
`kubectl rollout status` succeeds. If both pods appear ready, compare their IPs
with the Parlor Service's EndpointSlice. Confirm the slice lists only the new
pod's IP, then check the public health endpoint.

```bash
ssh donnie.mesh-network.wg 'kubectl get pods -n parlor -l app=parlor -o wide; kubectl get endpointslices -n parlor -l kubernetes.io/service-name=parlor -o wide'
```

## Crashes and restarts

The Deployment uses Kubernetes' `restartPolicy: Always`. When the server logs an
uncaught exception or unhandled promise rejection and exits non-zero, the kubelet
restarts the container. During a rollout, the pod has a 30-second termination
grace period to drain connections after `SIGTERM`.

With the recovery volume mounted, all 29 games support recovery, including Quixx,
Booty Dice, and Liar's Dice. Started and finished games restore from the last
committed snapshot. Players have 60 seconds after startup to reconnect.
Lobby-only rooms and ballots are held in process memory. Reconnects to expired or lost rooms show the room unavailable message.

To inspect the logs from the previous container after a crash, use the affected
pod's name from `kubectl get pods -n parlor`:

```bash
kubectl logs -n parlor <pod-name> --previous
```

## First deploy (or after manifest changes)

```bash
kubectl apply -f k8s/
kubectl apply -f k8s/  # run twice — namespace must exist before other resources
```

## Required configuration: `CORS_ORIGIN`

`CORS_ORIGIN` is **required in production**. `deployment.yaml` sets it to
`https://parlor.whatsdoom.com`; keep it in sync with the host in `ingress.yaml`. It is a
comma-separated allowlist of origins (scheme + host + optional port, no path).

- **Set:** the socket server rejects any Socket.io handshake, long-polling or WebSocket,
  whose `Origin` header isn't in the list. Polling gets a 403 and the WebSocket upgrade
  is aborted with a 400. The list also drives the polling CORS headers.
- **No `Origin` header:** allowed. Browsers always send `Origin` on WebSocket upgrades
  and cross-origin requests, so these are non-browser clients (curl, bots, tests) or
  same-origin polling GETs. Non-browser clients can forge `Origin` anyway; the check
  exists to stop third-party pages from driving their visitors' browsers.
- **Unset:** any origin is accepted (the dev default), and the server logs a warning
  at startup when `NODE_ENV=production`.

## Socket connection limits

Each Parlor process accepts up to 256 concurrent Engine.IO sessions and 32 per
direct peer IP. The socket server counts the transport peer, so connections
forwarded by the same ingress proxy share its 32-session allowance. Forwarding
headers do not affect the quota. The inbound message limit is 16 KiB.

## Container security

- The image runs as the unprivileged `node` user (uid/gid 1000). The pod's
  `securityContext` enforces `runAsNonRoot` with that uid/gid, drops all capabilities,
  disallows privilege escalation, and uses the `RuntimeDefault` seccomp profile. No
  service-account token is mounted.
- The root filesystem is **read-only**. Nothing writes under `/app` at runtime. The
  only writable paths are `/data`, the persistent volume that holds the SQLite
  database, and `/tmp`, a 64Mi in-memory `emptyDir` that holds tsx's transform cache
  (the server still runs TypeScript through `tsx` at startup).
- To reproduce the same constraints locally:

  ```bash
  docker run --rm --read-only --tmpfs /tmp --cap-drop ALL \
    --security-opt no-new-privileges -e CORS_ORIGIN=http://localhost:3010 \
    -p 3010:3010 ghcr.io/paul-schwendenman/parlor:main
  ```

## Check status

```bash
kubectl get pods -n parlor
kubectl get certificate -n parlor
kubectl logs -n parlor -l app=parlor --tail=50
```

## Tear down

```bash
kubectl delete namespace parlor  # removes everything
```

## Scaling beyond one replica (not yet implemented)

The deployment is pinned to `replicas: 1` because each pod owns its in-memory
`RoomManager` and Socket.io connections. Room snapshots let a replacement pod
restore started and finished games. Two prerequisites must
land **before** raising the replica count, or players will be routed to pods that
don't hold their room:

1. **Sticky sessions (Traefik).** Socket.io's HTTP long-polling handshake must return
   to the same pod for the whole session. Enable cookie-based session affinity on the
   Service so Traefik pins each client to one backend:

   ```yaml
   # service.yaml — add to the Service
   annotations:
     traefik.ingress.kubernetes.io/service.sticky.cookie: "true"
     traefik.ingress.kubernetes.io/service.sticky.cookie.name: "parlor_affinity"
   ```

   Sticky sessions alone are not enough — a pod restart or rebalance still strands a
   client, and cross-pod broadcasts (`io.to(playerId)`) won't reach other replicas.

2. **Redis adapter (`@socket.io/redis-adapter`).** Wire every pod's Socket.io server to
   a shared Redis so room broadcasts fan out across replicas. This also needs a shared
   Redis-backed `RoomManager` (state is currently in-memory per pod), which is a larger
   change tracked separately.

Once both are in place, bump `replicas` and drop the single-replica comment in
`deployment.yaml`. See `docs/SCALING.md` for broader infrastructure notes.

## Automating deploys (future)

Port 6443 is only reachable on the innernet network, so the GitHub Action can't
reach the cluster directly. Options when this becomes worth automating:

- **Self-hosted runner** on an innernet peer (the k3s node works)
- **Keel** — runs in-cluster, watches GHCR, triggers rollouts automatically (no runner needed)

See `docs/SCALING.md` for broader infrastructure notes.

## Game recovery and audit history

Before applying the recovery manifests, check `kubectl get storageclass` for a
default class that supports SQLite file locking and durable writes. Apply
`k8s/pvc.yaml` along with the deployment. Check that `parlor-data` is bound
after the pod is scheduled and that the running app can write to `/data`.
The default `local-path` class on donnie uses `WaitForFirstConsumer`, so a
pending claim is expected until Kubernetes schedules the pod. Check the
claim and the database after rollout with the following commands.

```bash
kubectl -n parlor get pvc parlor-data
kubectl -n parlor exec deployment/parlor -- test -w /data
kubectl -n parlor exec deployment/parlor -- test -w /data/parlor.sqlite
```

Start a test game, make a move and replace the pod during the rollout
window. Reconnect within 60 seconds and verify the move survived.
A node-local volume covers pod replacement on that node. Recovery after disk
or node loss depends on the provisioner and backups.

The app migrates the database on startup. Use an image that supports all games
with active snapshots on the volume when rolling back. For local server testing, set
`PARLOR_DB_PATH` to a writable SQLite file path before starting the built app.

### Rejected snapshots

Startup moves invalid or unsupported snapshots into `quarantined_room_snapshots`
and logs the room code, revision, format version and reason. If rooms claim the
same human seat, the most recently updated valid room takes priority. A failed
database operation rolls back the move and stops startup. Healthy rooms can
resume after a successful quarantine.

Quarantine retains the original snapshot, including private game state and
reconnect tokens, for 14 days from rejection. Restrict access to the database
and backups. Review metadata on a consistent backup before attempting recovery.
A room code may have been reused, so identify the match by its ID and revision.

```sql
SELECT room_code, match_id, revision, format_version, reason, quarantined_at_ms
FROM quarantined_room_snapshots
ORDER BY quarantined_at_ms DESC;
```

Older seated Hearts, Spades and Euchre rooms resume with empty logs if the
older format omitted them. Rooms with a separate legacy display host cannot
automatically transfer that host's identity to a player.

### Audit history

History contains private cards and is kept for 14 days. Inspect an authorized
consistent SQLite backup using a client with bound parameters:

```sql
SELECT match_id, revision, committed_at_ms, build_version, event_kind, actor_id,
       details_json, state_json
FROM room_snapshot_history
WHERE room_code = :room_code
ORDER BY match_id, revision;
```
