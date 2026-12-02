// Built by k8sdockside-plugin from src/ -- edit the TypeScript there, not this file.
"use strict";
(() => {
  // src/model/trident.ts
  var ORCHESTRATORS = "crd:tridentorchestrators.trident.netapp.io";
  var BACKEND_CONFIGS = "crd:tridentbackendconfigs.trident.netapp.io";
  var BACKENDS = "crd:tridentbackends.trident.netapp.io";
  var VOLUMES = "crd:tridentvolumes.trident.netapp.io";
  var PUBLICATIONS = "crd:tridentvolumepublications.trident.netapp.io";
  var NODES = "crd:tridentnodes.trident.netapp.io";
  var SNAPSHOTS = "crd:tridentsnapshots.trident.netapp.io";
  var VERSIONS = "crd:tridentversions.trident.netapp.io";
  var MIRRORS = "crd:tridentmirrorrelationships.trident.netapp.io";
  var PODS = "pods";
  var PVS = "persistentvolumes";
  var PVCS = "persistentvolumeclaims";
  var STORAGE_CLASSES = "storageclasses";
  var CSI_DRIVER = "csi.trident.netapp.io";
  function isTridentClass(sc) {
    return sc.provisioner === CSI_DRIVER || sc.provisioner === "netapp.io/trident";
  }
  function isTridentPV(pv) {
    return pv.spec?.csi?.driver === CSI_DRIVER;
  }

  // src/model/units.ts
  var BINARY = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, Pi: 1024 ** 5, Ei: 1024 ** 6 };
  var DECIMAL = { k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, m: 1e-3 };
  function quantity(value) {
    if (value === void 0 || value === null || value === "") return 0;
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const match = /^\s*([0-9.]+(?:[eE][+-]?[0-9]+)?)\s*([A-Za-z]*)\s*$/.exec(value);
    if (!match) return 0;
    const n = Number(match[1]);
    if (!Number.isFinite(n)) return 0;
    const suffix = match[2] ?? "";
    if (suffix === "") return n;
    if (suffix in BINARY) return n * (BINARY[suffix] ?? 1);
    if (suffix in DECIMAL) return n * (DECIMAL[suffix] ?? 1);
    const loose = suffix.replace(/B$/i, "");
    if (`${loose}i` in BINARY) return n * (BINARY[`${loose}i`] ?? 1);
    return 0;
  }
  function size(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    const digits = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2;
    return `${value.toFixed(digits).replace(/\.0+$/, "")} ${units[unit]}`;
  }
  function plural(n, word, many = `${word}s`) {
    return `${n} ${n === 1 ? word : many}`;
  }

  // src/model/inventory.ts
  function emptyLists() {
    return {
      orchestrators: [],
      configs: [],
      backends: [],
      volumes: [],
      publications: [],
      nodes: [],
      snapshots: [],
      versions: [],
      mirrors: [],
      pvs: [],
      claims: [],
      classes: [],
      controllerPods: [],
      nodePods: [],
      operatorPods: []
    };
  }
  var DRIVERS = {
    "ontap-nas": { label: "ONTAP NAS", family: "ONTAP", kind: "file", gives: "one FlexVol per volume, shared over NFS or SMB" },
    "ontap-nas-economy": { label: "ONTAP NAS economy", family: "ONTAP", kind: "file", gives: "one qtree per volume, many to a FlexVol" },
    "ontap-nas-flexgroup": { label: "ONTAP FlexGroup", family: "ONTAP", kind: "file", gives: "one FlexGroup per volume, spread over every aggregate" },
    "ontap-san": { label: "ONTAP SAN", family: "ONTAP", kind: "block", gives: "one LUN or namespace in its own FlexVol" },
    "ontap-san-economy": { label: "ONTAP SAN economy", family: "ONTAP", kind: "block", gives: "one LUN per volume, many to a FlexVol" },
    "solidfire-san": { label: "Element (SolidFire)", family: "Element", kind: "block", gives: "one Element volume per volume, over iSCSI" },
    "azure-netapp-files": { label: "Azure NetApp Files", family: "Cloud", kind: "file", gives: "one ANF volume per volume, over NFS or SMB" },
    "google-cloud-netapp-volumes": { label: "Google Cloud NetApp Volumes", family: "Cloud", kind: "file", gives: "one NetApp volume per volume in Google Cloud" },
    "gcp-cvs": { label: "Cloud Volumes Service", family: "Cloud", kind: "file", gives: "one CVS volume per volume in Google Cloud" }
  };
  function driverInfo(name) {
    const known = name ? DRIVERS[name] : void 0;
    if (known) return { name: name ?? "", ...known };
    return { name: name ?? "", label: name || "unknown driver", family: "Other", kind: "", gives: "" };
  }
  function wireProtocol(driver, spec, volumeProtocol = "") {
    const kind = volumeProtocol === "block" ? "block" : volumeProtocol === "file" ? "file" : driver.kind;
    if (kind === "block") {
      const san = String(spec.sanType ?? "").toLowerCase();
      if (san === "nvme") return "NVMe/TCP";
      if (san === "fcp") return "FC";
      return "iSCSI";
    }
    if (kind === "file") return String(spec.nasType ?? "").toLowerCase() === "smb" ? "SMB" : "NFS";
    return "—";
  }
  function persistedConfig(tbe) {
    const config = tbe?.config;
    if (!config || typeof config !== "object") return {};
    if (typeof config["storageDriverName"] === "string") return config;
    for (const value of Object.values(config)) {
      if (value && typeof value === "object" && typeof value.storageDriverName === "string") return value;
    }
    return {};
  }
  function podReady(pod) {
    if (pod.status?.phase !== "Running") return false;
    const statuses = pod.status.containerStatuses ?? [];
    return statuses.length > 0 && statuses.every((s) => s.ready === true);
  }
  function backendTone(tbc, tbe) {
    const suspended = (tbe?.userState ?? tbc?.spec?.userState ?? "").toLowerCase() === "suspended";
    if (tbe) {
      const state = (tbe.state ?? (tbe.online ? "online" : "unknown")).toLowerCase();
      const reason = tbe.stateReason ? ` ${tbe.stateReason}` : "";
      if (state === "online" && suspended) return { state: "suspended", tone: "info", sentence: "Online, but suspended: existing volumes work, new ones are not placed here.", suspended };
      if (state === "online") return { state, tone: "ok", sentence: "Online and taking new volumes.", suspended };
      if (state === "deleting") return { state, tone: "warn", sentence: "Being deleted: it goes once its last volume does.", suspended };
      if (state === "offline") return { state, tone: "error", sentence: `Offline: Trident cannot reach the storage.${reason}`, suspended };
      if (state === "failed") return { state, tone: "error", sentence: `Failed.${reason || " Trident could not initialise the driver."}`, suspended };
      return { state, tone: "warn", sentence: `Trident reports ${state}.${reason}`, suspended };
    }
    const phase = tbc?.status?.phase ?? "";
    const op = tbc?.status?.lastOperationStatus ?? "";
    const message = tbc?.status?.message ?? "";
    if (phase === "Lost") return { state: "lost", tone: "error", sentence: `Its backend was deleted out from under the config. ${message}`.trim(), suspended };
    if (op === "Failed") return { state: "failed", tone: "error", sentence: message || "Trident could not create a backend from this config.", suspended };
    if (op === "Processing" || phase === "") return { state: "pending", tone: "warn", sentence: message || "Trident has not picked this config up yet.", suspended };
    if (phase === "Deleting") return { state: "deleting", tone: "warn", sentence: message || "Being deleted.", suspended };
    return { state: phase.toLowerCase() || "unbound", tone: "warn", sentence: message || "No backend is bound to this config.", suspended };
  }
  function targetOf(spec, driver) {
    if (driver.family === "ONTAP") {
      const parts = [spec.svm ? `SVM ${spec.svm}` : "", spec.managementLIF ?? ""].filter(Boolean);
      return parts.join(" · ") || "ONTAP";
    }
    if (driver.family === "Element") return spec.Endpoint ? String(spec.Endpoint).replace(/^https?:\/\/[^@]*@/, "https://") : String(spec.SVIP ?? "");
    if (driver.family === "Cloud") return [spec.location, spec.serviceLevel].filter(Boolean).join(" · ");
    return "";
  }
  function volumeTone(volume, backendKnown) {
    const state = (volume.state ?? "online").toLowerCase();
    if (volume.orphaned || state === "missing_backend" || !backendKnown) return "error";
    if (state !== "online") return "warn";
    return "ok";
  }
  var ACCESS_SHORT = {
    ReadWriteOnce: "RWO",
    ReadOnlyMany: "ROX",
    ReadWriteMany: "RWX",
    ReadWriteOncePod: "RWOP"
  };
  function shortAccess(mode) {
    if (!mode) return "";
    return ACCESS_SHORT[mode] ?? mode;
  }
  function classBackends(sc, backends) {
    const params = sc.parameters ?? {};
    const named = /* @__PURE__ */ new Set();
    let namesPools = false;
    for (const key of ["storagePools", "additionalStoragePools"]) {
      const value = params[key];
      if (!value) continue;
      namesPools = true;
      for (const entry of value.split(";")) {
        const backend = entry.split(":")[0]?.trim();
        if (!backend) continue;
        let pattern = null;
        try {
          pattern = new RegExp(`^(?:${backend})$`);
        } catch {
          pattern = null;
        }
        for (const candidate of backends) if (pattern ? pattern.test(candidate.name) : candidate.name === backend) named.add(candidate.name);
      }
    }
    const type = params["backendType"] ?? "";
    let pool = namesPools ? backends.filter((b) => named.has(b.name)) : backends;
    if (type) pool = pool.filter((b) => b.driver.name === type);
    return pool.map((b) => b.name).sort();
  }
  var DEFAULT_CLASS = "storageclass.kubernetes.io/is-default-class";
  function inventory(lists) {
    const tbeByUUID = /* @__PURE__ */ new Map();
    const tbeByConfig = /* @__PURE__ */ new Map();
    for (const tbe of lists.backends) {
      if (tbe.backendUUID) tbeByUUID.set(tbe.backendUUID, tbe);
      if (tbe.configRef) tbeByConfig.set(tbe.configRef, tbe);
    }
    const used = /* @__PURE__ */ new Set();
    const pairs = [];
    for (const tbc of lists.configs) {
      const uuid = tbc.status?.backendInfo?.backendUUID ?? "";
      const tbe = uuid && tbeByUUID.get(uuid) || (tbc.metadata.uid ? tbeByConfig.get(tbc.metadata.uid) : void 0) || null;
      if (tbe) used.add(tbe);
      pairs.push({ tbc, tbe });
    }
    for (const tbe of lists.backends) if (!used.has(tbe)) pairs.push({ tbc: null, tbe });
    const backends = pairs.map(({ tbc, tbe }) => {
      const persisted = persistedConfig(tbe ?? void 0);
      const spec = { ...persisted, ...tbc?.spec ?? {} };
      const driver = driverInfo(spec.storageDriverName);
      const name = tbe?.backendName || tbc?.status?.backendInfo?.backendName || spec.backendName || tbc?.metadata.name || tbe?.metadata.name || "unnamed";
      const uuid = tbe?.backendUUID || tbc?.status?.backendInfo?.backendUUID || "";
      const status = backendTone(tbc, tbe);
      return {
        key: uuid || `tbc:${tbc?.metadata.namespace ?? ""}/${tbc?.metadata.name ?? name}`,
        name,
        uuid,
        tbc,
        tbe,
        spec,
        driver,
        protocol: wireProtocol(driver, spec),
        target: targetOf(spec, driver),
        svm: spec.svm ?? "",
        state: status.state,
        suspended: status.suspended,
        tone: status.tone,
        sentence: status.sentence,
        volumes: [],
        bytes: 0,
        snapshotBytes: 0,
        snapshots: 0,
        pools: [],
        limitVolumeSize: quantity(spec.limitVolumeSize),
        color: 0
      };
    });
    backends.sort((a, b) => a.name.localeCompare(b.name));
    let slot = 0;
    for (const b of backends) b.color = b.tbe ? Math.min(slot++, 6) : 7;
    const byUUID = new Map(backends.filter((b) => b.uuid).map((b) => [b.uuid, b]));
    const pvByName = /* @__PURE__ */ new Map();
    for (const pv of lists.pvs) if (isTridentPV(pv)) pvByName.set(pv.spec?.csi?.volumeHandle || pv.metadata.name, pv);
    const claimByKey = new Map(lists.claims.map((c) => [`${c.metadata.namespace}/${c.metadata.name}`, c]));
    const nodesOf = /* @__PURE__ */ new Map();
    for (const pub of lists.publications) {
      if (!pub.volumeID || !pub.nodeID) continue;
      const list = nodesOf.get(pub.volumeID) ?? [];
      if (!list.includes(pub.nodeID)) list.push(pub.nodeID);
      nodesOf.set(pub.volumeID, list);
    }
    const snapsOf = /* @__PURE__ */ new Map();
    let snapshotBytes = 0;
    for (const snap of lists.snapshots) {
      const volume = snap.spec?.volumeName ?? "";
      const bytes = quantity(snap.size_bytes);
      snapshotBytes += bytes;
      const entry = snapsOf.get(volume) ?? { count: 0, bytes: 0 };
      entry.count++;
      entry.bytes += bytes;
      snapsOf.set(volume, entry);
    }
    const mirrorOf = /* @__PURE__ */ new Map();
    for (const mirror of lists.mirrors) {
      for (const mapping of mirror.spec?.volumeMappings ?? []) {
        if (mapping.localPVCName) mirrorOf.set(`${mirror.metadata.namespace}/${mapping.localPVCName}`, mirror.spec?.state || "mirrored");
      }
    }
    const volumes = lists.volumes.map((tv) => {
      const name = tv.config?.name || tv.metadata.name;
      const backend = tv.backendUUID ? byUUID.get(tv.backendUUID) : void 0;
      const pv = pvByName.get(name);
      const ref = pv?.spec?.claimRef;
      const claim = ref?.namespace && ref.name ? { namespace: ref.namespace, name: ref.name } : null;
      const claimObject = claim ? claimByKey.get(`${claim.namespace}/${claim.name}`) : void 0;
      const snaps = snapsOf.get(name) ?? { count: 0, bytes: 0 };
      const view = {
        name,
        internalName: tv.config?.internalName ?? "",
        bytes: quantity(tv.config?.size) || quantity(pv?.spec?.capacity?.storage),
        protocol: backend ? wireProtocol(backend.driver, backend.spec, tv.config?.protocol) : tv.config?.protocol === "block" ? "block" : tv.config?.protocol === "file" ? "file" : "—",
        backendKey: backend?.key ?? "",
        backendName: backend?.name ?? "",
        pool: tv.pool ?? "",
        storageClass: tv.config?.storageClass || pv?.spec?.storageClassName || "",
        claim,
        claimPhase: claimObject?.status?.phase ?? "",
        pvName: pv?.metadata.name ?? "",
        accessMode: shortAccess(tv.config?.accessMode) || shortAccess(pv?.spec?.accessModes?.[0]),
        volumeMode: tv.config?.volumeMode || pv?.spec?.volumeMode || "Filesystem",
        state: tv.orphaned ? "orphaned" : tv.state ?? "online",
        tone: volumeTone(tv, Boolean(backend)),
        orphaned: Boolean(tv.orphaned),
        nodes: (nodesOf.get(name) ?? []).sort(),
        snapshots: snaps.count,
        snapshotBytes: snaps.bytes,
        created: claimObject?.metadata.creationTimestamp || pv?.metadata.creationTimestamp || tv.metadata.creationTimestamp || "",
        clonedFrom: tv.config?.cloneSourceVolume ?? "",
        imported: Boolean(tv.config?.importOriginalName),
        mirrored: claim ? mirrorOf.get(`${claim.namespace}/${claim.name}`) ?? "" : ""
      };
      if (backend) {
        backend.volumes.push(view);
        backend.bytes += view.bytes;
        backend.snapshots += view.snapshots;
        backend.snapshotBytes += view.snapshotBytes;
      }
      return view;
    });
    volumes.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    for (const backend of backends) {
      const pools = /* @__PURE__ */ new Map();
      for (const volume of backend.volumes) {
        const key = volume.pool || "default";
        const pool = pools.get(key) ?? { name: key, volumes: 0, bytes: 0 };
        pool.volumes++;
        pool.bytes += volume.bytes;
        pools.set(key, pool);
      }
      backend.pools = [...pools.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    }
    const podOn = /* @__PURE__ */ new Map();
    for (const pod of lists.nodePods) if (pod.spec?.nodeName) podOn.set(pod.spec.nodeName, pod);
    const nodes = lists.nodes.filter((n) => !n.deleted).map((tn) => {
      const name = tn.name || tn.metadata.name;
      const mine = volumes.filter((v) => v.nodes.includes(name));
      const publication = tn.publicationState ?? "clean";
      const pod = podOn.get(name) ?? null;
      const ready = pod ? podReady(pod) : false;
      const tone = publication === "dirty" ? "warn" : pod && !ready ? "error" : publication === "cleanable" ? "info" : "ok";
      const os = tn.hostInfo?.os;
      return {
        name,
        iqn: tn.iqn ?? "",
        nqn: tn.nqn ?? "",
        wwpns: Object.values(tn.hostWWPNMap ?? {}).reduce((n, list) => n + list.length, 0),
        os: os ? [os.distro, os.version].filter(Boolean).join(" ") : "",
        services: tn.hostInfo?.services ?? [],
        ips: tn.ips ?? [],
        publicationState: publication,
        tone,
        volumes: mine,
        bytes: mine.reduce((n, v) => n + v.bytes, 0),
        pod,
        podReady: ready
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const pending = lists.claims.filter((c) => c.status?.phase === "Pending");
    const classes = lists.classes.filter(isTridentClass).map((sc) => {
      const mine = volumes.filter((v) => v.storageClass === sc.metadata.name);
      return {
        name: sc.metadata.name,
        sc,
        isDefault: sc.metadata.annotations?.[DEFAULT_CLASS] === "true",
        backendType: sc.parameters?.["backendType"] ?? "",
        backends: classBackends(sc, backends.filter((b) => b.tbe)),
        volumes: mine.length,
        bytes: mine.reduce((n, v) => n + v.bytes, 0),
        pending: pending.filter((c) => c.spec?.storageClassName === sc.metadata.name).length
      };
    }).sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    const tridentClassNames = new Set(classes.map((c) => c.name));
    return {
      orchestrator: orchestratorView(lists),
      backends,
      volumes,
      nodes,
      classes,
      pendingClaims: pending.filter((c) => tridentClassNames.has(c.spec?.storageClassName ?? "")),
      totalBytes: volumes.reduce((n, v) => n + v.bytes, 0),
      snapshotCount: lists.snapshots.length,
      snapshotBytes,
      publications: lists.publications.length
    };
  }
  function orchestratorView(lists) {
    const torc = lists.orchestrators[0];
    const version = lists.versions[0];
    const anyPods = lists.controllerPods.length + lists.nodePods.length > 0;
    if (!torc && !version && !anyPods) return null;
    const status = torc?.status?.status ?? (anyPods ? "Running" : "Unknown");
    const controllerReady = lists.controllerPods.filter(podReady).length;
    const nodeReady = lists.nodePods.filter(podReady).length;
    let tone = "ok";
    if (/fail|error/i.test(status)) tone = "error";
    else if (/install(ing)?$|updat|uninstall/i.test(status) && status !== "Installed") tone = "warn";
    if (lists.controllerPods.length > 0 && controllerReady === 0) tone = "error";
    else if (tone === "ok" && nodeReady < lists.nodePods.length) tone = "warn";
    return {
      name: torc?.metadata.name ?? "trident",
      status,
      version: (torc?.status?.version || version?.trident_version || "").replace(/^v/, ""),
      namespace: torc?.status?.namespace || torc?.spec?.namespace || version?.metadata.namespace || lists.controllerPods[0]?.metadata.namespace || "",
      message: torc?.status?.message ?? "",
      tone,
      logLevel: torc?.spec?.logLevel || (torc?.spec?.debug ? "debug" : "info"),
      autosupport: torc ? !torc.spec?.silenceAutosupport : false,
      controllerReady,
      controllerTotal: lists.controllerPods.length,
      nodeReady,
      nodeTotal: lists.nodePods.length,
      operator: lists.operatorPods.length > 0 || Boolean(torc),
      operatorReady: lists.operatorPods.some(podReady)
    };
  }

  // src/model/protect.ts
  var PROTECT_GROUP = "protect.trident.netapp.io";
  var PROTECT_API = `${PROTECT_GROUP}/v1`;
  var P_APPS = `crd:applications.${PROTECT_GROUP}`;
  var P_VAULTS = `crd:appvaults.${PROTECT_GROUP}`;
  var P_SNAPSHOTS = `crd:snapshots.${PROTECT_GROUP}`;
  var P_BACKUPS = `crd:backups.${PROTECT_GROUP}`;
  var P_SCHEDULES = `crd:schedules.${PROTECT_GROUP}`;
  var P_SNAPSHOT_RESTORES = `crd:snapshotrestores.${PROTECT_GROUP}`;
  var P_BACKUP_RESTORES = `crd:backuprestores.${PROTECT_GROUP}`;
  var P_SNAPSHOT_INPLACE = `crd:snapshotinplacerestores.${PROTECT_GROUP}`;
  var P_BACKUP_INPLACE = `crd:backupinplacerestores.${PROTECT_GROUP}`;
  var P_MIRRORS = `crd:appmirrorrelationships.${PROTECT_GROUP}`;
  var P_HOOKS = `crd:exechooks.${PROTECT_GROUP}`;
  var SNAPSHOT_CLASSES = "crd:volumesnapshotclasses.snapshot.storage.k8s.io";
  var PROTECT_SELECTOR = "app.kubernetes.io/name=trident-protect";
  function emptyProtect() {
    return { served: false, apps: [], vaults: [], snapshots: [], backups: [], schedules: [], restores: [], mirrors: [], snapshotClasses: [], controllerPods: [] };
  }
  var DONE = /^(completed|available|ready|succeeded)$/i;
  var FAILED = /^(failed|error)$/i;
  var RUNNING = /^(running|pending|inprogress|in progress|removing|creating)$/i;
  function stateTone(state) {
    const s = state ?? "";
    if (DONE.test(s)) return "ok";
    if (FAILED.test(s)) return "error";
    if (RUNNING.test(s)) return "info";
    return s ? "warn" : "";
  }
  function time(ts) {
    const t = ts ? Date.parse(ts) : NaN;
    return Number.isNaN(t) ? 0 : t;
  }
  function point(kind, o) {
    const st = o.status ?? {};
    const state = st.state ?? "";
    const done = DONE.test(state);
    let progress = -1;
    if (kind === "Backup" && !done) {
      let total = 0;
      let moved = 0;
      for (const v of st.progress?.volumeBackups ?? []) {
        const p = v.progress ?? {};
        const t = p.totalBytes ?? (p.bytesCompleted ?? 0) + (p.bytesRemaining ?? 0);
        total += t;
        moved += p.bytesCompleted ?? 0;
      }
      if (total > 0) progress = moved / total;
    }
    const bytes = st.restoreSize ?? (st.volumeInfos ?? []).reduce((n, v) => n + (v.capacity?.used ?? v.capacity?.allocated ?? 0), 0);
    return {
      kind,
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      app: o.spec?.applicationRef ?? "",
      vault: st.appVaultRef ?? o.spec?.appVaultRef ?? "",
      archivePath: st.appArchivePath ?? "",
      state: state || "Pending",
      tone: stateTone(state || "Pending"),
      at: time(st.completionTimestamp) || time(o.metadata.creationTimestamp),
      done,
      error: st.error ?? "",
      bytes,
      progress,
      scheduled: o.metadata.labels?.["protect.trident.netapp.io/schedule"] ?? o.metadata.annotations?.["protect.trident.netapp.io/schedule"] ?? "",
      object: o
    };
  }
  var DAY = 864e5;
  var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  function pad(n) {
    return String(n ?? "0").padStart(2, "0");
  }
  function describeSchedule(spec = {}) {
    const at = `${pad(spec.hour)}:${pad(spec.minute)}`;
    switch ((spec.granularity ?? "").toLowerCase()) {
      case "hourly":
        return { when: `Hourly at :${pad(spec.minute)}`, periodMs: DAY / 24 };
      case "daily":
        return { when: `Daily at ${at}`, periodMs: DAY };
      case "weekly":
        return { when: `${WEEKDAYS[Number(spec.dayOfWeek ?? 0)] ?? "Weekly"}s at ${at}`, periodMs: 7 * DAY };
      case "monthly":
        return { when: `Monthly on day ${spec.dayOfMonth === "-1" ? "last" : spec.dayOfMonth ?? "1"} at ${at}`, periodMs: 31 * DAY };
      default: {
        const rule = spec.recurrenceRule ?? "";
        const freq = /FREQ=(\w+)/.exec(rule)?.[1] ?? "";
        const interval = Number(/INTERVAL=(\d+)/.exec(rule)?.[1] ?? 1);
        const unit = { MINUTELY: 6e4, HOURLY: DAY / 24, DAILY: DAY, WEEKLY: 7 * DAY }[freq] ?? DAY;
        const words = { MINUTELY: "minute", HOURLY: "hour", DAILY: "day", WEEKLY: "week" }[freq] ?? "run";
        return { when: rule ? `Every ${interval > 1 ? `${interval} ${words}s` : words}` : "Custom", periodMs: unit * interval };
      }
    }
  }
  function schedule(o) {
    const spec = o.spec ?? {};
    const { when, periodMs } = describeSchedule(spec);
    return {
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      app: spec.applicationRef ?? "",
      vault: spec.appVaultRef ?? "",
      // Protect treats a schedule with no `enabled` as enabled.
      enabled: spec.enabled !== false,
      granularity: spec.granularity ?? "",
      when,
      keepSnapshots: Number(spec.snapshotRetention ?? 0),
      keepBackups: Number(spec.backupRetention ?? 0),
      periodMs,
      state: o.status?.state ?? "",
      error: o.status?.error ?? "",
      last: time(o.status?.lastScheduleTime),
      object: o
    };
  }
  function vault(o, points) {
    const spec = o.spec ?? {};
    const cfg = spec.providerConfig ?? {};
    const bucket = cfg.s3?.bucketName ?? cfg.azure?.bucketName ?? cfg.gcp?.bucketName ?? "";
    const endpoint = cfg.s3?.endpoint ?? cfg.azure?.endpoint ?? (cfg.gcp?.projectID ? `project ${cfg.gcp.projectID}` : "");
    const secrets = /* @__PURE__ */ new Set();
    for (const ref of Object.values(spec.providerCredentials ?? {})) if (ref?.valueFromSecret?.name) secrets.add(ref.valueFromSecret.name);
    const state = o.status?.state ?? "";
    return {
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      provider: spec.providerType ?? "",
      bucket,
      endpoint,
      state: state || "Pending",
      tone: o.status?.error ? "error" : stateTone(state || "Pending"),
      error: o.status?.error ?? "",
      secrets: [...secrets],
      points: points.filter((p) => p.vault === o.metadata.name).length,
      object: o
    };
  }
  function restore(kind, o) {
    const st = o.status ?? {};
    const inPlace = kind.includes("Inplace");
    const source = st.sourceSnapshot ?? st.sourceBackup;
    const map = o.spec?.namespaceMapping ?? [];
    return {
      kind,
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      inPlace,
      from: source?.name ? `${source.namespace ? `${source.namespace}/` : ""}${source.name}` : (o.spec?.appArchivePath ?? "").split("/").slice(-1)[0] ?? "",
      to: inPlace ? o.metadata.namespace ?? "" : map.map((m) => m.destination).join(", ") || (o.metadata.namespace ?? ""),
      state: st.state || "Pending",
      tone: stateTone(st.state || "Pending"),
      error: st.error ?? "",
      at: time(st.completionTimestamp) || time(o.metadata.creationTimestamp),
      object: o
    };
  }
  function age(ms) {
    if (!Number.isFinite(ms)) return "never";
    const h = ms / 36e5;
    if (h < 1) return `${Math.max(1, Math.round(ms / 6e4))} minutes`;
    if (h < 48) return `${Math.round(h)} hours`;
    return `${Math.round(h / 24)} days`;
  }
  function protectView(lists, workloads, now = Date.now()) {
    const points = [...lists.snapshots.map((o) => point("Snapshot", o)), ...lists.backups.map((o) => point("Backup", o))].sort((a, b) => b.at - a.at);
    const schedules = lists.schedules.map(schedule);
    const byNs = new Map(workloads.map((w) => [w.namespace, w]));
    const apps2 = lists.apps.map((o) => {
      const ns = o.metadata.namespace ?? "";
      const namespaces = (o.spec?.includedNamespaces ?? []).map((n) => n.namespace).filter(Boolean);
      const mine = points.filter((p) => p.namespace === ns && p.app === o.metadata.name);
      const done = mine.filter((p) => p.done);
      const lastSnapshot = done.find((p) => p.kind === "Snapshot") ?? null;
      const lastBackup = done.find((p) => p.kind === "Backup") ?? null;
      const newest = done[0];
      const exposureMs = newest ? Math.max(0, now - newest.at) : Infinity;
      const sched = schedules.filter((s) => s.namespace === ns && s.app === o.metadata.name);
      const active = sched.filter((s) => s.enabled);
      const lastFailed = mine.length > 0 && FAILED.test(mine[0]?.state ?? "");
      const shortest = Math.min(...active.map((s) => s.periodMs), Infinity);
      const late = Number.isFinite(shortest) && exposureMs > shortest * 2.5;
      let level;
      let tone;
      let sentence;
      if (lastFailed || active.some((s) => s.error)) {
        level = "failing";
        tone = "error";
        sentence = `The last ${mine[0]?.kind.toLowerCase() ?? "run"} failed${mine[0]?.error ? `: ${mine[0].error}` : "."}`;
      } else if (lastBackup && active.length) {
        level = "protected";
        tone = late ? "warn" : "ok";
        sentence = late ? `Backed up on a schedule, but the newest recovery point is ${age(exposureMs)} old.` : `Backed up on a schedule. The newest recovery point is ${age(exposureMs)} old.`;
      } else if (done.length) {
        level = "snapshots-only";
        tone = "warn";
        sentence = !lastBackup ? "Snapshots only. A snapshot lives on the same storage as the data, so it does not survive losing that storage. Add a backup." : "Backed up, but by hand: nothing makes a new recovery point unless someone does. Add a schedule.";
      } else {
        level = "unprotected";
        tone = "warn";
        sentence = active.length ? "A schedule exists, but it has not made a recovery point yet." : "Defined, but nothing has been snapshotted or backed up.";
      }
      let volumes = 0;
      let bytes = 0;
      for (const n of namespaces) {
        const w = byNs.get(n);
        if (w) {
          volumes += w.volumes;
          bytes += w.bytes;
        }
      }
      return {
        name: o.metadata.name,
        namespace: ns,
        namespaces,
        reported: o.status?.protectionState ?? "",
        level,
        tone,
        sentence,
        points: mine,
        lastSnapshot,
        lastBackup,
        exposureMs,
        schedules: sched,
        volumes,
        bytes,
        running: mine.filter((p) => !p.done && p.tone === "info").length,
        object: o
      };
    });
    const coveredNs = new Set(apps2.flatMap((a) => a.namespaces));
    const unprotected2 = workloads.filter((w) => !coveredNs.has(w.namespace)).sort((a, b) => b.bytes - a.bytes || a.namespace.localeCompare(b.namespace));
    const vaults = lists.vaults.map((o) => vault(o, points));
    const restores = lists.restores.map((r) => restore(r.kind, r.item)).sort((a, b) => b.at - a.at);
    const pod = lists.controllerPods[0];
    const controllerReady = lists.controllerPods.some((p) => (p.status?.containerStatuses ?? []).length > 0 && (p.status?.containerStatuses ?? []).every((c) => c.ready));
    const tridentClasses = lists.snapshotClasses.filter((c) => c.driver === "csi.trident.netapp.io");
    const snapshotClass = tridentClasses[0]?.metadata.name ?? "";
    const steps = [
      {
        id: "controller",
        done: controllerReady,
        title: "Trident Protect is running",
        detail: controllerReady ? `Its controller is ready in ${pod?.metadata.namespace ?? "its namespace"}.` : "Its controller pod is not ready, so nothing will be snapshotted or backed up."
      },
      {
        id: "snapshot-class",
        done: tridentClasses.length > 0,
        title: "Trident volumes can be snapshotted",
        detail: tridentClasses.length ? `VolumeSnapshotClass ${snapshotClass} uses Trident’s driver.` : "No VolumeSnapshotClass uses csi.trident.netapp.io. Protect needs one to snapshot a volume."
      },
      {
        id: "vault",
        done: vaults.some((v) => v.tone === "ok"),
        title: "A vault to keep backups in",
        detail: vaults.length ? vaults.some((v) => v.tone === "ok") ? `${vaults.length} AppVault${vaults.length === 1 ? "" : "s"}.` : "No AppVault is available yet. Check its credentials and endpoint." : "An AppVault is an object-store bucket. Backups go there, and so does every snapshot’s metadata."
      },
      {
        id: "application",
        done: apps2.length > 0,
        title: "Something to protect",
        detail: apps2.length ? `${apps2.length} application${apps2.length === 1 ? "" : "s"} defined.` : "An Application names the namespaces to protect, and is what snapshots and backups are taken of."
      },
      {
        id: "schedule",
        done: schedules.some((s) => s.enabled),
        title: "Recovery points on a schedule",
        detail: schedules.some((s) => s.enabled) ? `${schedules.filter((s) => s.enabled).length} schedule${schedules.filter((s) => s.enabled).length === 1 ? "" : "s"} running.` : "Without a schedule, a recovery point is only made when someone remembers to."
      }
    ];
    return {
      installed: lists.served,
      namespace: pod?.metadata.namespace ?? lists.vaults[0]?.metadata.namespace ?? "trident-protect",
      version: pod?.metadata.labels?.["app.kubernetes.io/version"] ?? "",
      controllerReady,
      apps: apps2.sort((a, b) => toneRank(a.tone) - toneRank(b.tone) || a.name.localeCompare(b.name)),
      vaults,
      schedules,
      points,
      restores,
      mirrors: lists.mirrors,
      workloads,
      unprotected: unprotected2,
      covered: workloads.filter((w) => coveredNs.has(w.namespace)).length,
      steps,
      snapshotClass
    };
  }
  function toneRank(t) {
    return { error: 0, warn: 1, info: 2, ok: 3, "": 4 }[t];
  }
  function workloadsOf(volumes) {
    const map = /* @__PURE__ */ new Map();
    for (const v of volumes) {
      if (!v.claim) continue;
      const w = map.get(v.claim.namespace) ?? { namespace: v.claim.namespace, volumes: 0, bytes: 0 };
      w.volumes++;
      w.bytes += v.bytes;
      map.set(v.claim.namespace, w);
    }
    return [...map.values()];
  }
  function secretKeys(provider) {
    if (provider === "Azure") return [{ field: "accountKey", key: "accountKey" }];
    if (provider === "GCP") return [{ field: "credentials", key: "credentials" }];
    return [
      { field: "accessKeyID", key: "accessKeyID" },
      { field: "secretAccessKey", key: "secretAccessKey" }
    ];
  }
  function secretCommand(form) {
    const keys = secretKeys(form.provider);
    const values = keys.map((k) => k.key === "credentials" ? `--from-file=${k.key}=./service-account.json` : `--from-literal=${k.key}=<${k.key}>`);
    return `kubectl create secret generic ${form.secret || "<secret>"} -n ${form.namespace} ${values.join(" ")}`;
  }
  function vaultObject(form) {
    const credentials = {};
    for (const k of secretKeys(form.provider)) credentials[k.field] = { valueFromSecret: { name: form.secret, key: k.key } };
    let providerConfig;
    if (form.provider === "Azure") providerConfig = { azure: { accountName: form.account, bucketName: form.bucket, endpoint: form.endpoint || "core.windows.net" } };
    else if (form.provider === "GCP") providerConfig = { gcp: { bucketName: form.bucket, projectID: form.project } };
    else
      providerConfig = {
        s3: {
          bucketName: form.bucket,
          endpoint: form.endpoint,
          ...form.secure ? {} : { secure: "false" },
          ...form.skipCertValidation ? { skipCertValidation: "true" } : {}
        }
      };
    return {
      apiVersion: PROTECT_API,
      kind: "AppVault",
      metadata: { name: form.name, namespace: form.namespace },
      spec: { providerType: form.provider, providerConfig, providerCredentials: credentials }
    };
  }
  function applicationObject(name, namespace) {
    return {
      apiVersion: PROTECT_API,
      kind: "Application",
      metadata: { name, namespace },
      spec: { includedNamespaces: [{ namespace }] }
    };
  }
  function snapshotObject(app, vaultName) {
    return {
      apiVersion: PROTECT_API,
      kind: "Snapshot",
      metadata: { generateName: `${app.name}-snapshot-`, namespace: app.namespace },
      spec: { applicationRef: app.name, appVaultRef: vaultName, reclaimPolicy: "Delete" }
    };
  }
  function backupObject(app, vaultName, dataMover) {
    return {
      apiVersion: PROTECT_API,
      kind: "Backup",
      metadata: { generateName: `${app.name}-backup-`, namespace: app.namespace },
      spec: { applicationRef: app.name, appVaultRef: vaultName, dataMover, reclaimPolicy: "Retain" }
    };
  }
  function scheduleObject(app, vaultName, f) {
    const spec = {
      applicationRef: app.name,
      appVaultRef: vaultName,
      enabled: true,
      granularity: f.granularity,
      minute: String(f.minute),
      snapshotRetention: String(f.keepSnapshots),
      backupRetention: String(f.keepBackups),
      dataMover: f.dataMover
    };
    if (f.granularity !== "Hourly") spec.hour = String(f.hour);
    if (f.granularity === "Weekly") spec.dayOfWeek = String(f.dayOfWeek);
    if (f.granularity === "Monthly") spec.dayOfMonth = String(f.dayOfMonth);
    if (f.runNow) spec.runImmediately = true;
    return {
      apiVersion: PROTECT_API,
      kind: "Schedule",
      metadata: { name: `${app.name}-${f.granularity.toLowerCase()}`, namespace: app.namespace },
      spec
    };
  }
  function restoreObject(p, target) {
    const fromBackup = p.kind === "Backup";
    const kind = target.inPlace ? fromBackup ? "BackupInplaceRestore" : "SnapshotInplaceRestore" : fromBackup ? "BackupRestore" : "SnapshotRestore";
    const spec = { appVaultRef: p.vault, appArchivePath: p.archivePath };
    if (!target.inPlace) spec.namespaceMapping = [{ source: p.namespace, destination: target.namespace }];
    return {
      kind,
      object: {
        apiVersion: PROTECT_API,
        kind,
        metadata: { generateName: `${p.app}-restore-`, namespace: target.inPlace ? p.namespace : target.namespace },
        spec
      }
    };
  }
  var RESTORE_KINDS = {
    SnapshotRestore: P_SNAPSHOT_RESTORES,
    BackupRestore: P_BACKUP_RESTORES,
    SnapshotInplaceRestore: P_SNAPSHOT_INPLACE,
    BackupInplaceRestore: P_BACKUP_INPLACE
  };
  function validName(name) {
    return /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(name);
  }

  // node_modules/@k8sdockside/plugin-sdk/dom.js
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value === void 0 || value === false) continue;
      if (name === "class") node.className = String(value);
      else if (name === "text") node.textContent = String(value);
      else node.setAttribute(name, String(value));
    }
    append(node, children);
    return node;
  }
  function replace(parent, ...children) {
    parent.replaceChildren();
    append(parent, children);
  }
  function byId(id) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`the page has no #${id}`);
    return node;
  }
  function svg(markup, className = "icon") {
    const holder = document.createElement("span");
    holder.innerHTML = markup;
    const node = holder.firstElementChild;
    if (!node) throw new Error("svg() was given no element");
    node.setAttribute("class", className);
    return node;
  }
  function append(parent, children) {
    for (const child of children) {
      if (child === null || child === void 0 || child === false) continue;
      parent.append(child);
    }
  }

  // src/ui/dom.ts
  function svgEl(tag, attrs = {}, ...children) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
    for (const child of children) node.append(typeof child === "string" ? document.createTextNode(child) : child);
    return node;
  }

  // src/ui/page.ts
  function fail(host, err) {
    const message = err instanceof Error ? err.message : String(err);
    replace(host, el("div", { class: "failure" }, el("strong", {}, "That did not work. "), el("span", {}, message)));
  }
  function start(hostId, body) {
    const run = async () => {
      const host = document.getElementById(hostId);
      try {
        const ctx = await k8sdockside.ready();
        await body(ctx);
      } catch (err) {
        if (host) fail(host, err);
      }
    };
    void run();
  }
  function every(ms, body, onError) {
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (stopped || busy) return;
      busy = true;
      try {
        await body();
      } catch (err) {
        onError(err);
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), ms);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }
  async function maybeList(query) {
    try {
      return await k8sdockside.list(query);
    } catch {
      return [];
    }
  }
  var CONTROLLER_SELECTOR = "app=controller.csi.trident.netapp.io";
  var NODE_SELECTOR = "app=node.csi.trident.netapp.io";
  var OPERATOR_SELECTOR = "app=operator.trident.netapp.io";
  async function loadLists(want) {
    const lists = emptyLists();
    const all = !want;
    const has = (key) => all || want.includes(key);
    const jobs = [];
    const add = (key, query) => {
      if (!has(key)) return;
      jobs.push(
        maybeList(query).then((items) => {
          lists[key] = items;
        })
      );
    };
    add("orchestrators", { kind: ORCHESTRATORS });
    add("configs", { kind: BACKEND_CONFIGS });
    add("backends", { kind: BACKENDS });
    add("volumes", { kind: VOLUMES });
    add("publications", { kind: PUBLICATIONS });
    add("nodes", { kind: NODES });
    add("snapshots", { kind: SNAPSHOTS });
    add("versions", { kind: VERSIONS });
    add("mirrors", { kind: MIRRORS });
    add("pvs", { kind: PVS });
    add("claims", { kind: PVCS });
    add("classes", { kind: STORAGE_CLASSES });
    add("controllerPods", { kind: PODS, selector: CONTROLLER_SELECTOR });
    add("nodePods", { kind: PODS, selector: NODE_SELECTOR });
    add("operatorPods", { kind: PODS, selector: OPERATOR_SELECTOR });
    await Promise.all(jobs);
    return lists;
  }

  // src/ui/icons.ts
  var wrap = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  var ICONS = {
    backend: wrap('<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>'),
    volume: wrap('<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>'),
    capacity: wrap('<path d="M3 20h18"/><path d="M6 20V11M10 20V6M14 20v-8M18 20V9"/>'),
    snapshot: wrap('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
    node: wrap('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'),
    link: wrap('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    layers: wrap('<path d="M12 3 2 8l10 5 10-5z"/><path d="m2 13 10 5 10-5"/>'),
    alert: wrap('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>'),
    check: wrap('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
    info: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
    clock: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    flow: wrap('<path d="M3 6h4c5 0 5 12 10 12h4"/><path d="M3 18h4c2.5 0 3.5-3 4.5-6"/><path d="M14 8c.9-1.3 1.9-2 3-2h4"/>'),
    grid: wrap('<rect x="3" y="3" width="10" height="10" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="15" y="11" width="6" height="10" rx="1"/><rect x="3" y="15" width="10" height="6" rx="1"/>'),
    chart: wrap('<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-6"/>'),
    shield: wrap('<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
    cloud: wrap('<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5z"/>'),
    pause: wrap('<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>'),
    gauge: wrap('<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 17 4-5"/>'),
    search: wrap('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
    plug: wrap('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>'),
    mirror: wrap('<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15"/><path d="M4 20v-5h5"/>'),
    trident: wrap('<path d="M12 21V6"/><path d="M6 3v5a6 6 0 0 0 12 0V3"/><path d="m12 3-1.6 3h3.2z"/>')
  };

  // src/ui/parts.ts
  function icon(name, className = "ico") {
    return svg(ICONS[name], className);
  }
  function pill(text, tone = "", title = "") {
    return el("span", { class: `pill t-${tone || "none"}`, ...title ? { title } : {} }, text);
  }
  function clickable(node, onPick, label = "") {
    node.classList.add("pick");
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    if (label) node.setAttribute("aria-label", label);
    node.addEventListener("click", onPick);
    node.addEventListener("keydown", (event) => {
      const key = event.key;
      if (key === "Enter" || key === " ") {
        event.preventDefault();
        onPick();
      }
    });
    return node;
  }
  function heading(title, note, ...extra) {
    return el(
      "header",
      { class: "page-head" },
      el("img", { class: "mark", src: "logo.png", alt: "", width: 30, height: 30 }),
      el("div", { class: "page-title" }, el("h1", {}, title), note ? el("p", { class: "note" }, note) : null),
      el("div", { class: "spacer" }),
      ...extra
    );
  }
  function stat(opts) {
    const tile = el(
      "div",
      { class: `stat${opts.color !== void 0 ? ` c-${opts.color}` : ""}` },
      el("div", { class: "stat-top" }, el("span", { class: "stat-icon" }, icon(opts.icon)), el("span", { class: "stat-label" }, opts.label)),
      el("div", { class: `stat-value${opts.tone ? ` tone-${opts.tone}` : ""}` }, opts.value),
      opts.note ? el("div", { class: "stat-note" }, opts.note) : null,
      opts.extra ?? null
    );
    if (opts.onPick) clickable(tile, opts.onPick, opts.label);
    return tile;
  }
  function card(title, note, body, options = {}) {
    return el(
      "section",
      { class: `card ${options.className ?? ""}`.trim() },
      el(
        "div",
        { class: "card-head" },
        el("div", { class: "card-titles" }, el("h2", {}, options.icon ? icon(options.icon, "ico h2-ico") : null, title), note ? el("p", { class: "note" }, note) : null),
        options.actions ? el("div", { class: "card-actions" }, ...options.actions) : null
      ),
      ...body
    );
  }
  function nothing(message, iconName = "info") {
    return el("div", { class: "empty" }, icon(iconName), el("span", {}, message));
  }
  function gauge(value, tone, label, sub) {
    const R = 40;
    const C = Math.PI * R;
    const v = Math.max(0, Math.min(100, value));
    const drawing = svgEl("svg", { viewBox: "0 0 100 58", class: "gauge-svg", "aria-hidden": "true" });
    drawing.append(svgEl("path", { d: "M10 50 A40 40 0 0 1 90 50", class: "gauge-track", fill: "none", "stroke-width": 9, "stroke-linecap": "round" }));
    if (v > 0) {
      drawing.append(
        svgEl("path", {
          d: "M10 50 A40 40 0 0 1 90 50",
          class: `gauge-arc t-${tone || "none"}`,
          fill: "none",
          "stroke-width": 9,
          "stroke-linecap": "round",
          "stroke-dasharray": `${(v / 100 * C).toFixed(2)} ${C.toFixed(2)}`
        })
      );
    }
    return el("div", { class: "gauge", role: "img", "aria-label": `${label}: ${sub}` }, drawing, el("div", { class: "gauge-value" }, label), el("div", { class: "gauge-sub" }, sub));
  }

  // src/ui/charts.ts
  function responsive(host, draw) {
    let last = -1;
    const paint = () => {
      const width = Math.round(host.clientWidth) || 640;
      if (width === last) return;
      last = width;
      replace(host, draw(width));
    };
    paint();
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => paint()).observe(host);
    else setTimeout(paint, 0);
    return host;
  }

  // src/ui/form.ts
  function dialog(title, intro, body, submit) {
    const error = el("p", { class: "dlg-error", role: "alert" });
    const go = el("button", { type: "submit", class: `btn btn-primary${submit.danger ? " btn-danger" : ""}` }, submit.label);
    const cancel = el("button", { type: "button", class: "btn" }, "Cancel");
    const form = el(
      "form",
      { class: "dlg", role: "dialog", "aria-modal": "true", "aria-label": title },
      el("h2", {}, title),
      intro ? el("p", { class: "note" }, intro) : null,
      ...body,
      error,
      el("div", { class: "dlg-buttons" }, cancel, go)
    );
    const scrim = el("div", { class: "scrim" }, form);
    const close = () => {
      scrim.remove();
      removeEventListener("keydown", onKey);
    };
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    cancel.addEventListener("click", close);
    scrim.addEventListener("click", (e) => {
      if (e.target === scrim) close();
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      error.textContent = "";
      go.disabled = true;
      submit.run().then((keepOpen) => {
        if (keepOpen !== true) close();
      }).catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        if (!/declined/.test(message)) error.textContent = message;
      }).finally(() => {
        go.disabled = false;
      });
    });
    addEventListener("keydown", onKey);
    document.body.append(scrim);
    form.querySelector("input, select")?.focus();
  }
  function field(label, control, hint = "") {
    return el("label", { class: "fld" }, el("span", { class: "fld-label" }, label), control, hint ? el("span", { class: "fld-hint" }, hint) : null);
  }
  function input(value, attrs = {}) {
    const i = el("input", { type: "text", value, spellcheck: "false", autocomplete: "off", ...attrs });
    return i;
  }
  function select(options, value) {
    const s = el("select", {});
    for (const o of options) {
      const opt = el("option", { value: o.value }, o.label);
      if (o.value === value) opt.selected = true;
      s.append(opt);
    }
    return s;
  }
  function check(label, on, hint = "") {
    const box = el("input", { type: "checkbox" });
    box.checked = on;
    return { node: el("label", { class: "fld fld-check" }, box, el("span", {}, label), hint ? el("span", { class: "fld-hint" }, hint) : null), box };
  }
  function need(value, what) {
    const v = value.trim();
    if (!v) throw new Error(`${what} is needed.`);
    return v;
  }
  function needName(value, what) {
    const v = need(value, what);
    if (!validName(v)) throw new Error(`${what} must be lowercase letters, digits and dashes, and start and end with a letter or digit.`);
    return v;
  }

  // src/ui/protect.ts
  async function loadProtect() {
    const lists = emptyProtect();
    try {
      lists.apps = await k8sdockside.list({ kind: P_APPS });
      lists.served = true;
    } catch {
      return lists;
    }
    const restore2 = (kind) => maybeList({ kind: RESTORE_KINDS[kind] }).then((items) => items.map((item) => ({ kind, item })));
    const [vaults, snapshots, backups, schedules, r1, r2, r3, r4, mirrors, classes, pods] = await Promise.all([
      maybeList({ kind: P_VAULTS }),
      maybeList({ kind: P_SNAPSHOTS }),
      maybeList({ kind: P_BACKUPS }),
      maybeList({ kind: P_SCHEDULES }),
      restore2("SnapshotRestore"),
      restore2("BackupRestore"),
      restore2("SnapshotInplaceRestore"),
      restore2("BackupInplaceRestore"),
      maybeList({ kind: P_MIRRORS }),
      maybeList({ kind: SNAPSHOT_CLASSES }),
      maybeList({ kind: PODS, selector: PROTECT_SELECTOR })
    ]);
    Object.assign(lists, {
      vaults,
      snapshots,
      backups,
      schedules,
      restores: [...r1, ...r2, ...r3, ...r4],
      mirrors,
      snapshotClasses: classes,
      controllerPods: pods
    });
    return lists;
  }
  function ago(ms, now = Date.now()) {
    if (!ms) return "—";
    const s = Math.max(0, Math.round((now - ms) / 1e3));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 172800) return `${Math.round(s / 3600)}h ago`;
    return `${Math.round(s / 86400)}d ago`;
  }
  function exposure(ms) {
    if (!Number.isFinite(ms)) return "none";
    const h = ms / 36e5;
    if (h < 1) return `${Math.max(1, Math.round(ms / 6e4))}m`;
    if (h < 48) return `${Math.round(h)}h`;
    return `${Math.round(h / 24)}d`;
  }
  var LEVEL_WORD = {
    protected: "Protected",
    "snapshots-only": "Partly protected",
    unprotected: "Not protected yet",
    failing: "Failing"
  };
  function levelPill(a) {
    return pill(LEVEL_WORD[a.level], a.tone, a.reported ? `Protect reports: ${a.reported}` : "");
  }
  function btn(label, onClick, primary = false, title = "") {
    const b = el("button", { type: "button", class: primary ? "btn btn-primary" : "btn", ...title ? { title } : {} }, label);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  }
  function pointStrip(points, opts = {}) {
    const days = opts.days ?? 14;
    const W = opts.width ?? 360;
    const H = 46;
    const now = opts.now ?? Date.now();
    const from = now - days * 864e5;
    const x = (t) => 6 + (t - from) / (now - from) * (W - 12);
    const s = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "pstrip", role: "img", "aria-label": `${points.length} recovery points in the last ${days} days` });
    s.append(svgEl("line", { x1: 6, x2: W - 6, y1: H / 2, y2: H / 2, class: "pstrip-axis" }));
    for (let d = 0; d <= days; d += 7) {
      const tx = x(now - d * 864e5);
      s.append(svgEl("line", { x1: tx, x2: tx, y1: H / 2 - 4, y2: H / 2 + 4, class: "pstrip-tick" }));
    }
    const shown = points.filter((p) => p.at >= from);
    const newest = shown.find((p) => p.done);
    if (newest) s.append(svgEl("rect", { x: x(newest.at), y: H / 2 - 12, width: Math.max(0, x(now) - x(newest.at)), height: 24, class: "pstrip-gap" }));
    for (const p of shown.slice().reverse()) {
      const cx = x(p.at);
      const title = svgEl("title", {}, `${p.kind} ${p.name} · ${p.state} · ${new Date(p.at).toLocaleString()}`);
      const mark = p.kind === "Snapshot" ? svgEl("circle", { cx, cy: H / 2 - 9, r: 4, class: `pstrip-mark t-${p.tone || "none"}` }) : svgEl("rect", { x: cx - 4, y: H / 2 + 5, width: 8, height: 8, rx: 2, class: `pstrip-mark t-${p.tone || "none"}` });
      mark.append(title);
      s.append(mark);
    }
    s.append(svgEl("text", { x: 6, y: H - 1, class: "pstrip-label" }, `${days}d ago`), svgEl("text", { x: W - 6, y: H - 1, class: "pstrip-label", "text-anchor": "end" }, "now"));
    return s;
  }
  function scheduleChip(s, onToggle) {
    const keep = [s.keepSnapshots ? `${s.keepSnapshots} snapshots` : "", s.keepBackups ? `${s.keepBackups} backups` : ""].filter(Boolean).join(", ");
    const chip = el(
      "span",
      { class: `sched${s.enabled ? "" : " off"}${s.error ? " failed" : ""}`, title: s.error || `${s.name}${keep ? ` · keeps ${keep}` : ""}${s.vault ? ` · to ${s.vault}` : ""}` },
      icon("clock"),
      el("span", {}, s.when),
      keep ? el("span", { class: "faint" }, `· keep ${keep}`) : null
    );
    if (onToggle) {
      const t = el("button", { type: "button", class: "sched-toggle", title: s.enabled ? "Pause this schedule" : "Turn this schedule back on" }, s.enabled ? "Pause" : "Resume");
      t.addEventListener("click", (e) => {
        e.stopPropagation();
        onToggle(s);
      });
      chip.append(t);
    }
    return chip;
  }
  function appCard(a, actions, now = Date.now()) {
    const ref = { kind: P_APPS, namespace: a.namespace, name: a.name };
    const head = el(
      "div",
      { class: "papp-head" },
      el("span", { class: `papp-icon t-${a.tone || "none"}` }, icon("shield")),
      el(
        "div",
        { class: "papp-title" },
        el("button", { type: "button", class: "link-name", title: `Open ${a.name}` }, a.name),
        el("div", { class: "faint" }, a.namespaces.length ? `covers ${a.namespaces.join(", ")}` : `in ${a.namespace}`)
      ),
      levelPill(a)
    );
    head.querySelector("button")?.addEventListener("click", () => void k8sdockside.open(ref));
    const kv = el(
      "div",
      { class: "kv" },
      el("div", {}, el("div", { class: `kv-value tone-${a.tone}` }, exposure(a.exposureMs)), el("div", { class: "kv-label" }, "since the last recovery point")),
      el("div", {}, el("div", { class: "kv-value" }, a.lastBackup ? ago(a.lastBackup.at, now) : "—"), el("div", { class: "kv-label" }, "last backup")),
      el("div", {}, el("div", { class: "kv-value" }, String(a.volumes)), el("div", { class: "kv-label" }, a.bytes ? `volumes · ${size(a.bytes)}` : "volumes"))
    );
    const running = a.points.filter((p) => !p.done && p.tone === "info");
    const progress = running.length ? el(
      "div",
      { class: "papp-running" },
      ...running.map(
        (p) => el(
          "div",
          { class: "run-row" },
          el("span", { class: "spin", "aria-hidden": "true" }),
          el("span", {}, `${p.kind} ${p.name}`),
          p.progress >= 0 ? el("span", { class: "run-bar" }, el("span", { class: "run-fill", style: `width:${Math.round(p.progress * 100)}%` })) : el("span", { class: "faint" }, p.state.toLowerCase()),
          p.progress >= 0 ? el("span", { class: "faint" }, `${Math.round(p.progress * 100)}%`) : null
        )
      )
    ) : null;
    const schedules = el("div", { class: "scheds" }, ...a.schedules.map((s) => scheduleChip(s, actions.toggle)));
    if (!a.schedules.length) schedules.append(el("span", { class: "faint" }, "No schedule."));
    const buttons = el(
      "div",
      { class: "papp-buttons" },
      btn("Snapshot now", () => actions.snapshot(a), false, "A snapshot on the same storage: quick, but it does not survive losing that storage."),
      btn("Back up now", () => actions.backup(a), a.level !== "protected", "A copy in the vault: survives losing the cluster or the array."),
      btn(a.schedules.length ? "Add a schedule" : "Schedule", () => actions.schedule(a), !a.schedules.length && a.level !== "failing"),
      btn("Restore…", () => actions.restore(a), false, a.points.some((p) => p.done) ? "" : "There is nothing to restore from yet")
    );
    const restoreButton = buttons.lastElementChild;
    if (!a.points.some((p) => p.done)) restoreButton.disabled = true;
    return el(
      "section",
      { class: `card papp t-${a.tone || "none"}` },
      head,
      el("p", { class: "papp-sentence" }, a.sentence),
      kv,
      el(
        "div",
        { class: "papp-strip" },
        responsive(el("div", { class: "pstrip-host" }), (width) => pointStrip(a.points, { now, width })),
        el("div", { class: "pstrip-key faint" }, el("span", { class: "key-dot" }), "snapshot", el("span", { class: "key-sq" }), "backup")
      ),
      progress,
      schedules,
      buttons
    );
  }
  async function create(kind, namespace, object) {
    const made = await k8sdockside.create({ kind, namespace, object });
    return made.name;
  }
  function vaultChoice(view, preferred = "") {
    const vaults = view.vaults.slice().sort((a, b) => (a.tone === "ok" ? 0 : 1) - (b.tone === "ok" ? 0 : 1));
    const s = select(
      vaults.map((v) => ({ value: v.name, label: `${v.name} · ${v.provider}${v.bucket ? ` · ${v.bucket}` : ""}${v.tone === "ok" ? "" : ` (${v.state.toLowerCase()})`}` })),
      preferred || vaults[0]?.name || ""
    );
    return s;
  }
  function noVault(view, then) {
    if (view.vaults.length) return false;
    dialog(
      "A vault comes first",
      "Every snapshot and backup writes to an AppVault: backups keep their data there, and snapshots keep the record of what they captured. Add one, then come back to this.",
      [],
      {
        label: "Add a vault",
        run: async () => {
          setTimeout(() => vaultForm(view, then), 0);
        }
      }
    );
    return true;
  }
  function vaultForm(view, done) {
    const providers = [
      { value: "OntapS3", label: "ONTAP S3" },
      { value: "StorageGridS3", label: "StorageGRID" },
      { value: "GenericS3", label: "Generic S3 (MinIO, Ceph…)" },
      { value: "AWS", label: "Amazon S3" },
      { value: "Azure", label: "Azure Blob" },
      { value: "GCP", label: "Google Cloud Storage" }
    ];
    const name = input(view.vaults.length ? "" : "backup-vault", { placeholder: "backup-vault" });
    const provider = select(providers, "OntapS3");
    const bucket = input("", { placeholder: "trident-protect" });
    const endpoint = input("", { placeholder: "s3.example.com" });
    const account = input("", { placeholder: "storage account" });
    const project = input("", { placeholder: "my-project" });
    const secure = check("Use TLS", true);
    const skip = check("Skip certificate checks", false, "For a self-signed endpoint in a lab. Not for production.");
    const secret = input("", { placeholder: "backup-vault-credentials" });
    const command = el("pre", { class: "cmd" });
    const keysNote = el("span", { class: "fld-hint" });
    const form = () => ({
      name: name.value.trim(),
      namespace: view.namespace,
      provider: provider.value,
      bucket: bucket.value.trim(),
      endpoint: endpoint.value.trim(),
      account: account.value.trim(),
      project: project.value.trim(),
      secure: secure.box.checked,
      skipCertValidation: skip.box.checked,
      secret: secret.value.trim() || `${name.value.trim() || "backup-vault"}-credentials`
    });
    const rows = {
      endpoint: field("Endpoint", endpoint, "Host and port of the S3 service, without https://"),
      account: field("Storage account", account),
      project: field("Project ID", project),
      tls: el("div", { class: "fld-row" }, secure.node, skip.node)
    };
    const sync = () => {
      const f = form();
      const p = f.provider;
      rows.endpoint.hidden = p === "GCP";
      rows.account.hidden = p !== "Azure";
      rows.project.hidden = p !== "GCP";
      rows.tls.hidden = p === "Azure" || p === "GCP";
      secret.placeholder = `${f.name || "backup-vault"}-credentials`;
      keysNote.textContent = `It needs the key${secretKeys(p).length > 1 ? "s" : ""} ${secretKeys(p).map((k) => k.key).join(" and ")}.`;
      command.textContent = secretCommand(f);
    };
    for (const c of [name, provider, bucket, endpoint, secret, secure.box, skip.box]) c.addEventListener("input", sync);
    provider.addEventListener("change", sync);
    sync();
    dialog(
      "Add a vault",
      `An AppVault is the object-store bucket Protect writes backups and snapshot records to. It is kept in ${view.namespace}, beside Protect.`,
      [
        field("Name", name),
        field("Provider", provider),
        field("Bucket", bucket),
        rows.endpoint,
        rows.account,
        rows.project,
        rows.tls,
        el(
          "div",
          { class: "fld" },
          el("span", { class: "fld-label" }, "Credentials"),
          secret,
          keysNote,
          el("span", { class: "fld-hint" }, "This page cannot read or write Secrets, so make this one yourself first:"),
          command
        )
      ],
      {
        label: "Add the vault",
        run: async () => {
          const f = form();
          needName(f.name, "A name");
          need(f.bucket, "The bucket");
          if (f.provider !== "GCP" && f.provider !== "Azure") need(f.endpoint, "The endpoint");
          if (f.provider === "Azure") need(f.account, "The storage account");
          if (f.provider === "GCP") need(f.project, "The project ID");
          needName(f.secret, "The Secret’s name");
          await create(P_VAULTS, f.namespace, vaultObject(f));
          done();
        }
      }
    );
  }
  function protectForm(view, namespace, done) {
    const name = input(namespace);
    const withSchedule = check("Back it up every night", view.vaults.length > 0, view.vaults.length ? "A daily schedule: keeps 7 snapshots and 14 backups, and runs once now." : "Add a vault first to back up.");
    if (!view.vaults.length) withSchedule.box.disabled = true;
    const vault2 = view.vaults.length ? vaultChoice(view) : null;
    dialog(
      `Protect ${namespace}`,
      `An Application tells Protect what to capture: here, everything in ${namespace}, its volumes and its Kubernetes objects. It is kept in ${namespace} itself.`,
      [field("Application name", name), withSchedule.node, vault2 ? field("Vault", vault2) : null].filter(Boolean),
      {
        label: "Protect it",
        run: async () => {
          const app = { name: needName(name.value, "A name"), namespace };
          await create(P_APPS, namespace, applicationObject(app.name, namespace));
          if (withSchedule.box.checked && vault2) {
            const form = { granularity: "Daily", minute: 0, hour: 2, dayOfWeek: 0, dayOfMonth: 1, keepSnapshots: 7, keepBackups: 14, dataMover: "Kopia", runNow: true };
            await create(P_SCHEDULES, namespace, scheduleObject(app, vault2.value, form));
          }
          done();
        }
      }
    );
  }
  function pointForm(kind, view, a, done) {
    if (noVault(view, done)) return;
    const preferred = a.schedules.find((s) => s.vault)?.vault ?? "";
    const vault2 = vaultChoice(view, preferred);
    const mover = select(
      [
        { value: "Kopia", label: "Kopia (default)" },
        { value: "Restic", label: "Restic" }
      ],
      "Kopia"
    );
    dialog(
      kind === "Snapshot" ? `Snapshot ${a.name}` : `Back up ${a.name}`,
      kind === "Snapshot" ? `A snapshot of every volume in ${a.namespaces.join(", ") || a.namespace}, on the array itself, and a record of the Kubernetes objects in the vault. Quick, but it is lost with the array.` : `A snapshot, copied to the vault: the volumes’ data and the Kubernetes objects. It survives losing the cluster and the array. Large volumes take a while; the card shows how far it has got.`,
      [field("Vault", vault2), kind === "Backup" ? field("Data mover", mover, "How the data is copied. Kopia is Protect’s default.") : null].filter(Boolean),
      {
        label: kind === "Snapshot" ? "Take the snapshot" : "Start the backup",
        run: async () => {
          const object = kind === "Snapshot" ? snapshotObject(a, vault2.value) : backupObject(a, vault2.value, mover.value);
          await create(kind === "Snapshot" ? P_SNAPSHOTS : P_BACKUPS, a.namespace, object);
          done();
        }
      }
    );
  }
  function scheduleForm(view, a, done) {
    if (noVault(view, done)) return;
    const granularity = select(
      [
        { value: "Hourly", label: "Every hour" },
        { value: "Daily", label: "Every day" },
        { value: "Weekly", label: "Every week" },
        { value: "Monthly", label: "Every month" }
      ],
      "Daily"
    );
    const time2 = input("02:00", { type: "time" });
    const minute = input("0", { type: "number", min: "0", max: "59" });
    const weekday = select(
      ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => ({ value: String(i), label: d })),
      "0"
    );
    const monthday = input("1", { type: "number", min: "1", max: "31" });
    const snaps = input("7", { type: "number", min: "0", max: "1000" });
    const backups = input("14", { type: "number", min: "0", max: "1000" });
    const vault2 = vaultChoice(view);
    const runNow = check("Run once now as well", true);
    const rows = {
      time: field("At", time2, "In the cluster’s time zone (usually UTC)."),
      minute: field("Minute past the hour", minute),
      weekday: field("On", weekday),
      monthday: field("On day", monthday)
    };
    const sync = () => {
      const g = granularity.value;
      rows.time.hidden = g === "Hourly";
      rows.minute.hidden = g !== "Hourly";
      rows.weekday.hidden = g !== "Weekly";
      rows.monthday.hidden = g !== "Monthly";
    };
    granularity.addEventListener("change", sync);
    sync();
    dialog(
      `Schedule ${a.name}`,
      "Each run takes a snapshot and, if any are kept, a backup. Older ones are deleted beyond the number kept.",
      [field("How often", granularity), rows.time, rows.minute, rows.weekday, rows.monthday, el("div", { class: "fld-row" }, field("Keep snapshots", snaps), field("Keep backups", backups)), field("Vault", vault2), runNow.node],
      {
        label: "Add the schedule",
        run: async () => {
          const [h, m] = time2.value.split(":").map(Number);
          const form = {
            granularity: granularity.value,
            hour: h || 0,
            minute: granularity.value === "Hourly" ? Number(minute.value) || 0 : m || 0,
            dayOfWeek: Number(weekday.value),
            dayOfMonth: Number(monthday.value) || 1,
            keepSnapshots: Math.max(0, Number(snaps.value) || 0),
            keepBackups: Math.max(0, Number(backups.value) || 0),
            dataMover: "Kopia",
            runNow: runNow.box.checked
          };
          if (!form.keepSnapshots && !form.keepBackups) throw new Error("Keep at least one snapshot or one backup, or the schedule makes nothing.");
          await create(P_SCHEDULES, a.namespace, scheduleObject(a, vault2.value, form));
          done();
        }
      }
    );
  }
  function restoreForm(a, namespaces, done, now = Date.now()) {
    const points = a.points.filter((p) => p.done && p.archivePath);
    if (!points.length) {
      dialog(`Restore ${a.name}`, "There is nothing to restore from: no snapshot or backup of this application has completed yet.", [], { label: "Close", run: async () => void 0 });
      return;
    }
    let chosen = points[0];
    const list = el("div", { class: "points", role: "radiogroup", "aria-label": "Recovery point" });
    points.slice(0, 30).forEach((p, i) => {
      const radio = el("input", { type: "radio", name: "point", value: String(i) });
      radio.checked = i === 0;
      radio.addEventListener("change", () => {
        chosen = p;
      });
      list.append(
        el(
          "label",
          { class: "point" },
          radio,
          el("span", { class: `pkind ${p.kind === "Backup" ? "is-backup" : ""}` }, p.kind),
          el("span", { class: "mono" }, p.name),
          el("span", { class: "faint" }, `${new Date(p.at).toLocaleString()} · ${ago(p.at, now)}${p.bytes ? ` · ${size(p.bytes)}` : ""}`)
        )
      );
    });
    const source = a.namespaces[0] ?? a.namespace;
    const mode = select(
      [
        { value: "copy", label: "Into a new namespace, beside the original" },
        { value: "inplace", label: "In place, over the application as it is now" }
      ],
      "copy"
    );
    const target = input(`${source}-restore`);
    const confirm = input("", { placeholder: a.name });
    const warn = el("p", { class: "dlg-warn" }, `This replaces what is in ${a.namespaces.join(", ") || a.namespace} now with the recovery point. Anything written since then is lost. Type ${a.name} to go on.`);
    const rows = { target: field("Namespace", target, "Made for you if it does not exist."), confirm: field("Type the application’s name", confirm) };
    const sync = () => {
      const inplace = mode.value === "inplace";
      rows.target.hidden = inplace;
      rows.confirm.hidden = !inplace;
      warn.hidden = !inplace;
    };
    mode.addEventListener("change", sync);
    sync();
    dialog(`Restore ${a.name}`, "Pick a recovery point, and where it should go.", [list, field("Restore", mode), rows.target, warn, rows.confirm], {
      label: "Restore",
      danger: true,
      run: async () => {
        const inPlace = mode.value === "inplace";
        if (inPlace && confirm.value.trim() !== a.name) throw new Error(`Type ${a.name} to restore over it.`);
        const ns = inPlace ? source : needName(target.value, "The namespace");
        if (!inPlace && namespaces.length && !namespaces.includes(ns)) {
          await create("namespaces", "", { apiVersion: "v1", kind: "Namespace", metadata: { name: ns } });
        }
        const { kind, object } = restoreObject(chosen, { inPlace, namespace: ns });
        await create(RESTORE_KINDS[kind], ns, object);
        done();
      }
    });
  }
  async function deletePoint(p) {
    try {
      await k8sdockside.run(p.kind === "Snapshot" ? "delete-protect-snapshot" : "delete-protect-backup", { namespace: p.namespace, name: p.name });
      return true;
    } catch (err) {
      if (err instanceof Error && /declined/.test(err.message)) return false;
      throw err;
    }
  }
  async function toggleSchedule(s) {
    try {
      await k8sdockside.patch({ kind: P_SCHEDULES, namespace: s.namespace, name: s.name, patch: { spec: { enabled: !s.enabled } } });
    } catch (err) {
      if (!(err instanceof Error && /declined/.test(err.message))) throw err;
    }
  }
  function activity(view, onDelete, limit = 12, now = Date.now()) {
    const rows = [];
    for (const p of view.points.slice(0, limit * 2)) {
      const del = onDelete && p.done ? el("button", { type: "button", class: "icon-btn", title: `Delete ${p.name}`, "aria-label": `Delete ${p.name}` }, "×") : null;
      del?.addEventListener("click", (e) => {
        e.stopPropagation();
        onDelete?.(p);
      });
      const row = el(
        "li",
        { class: "act-row" },
        el("span", { class: `act-kind t-${p.tone || "none"}` }, icon(p.kind === "Snapshot" ? "snapshot" : "cloud")),
        el("div", { class: "act-main" }, el("div", {}, el("strong", {}, p.app || p.namespace), " ", el("span", { class: "faint" }, `${p.kind.toLowerCase()} · ${p.namespace}`)), p.error ? el("div", { class: "act-error" }, p.error) : el("div", { class: "faint mono" }, p.name)),
        !p.done && p.progress >= 0 ? el("span", { class: "run-bar" }, el("span", { class: "run-fill", style: `width:${Math.round(p.progress * 100)}%` })) : null,
        pill(p.state, p.tone),
        el("span", { class: "faint act-age" }, ago(p.at, now)),
        del
      );
      clickable(row, () => void k8sdockside.open({ kind: p.kind === "Snapshot" ? P_SNAPSHOTS : P_BACKUPS, namespace: p.namespace, name: p.name }), `${p.kind} ${p.name}`);
      rows.push({ at: p.at, node: row });
    }
    for (const r of view.restores.slice(0, limit)) {
      const row = el(
        "li",
        { class: "act-row" },
        el("span", { class: `act-kind t-${r.tone || "none"}` }, icon("mirror")),
        el("div", { class: "act-main" }, el("div", {}, el("strong", {}, r.inPlace ? "Restore in place" : `Restore into ${r.to}`), " ", el("span", { class: "faint" }, `from ${r.from}`)), r.error ? el("div", { class: "act-error" }, r.error) : el("div", { class: "faint mono" }, r.name)),
        pill(r.state, r.tone),
        el("span", { class: "faint act-age" }, ago(r.at, now))
      );
      clickable(row, () => void k8sdockside.open({ kind: RESTORE_KINDS[r.kind], namespace: r.namespace, name: r.name }), r.name);
      rows.push({ at: r.at, node: row });
    }
    rows.sort((x, y) => y.at - x.at);
    if (!rows.length) return nothing("Nothing yet. Snapshots, backups and restores appear here as they run.", "clock");
    return el("ul", { class: "act" }, ...rows.slice(0, limit).map((r) => r.node));
  }
  function vaultCards(view) {
    if (!view.vaults.length) return nothing("No vault yet. Backups need one, and so does every snapshot’s record.", "cloud");
    return el(
      "div",
      { class: "vaults" },
      ...view.vaults.map((v) => {
        const c = el(
          "div",
          { class: `vault t-${v.tone || "none"}` },
          el("span", { class: "vault-icon" }, icon("cloud")),
          el(
            "div",
            { class: "vault-main" },
            el("div", {}, el("strong", {}, v.name), " ", el("span", { class: "faint" }, v.provider)),
            el("div", { class: "mono faint" }, [v.bucket, v.endpoint].filter(Boolean).join(" @ ")),
            v.error ? el("div", { class: "act-error" }, v.error) : el("div", { class: "faint" }, `${plural(v.points, "recovery point")}${v.secrets.length ? ` · credentials from ${v.secrets.join(", ")}` : ""}`)
          ),
          pill(v.state, v.tone)
        );
        return clickable(c, () => void k8sdockside.open({ kind: P_VAULTS, namespace: v.namespace, name: v.name }), v.name);
      })
    );
  }

  // src/pages/protect.ts
  var REFRESH = 1e4;
  var DOCS = "https://docs.netapp.com/us-en/trident/trident-protect/learn-about-trident-protect.html";
  var INSTALL = "https://docs.netapp.com/us-en/trident/trident-protect/trident-protect-installation.html";
  start("page", async (ctx) => {
    replace(byId("head"), heading("Protection", `Snapshots, backups and restores with Trident Protect, in ${ctx.contextName}`));
    const body = byId("body");
    const failure = el("p", { class: "refresh-failure" });
    let view = null;
    let namespaces = [];
    const refresh = async () => {
      const [lists, protect] = await Promise.all([loadLists(["volumes", "pvs", "claims"]), loadProtect()]);
      namespaces = await k8sdockside.namespaces().catch(() => []);
      failure.textContent = "";
      document.getElementById("first")?.remove();
      const inv = inventory(lists);
      view = protectView(protect, workloadsOf(inv.volumes));
      draw(view);
    };
    const soon = () => setTimeout(() => void refresh().catch(() => void 0), 800);
    const actions = {
      snapshot: (a) => view && pointForm("Snapshot", view, a, soon),
      backup: (a) => view && pointForm("Backup", view, a, soon),
      schedule: (a) => view && scheduleForm(view, a, soon),
      restore: (a) => restoreForm(a, namespaces, soon),
      toggle: (s) => void toggleSchedule(s).then(soon, (err) => failure.textContent = String(err))
    };
    const draw = (v) => {
      if (!v.installed) {
        replace(body, failure, notInstalled());
        return;
      }
      replace(
        body,
        failure,
        hero(v),
        tiles(v),
        v.steps.every((s) => s.done) ? null : gettingStarted(v, soon, actions),
        unprotected(v, soon),
        apps(v, actions),
        el(
          "div",
          { class: "grid grid-wide" },
          card("Activity", "Snapshots, backups and restores, newest first. Click one to open it.", [
            activity(
              v,
              (p) => void deletePoint(p).then(
                (gone) => gone && soon(),
                (err) => failure.textContent = String(err)
              )
            )
          ], { icon: "clock" }),
          card("Vaults", "The object-store buckets recovery points are kept in.", [vaultCards(v)], {
            icon: "cloud",
            actions: [button2("Add a vault", () => vaultForm(v, soon))]
          })
        )
      );
    };
    const stop = every(REFRESH, refresh, (err) => {
      failure.textContent = err instanceof Error ? err.message : String(err);
    });
    addEventListener("pagehide", stop);
  });
  function button2(label, onClick, primary = false) {
    const b = el("button", { type: "button", class: primary ? "btn btn-primary" : "btn" }, label);
    b.addEventListener("click", onClick);
    return b;
  }
  function notInstalled() {
    return card(
      "Trident Protect is not installed here",
      "Protect is NetApp’s data protection for Kubernetes: it snapshots and backs up whole applications, their volumes and their Kubernetes objects, and restores them, in place or somewhere else. It is a separate Helm chart beside Trident.",
      [
        el("pre", { class: "cmd" }, "helm repo add netapp-trident-protect https://netapp.github.io/trident-protect-helm-chart\nhelm install trident-protect netapp-trident-protect/trident-protect \\\n  --set clusterName=<a name for this cluster> \\\n  --create-namespace --namespace trident-protect"),
        el(
          "div",
          { class: "hero-meta" },
          button2("How to install it", () => void k8sdockside.openUrl(INSTALL), true),
          button2("What it does", () => void k8sdockside.openUrl(DOCS))
        )
      ],
      { icon: "shield" }
    );
  }
  function verdict(v) {
    const failing = v.apps.filter((a) => a.level === "failing");
    const total = v.workloads.length;
    if (failing.length) return { word: "Failing", tone: "error", sentence: `${plural(failing.length, "application")} could not be snapshotted or backed up: ${failing.map((a) => a.name).join(", ")}.` };
    if (!v.apps.length) return { word: "Not protected", tone: "warn", sentence: total ? `Protect is installed, but nothing is protected yet. ${plural(total, "namespace")} hold Trident volumes.` : "Protect is installed, but nothing is protected yet." };
    if (v.unprotected.length) return { word: "Partly protected", tone: "warn", sentence: `${v.covered} of ${total} namespaces with Trident volumes are covered. ${v.unprotected.map((w) => w.namespace).join(", ")} ${v.unprotected.length === 1 ? "is" : "are"} not.` };
    const weak = v.apps.filter((a) => a.level !== "protected" || a.tone !== "ok");
    if (weak.length) return { word: "Needs attention", tone: "warn", sentence: `Every namespace is covered, but ${weak.map((a) => a.name).join(", ")} ${weak.length === 1 ? "is" : "are"} not backed up on a schedule, or ${weak.length === 1 ? "is" : "are"} behind.` };
    return { word: "Protected", tone: "ok", sentence: `Every namespace with Trident volumes is backed up on a schedule. The oldest newest-recovery-point is ${exposure(Math.max(...v.apps.map((a) => a.exposureMs)))} old.` };
  }
  function hero(v) {
    const verdictNow = verdict(v);
    const coverage = v.workloads.length ? Math.round(v.covered / v.workloads.length * 100) : 0;
    const scheduled = v.apps.length ? Math.round(v.apps.filter((a) => a.schedules.some((s) => s.enabled)).length / v.apps.length * 100) : 0;
    const fresh = v.apps.length ? Math.round(v.apps.filter((a) => a.tone === "ok").length / v.apps.length * 100) : 0;
    return el(
      "section",
      { class: "hero" },
      el(
        "div",
        { class: `hero-main t-${verdictNow.tone}` },
        el("div", { class: "hero-verdict" }, el("span", { class: `hero-word tone-${verdictNow.tone}` }, verdictNow.word), pill(v.controllerReady ? "controller ready" : "controller not ready", v.controllerReady ? "ok" : "error")),
        el("p", { class: "hero-sentence" }, verdictNow.sentence),
        el("div", { class: "hero-meta" }, v.version ? pill(`Trident Protect ${v.version}`, "info") : null, pill(`namespace ${v.namespace}`, ""), v.snapshotClass ? pill(`snapshot class ${v.snapshotClass}`, "") : pill("no Trident snapshot class", "warn"))
      ),
      el(
        "div",
        { class: "hero-cell" },
        gauge(coverage, coverage === 100 ? "ok" : coverage ? "warn" : "error", `${v.covered}/${v.workloads.length}`, "namespaces covered"),
        gauge(scheduled, scheduled === 100 ? "ok" : "warn", `${scheduled}%`, "on a schedule"),
        gauge(fresh, fresh === 100 ? "ok" : "warn", `${fresh}%`, "up to date")
      )
    );
  }
  function tiles(v) {
    const done = v.points.filter((p) => p.done);
    const day = Date.now() - 864e5;
    const recent = v.points.filter((p) => p.at >= day);
    const failed = recent.filter((p) => p.tone === "error").length;
    const running = v.points.filter((p) => !p.done && p.tone === "info").length + v.restores.filter((r) => r.tone === "info").length;
    const worst = v.apps.length ? Math.max(...v.apps.map((a) => a.exposureMs)) : Infinity;
    const protectedBytes = v.apps.reduce((n, a) => n + a.bytes, 0);
    return el(
      "div",
      { class: "stats" },
      stat({ icon: "shield", label: "Applications", value: String(v.apps.length), note: protectedBytes ? `${size(protectedBytes)} of Trident volumes` : "none yet" }),
      stat({ icon: "clock", label: "Oldest exposure", value: v.apps.length ? exposure(worst) : "—", note: "worst-off application", tone: !v.apps.length ? void 0 : Number.isFinite(worst) && worst < 2 * 864e5 ? "ok" : "warn" }),
      stat({ icon: "snapshot", label: "Snapshots", value: String(done.filter((p) => p.kind === "Snapshot").length), note: "on the array" }),
      stat({ icon: "cloud", label: "Backups", value: String(done.filter((p) => p.kind === "Backup").length), note: v.vaults.length ? `in ${plural(v.vaults.length, "vault")}` : "no vault yet" }),
      stat({ icon: "chart", label: "Last 24 hours", value: String(recent.length), note: failed ? `${failed} failed` : "runs, none failed", tone: failed ? "error" : void 0 }),
      stat({ icon: "gauge", label: "Running now", value: String(running), note: running ? "see Activity" : "idle" })
    );
  }
  function gettingStarted(v, done, actions) {
    const doIt = {
      vault: button2("Add a vault", () => vaultForm(v, done), true),
      application: v.unprotected[0] ? button2(`Protect ${v.unprotected[0].namespace}`, () => protectForm(v, v.unprotected[0]?.namespace ?? "", done), true) : void 0,
      schedule: v.apps[0] ? button2(`Schedule ${v.apps[0].name}`, () => actions.schedule(v.apps[0]), true) : void 0,
      "snapshot-class": button2("Read about snapshot classes", () => void k8sdockside.openUrl("https://docs.netapp.com/us-en/trident/trident-use/vol-snapshots.html"))
    };
    const next = v.steps.find((s) => !s.done);
    return card(
      "Getting started",
      "What protection needs, in order. Each step’s button does it; the page ticks it off once the cluster shows it is done.",
      [
        el(
          "ol",
          { class: "steps" },
          ...v.steps.map(
            (s, i) => el(
              "li",
              { class: `step${s.done ? " done" : ""}${s === next ? " next" : ""}` },
              el("span", { class: "step-mark" }, s.done ? icon("check") : String(i + 1)),
              el("div", { class: "step-main" }, el("strong", {}, s.title), el("div", { class: "note" }, s.detail)),
              !s.done ? doIt[s.id] ?? null : null
            )
          )
        )
      ],
      { icon: "check", className: "getting-started" }
    );
  }
  function unprotected(v, done) {
    if (!v.unprotected.length) return null;
    const max = Math.max(1, ...v.unprotected.map((w) => w.bytes));
    return card(
      "Not protected",
      "Namespaces with Trident volumes that no Application covers. Losing one of these loses its data.",
      [
        el(
          "ul",
          { class: "unprot" },
          ...v.unprotected.map((w) => {
            const bar = el("span", { class: "unprot-bar" }, el("span", { class: "unprot-fill", style: `width:${Math.max(3, w.bytes / max * 100)}%` }));
            return el(
              "li",
              { class: "unprot-row" },
              el("span", { class: "unprot-icon" }, icon("alert")),
              el("div", { class: "unprot-main" }, el("strong", {}, w.namespace), el("span", { class: "faint" }, ` ${plural(w.volumes, "volume")} · ${size(w.bytes)}`)),
              bar,
              button2("Protect", () => protectForm(v, w.namespace, done), true)
            );
          })
        )
      ],
      { icon: "alert", className: "unprot-card" }
    );
  }
  function apps(v, actions) {
    if (!v.apps.length) return card("Applications", "", [nothing("No application is protected yet. Protect a namespace above to make the first one.", "shield")], { icon: "shield" });
    return el("div", { class: "papps" }, ...v.apps.map((a) => appCard(a, actions)));
  }
})();
