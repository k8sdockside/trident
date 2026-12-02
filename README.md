# NetApp Trident for K8s Dockside

A [K8s Dockside](https://github.com/k8sdockside/k8sdockside) plugin for
[NetApp Trident](https://github.com/NetApp/trident), the CSI driver and
orchestrator that turns ONTAP, Azure NetApp Files, Google Cloud NetApp Volumes
and Element into Kubernetes storage.

It answers the questions you open Trident for: is it healthy, how much has it
handed out and where, why a backend config never came up, and which node a
volume is on. You get those answers without `tridentctl` and without reading
YAML for every Trident resource.

<!-- markdownlint-disable-next-line MD033 -->
<img src="src/assets/logo.png" alt="" width="64" height="64" />

## What it shows

**Dashboard**:
- **Verdict.** *Healthy*, *Needs attention* or *Degraded*, with the
  operator's status, the Trident version and namespace. Three gauges show
  backends serving, controller ready and node plugins ready.
- **Six tiles.** Provisioned capacity (with a sparkline and what was added in
  the last 30 days), volumes, backends by state, snapshots, storage classes
  and CSI nodes.
- **Provisioned capacity over time**, stacked by backend. It is built from the
  claims' creation times, so it works with no Prometheus at all.
- **Capacity by backend**, **volumes by protocol** (NFS, SMB, iSCSI, NVMe/TCP,
  FC), **by access mode**, and the **top namespaces**.
- **Where the capacity is.** Every volume is a tile in a treemap, sized by
  capacity and coloured by backend. A volume Trident cannot account for gets a
  red outline.
- **Live metrics.** Trident's own Prometheus metrics under one 1h/6h/24h/7d
  control, when the cluster has a Prometheus.
- **Needs attention.** Problems are listed worst first, and each row opens
  the object it is about.

**Backends**: one card per backend. Each card joins the
`TridentBackendConfig` you wrote to the `TridentBackend` Trident made from it.
It shows the driver and what it creates per volume, the SVM and LIF or cloud
region, volumes, capacity, snapshots, each virtual pool's share, limits, and
buttons to suspend or resume the backend. A config that never became a backend
(wrong password, unreachable LIF) is drawn first, with Trident's own message
written out in full. Backends made with `tridentctl` are included.

**Volumes**: a capacity map and a sortable, searchable table of every volume.
For each it shows the claim, size, backend and pool, wire protocol and access
mode, the nodes it is attached to, its snapshots, its age and its state. It
also marks mirrors, clones and imports.

**Topology**: a flow diagram from storage class to backend to namespace,
measured by capacity or by volume count. Under it is every Trident storage
class, with the backends it can actually reach. A class whose pools do not
exist is flagged, because its claims would stay Pending.

**Nodes**: every machine the node plugin runs on. Each shows which block
protocols it can mount (iSCSI initiator, NVMe host NQN, FC WWPNs), the
volumes attached to it, its publication state (*clean*, *cleanable* or
*dirty*) and whether its node pod is ready.

**Protection** (with [Trident Protect](https://docs.netapp.com/us-en/trident/trident-protect/learn-about-trident-protect.html)
installed): whether every namespace that holds Trident volumes is covered,
and how much each would lose if it were lost now.
- A verdict, and gauges for namespaces covered, applications on a schedule
  and applications up to date.
- **Getting started**: the five things protection needs, each ticked off as
  the cluster shows it, with the button that does it. It stays until all five
  are done.
- **Not protected**: every namespace with Trident volumes and no Application,
  sized by its volumes, each with a **Protect** button.
- One card per application. Each shows how old its newest recovery point is,
  two weeks of snapshots and backups on a strip (the gap since the last one
  shaded), any backup running now with its progress, and its schedules, which
  can be paused and resumed. Buttons: **Snapshot now**, **Back up now**,
  **Schedule** and **Restore…**.
- **Activity**: snapshots, backups and restores, running and recent, with their
  errors.
- **Vaults**: each AppVault's bucket, endpoint and state.

Without Protect, the view says how to install it.

**Panels** in the app's detail views:

| On | Shows |
| --- | --- |
| PersistentVolumeClaim | the volume's name on the array, its backend, pool, target, nodes, snapshots and mirror state |
| StorageClass | the backends it can reach, the capacity on each, and its parameters |
| Node | Trident's attachments here, and its iSCSI, NVMe and FC identities |
| TridentBackendConfig | the backend it became, or why it did not |
| Trident Protect Application | its protection card, and every recovery point and restore |

The PersistentVolumeClaim panel also says whether Trident Protect covers the
claim's namespace.

Every Trident custom resource also gets its own table in the sidebar, as do
the controller, node plugin and operator pods.

## What it reads, and what it changes

It reads the `trident.netapp.io` and, when installed,
`protect.trident.netapp.io` custom resources, VolumeSnapshotClasses,
Namespaces, plus Pods (only Trident's and Protect's, by label), PersistentVolumes, PersistentVolumeClaims, StorageClasses and
Nodes. It never reads Secrets, because the app refuses that for every plugin.
A backend's credentials are therefore shown by name only.

It can ask for four changes. Each is shown to you in a dialog before anything
happens:

| Action | On | What it does |
| --- | --- | --- |
| Suspend / resume backend | TridentBackendConfig | sets `spec.userState` to `suspended` or `normal`. Existing volumes keep working. |
| Debug logging on / off | TridentOrchestrator | sets `spec.logLevel` to `debug` or `info`. The operator restarts Trident's pods. |

None of these actions touches a volume, a snapshot or the data.

With Trident Protect, the Protection view's forms make Protect's own objects.
The app shows each object in full and asks before it is created:

| Form | Makes |
| --- | --- |
| Add a vault | an AppVault in Protect's namespace. Plugins can never read or write Secrets, so the form names the credentials Secret and gives the `kubectl create secret` command to make it. |
| Protect a namespace | an Application in that namespace, and if asked, a daily Schedule that also runs once straight away |
| Snapshot now, Back up now | a Snapshot or a Backup of the application |
| Schedule | a Schedule: hourly, daily, weekly or monthly, with how many snapshots and backups to keep |
| Restore… | a SnapshotRestore or BackupRestore into a new namespace (made first if it does not exist), or an in-place restore, which also needs the application's name typed |

A schedule's Pause and Resume patch `spec.enabled`. Deleting a recovery point
uses a delete action, so its name has to be typed.

### Charts

Six overview charts come from Trident's metrics endpoint (port 8001), if a
Prometheus scrapes it:

- provisioned bytes
- volume count
- snapshot space
- backends by state
- average operation latency by operation
- failed operations

Without a Prometheus the page says so, and every other graph is still drawn
from the cluster's own objects.

## Installing

In K8s Dockside, go to **Settings → Plugins → From a repository**:

```text
https://github.com/k8sdockside/trident.git
```

It needs K8s Dockside 0.1.36 or newer.

## Working on it

```sh
npm install
npm run build     # src/ -> ui/
npm run watch     # rebuild on every change
npm run preview   # every page, live, against fixtures: open preview/index.html
npm run check     # typecheck, unit tests, and ui/ against a fresh build
```

`npm run preview` runs the real built pages in a browser against a stand-in
bridge fed by `src/fixtures.ts`, in both of the app's themes. The fixtures
describe a cluster that is deliberately unhealthy:
- a backend config whose LIF times out
- an offline backend made with `tridentctl`
- a suspended backend
- an orphaned volume, and one whose backend is gone
- a dirty node, and a crash-looping node plugin
- a claim pending on a class no backend matches

Charts can be hovered, the table can be sorted, and links move between the
views. `npm run preview -- --shots` also writes PNG screenshots if a
Playwright Chromium is installed.

To try it in the app, use **Settings → Plugins → Watch another folder**,
point it at this checkout, and press **Reload** after each build.

| | |
| --- | --- |
| `plugin.json` | the manifest: views, cards, charts, panels, actions |
| `src/model/` | what Trident's resources mean (the joins, the driver knowledge, layouts), with tests |
| `src/ui/` | the pieces the pages are built from: charts, treemap, flow, tiles, donuts |
| `src/pages/` | one `.ts` and one `.html` per page, plus `render.test.ts` |
| `src/styles/` | one stylesheet, written in the app's theme tokens |

`TridentBackend`, `TridentVolume`, `TridentNode` and
`TridentVolumePublication` keep their fields at the top level, not under
`spec`/`status`, and Trident writes sizes as byte strings. `src/model/trident.ts`
holds those shapes.

## Credit

NetApp and Trident are trademarks of NetApp, Inc. The plugin's mark is the
Trident project's logo, taken from
[NetApp/trident](https://github.com/NetApp/trident/tree/master/logo) and cropped
to the gear without the wordmark. The names and the logo are used here only to
say what this plugin is for. The plugin is not affiliated with or endorsed by
NetApp.

Apache 2.0. See [LICENSE](LICENSE).
