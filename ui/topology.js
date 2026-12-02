// Built by k8sdockside-plugin from src/ -- edit the TypeScript there, not this file.
"use strict";
(() => {
  // src/model/flows.ts
  var GAP = 10;
  function flows(inv, measure, height = 420, minNode = 6) {
    const weight = (bytes) => measure === "bytes" ? bytes : 1;
    const left = /* @__PURE__ */ new Map();
    const mid = /* @__PURE__ */ new Map();
    const right = /* @__PURE__ */ new Map();
    const linkA = /* @__PURE__ */ new Map();
    const linkB = /* @__PURE__ */ new Map();
    const backendOf = new Map(inv.backends.map((b) => [b.key, b]));
    for (const v of inv.volumes) {
      const w = weight(v.bytes);
      if (w <= 0) continue;
      const sc = `sc:${v.storageClass || "(no class)"}`;
      const be = `be:${v.backendKey || "(no backend)"}`;
      const ns = `ns:${v.claim?.namespace || "(unclaimed)"}`;
      left.set(sc, (left.get(sc) ?? 0) + w);
      mid.set(be, (mid.get(be) ?? 0) + w);
      right.set(ns, (right.get(ns) ?? 0) + w);
      linkA.set(`${sc}|${be}`, (linkA.get(`${sc}|${be}`) ?? 0) + w);
      linkB.set(`${be}|${ns}`, (linkB.get(`${be}|${ns}`) ?? 0) + w);
    }
    const total = [...mid.values()].reduce((a, b) => a + b, 0);
    if (total === 0) return { nodes: [], links: [], height, total: 0 };
    const nodes = [];
    const place = (column, values) => {
      const sorted = [...values.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const usable = height - GAP * Math.max(0, sorted.length - 1);
      const raw = sorted.map(([, v]) => v / total * usable);
      const short = raw.filter((h) => h < minNode).length;
      const spare = usable - short * minNode;
      const big = raw.filter((h) => h >= minNode).reduce((a, b) => a + b, 0);
      let y = 0;
      sorted.forEach(([id, value], i) => {
        const r = raw[i] ?? 0;
        const h = r < minNode ? minNode : big > 0 ? r / big * spare : minNode;
        const backend = column === 1 ? backendOf.get(id.slice(3)) : void 0;
        nodes.push({
          id,
          column,
          label: column === 1 ? backend?.name ?? "no backend" : id.slice(3),
          value,
          color: backend ? backend.color : -1,
          tone: backend ? backend.tone : "",
          y,
          h
        });
        y += h + GAP;
      });
    };
    place(0, left);
    place(1, mid);
    place(2, right);
    const byId2 = new Map(nodes.map((n) => [n.id, n]));
    const outCursor = /* @__PURE__ */ new Map();
    const inCursor = /* @__PURE__ */ new Map();
    const links = [];
    const build = (map, viaSide) => {
      const entries = [...map.entries()].map(([key, value]) => {
        const [from = "", to = ""] = key.split("|");
        return { from, to, value };
      });
      entries.sort((a, b) => (byId2.get(a.from)?.y ?? 0) - (byId2.get(b.from)?.y ?? 0) || (byId2.get(a.to)?.y ?? 0) - (byId2.get(b.to)?.y ?? 0));
      for (const e of entries) {
        const a = byId2.get(e.from);
        const b = byId2.get(e.to);
        if (!a || !b) continue;
        const wa = e.value / a.value * a.h;
        const wb = e.value / b.value * b.h;
        const w = Math.min(wa, wb);
        const sy = a.y + (outCursor.get(a.id) ?? 0) + wa / 2;
        const ty = b.y + (inCursor.get(b.id) ?? 0) + wb / 2;
        outCursor.set(a.id, (outCursor.get(a.id) ?? 0) + wa);
        inCursor.set(b.id, (inCursor.get(b.id) ?? 0) + wb);
        const via = viaSide === "to" ? b : a;
        links.push({ from: e.from, to: e.to, value: e.value, via: via.id, color: via.color, sy, ty, w: Math.max(1, w) });
      }
    };
    build(linkA, "to");
    build(linkB, "from");
    const tallest = Math.max(...[0, 1, 2].map((c) => nodes.filter((n) => n.column === c).reduce((m, n) => Math.max(m, n.y + n.h), 0)));
    return { nodes, links, height: Math.max(height, tallest), total };
  }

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
    const classes2 = lists.classes.filter(isTridentClass).map((sc) => {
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
    const tridentClassNames = new Set(classes2.map((c) => c.name));
    return {
      orchestrator: orchestratorView(lists),
      backends,
      volumes,
      nodes,
      classes: classes2,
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
  function swatch(color) {
    return el("span", { class: `swatch c-${color}`, "aria-hidden": "true" });
  }
  function pill(text, tone = "", title = "") {
    return el("span", { class: `pill t-${tone || "none"}`, ...title ? { title } : {} }, text);
  }
  function openName(label2, ref, className = "link-name") {
    if (!ref) return el("span", { class: className }, label2);
    const node = el("button", { type: "button", class: className, title: `Open ${label2}` }, label2);
    node.addEventListener("click", (e) => {
      e.stopPropagation();
      void k8sdockside.open(ref);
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
  function segmented(options, current, onPick, aria = "") {
    const group = el("div", { class: "segmented", role: "radiogroup", ...aria ? { "aria-label": aria } : {} });
    for (const option of options) {
      const b = el("button", { type: "button", class: option.value === current ? "on" : "", role: "radio", "aria-checked": option.value === current ? "true" : "false" }, option.label);
      b.addEventListener("click", () => {
        for (const other of group.querySelectorAll("button")) {
          other.classList.remove("on");
          other.setAttribute("aria-checked", "false");
        }
        b.classList.add("on");
        b.setAttribute("aria-checked", "true");
        onPick(option.value);
      });
      group.append(b);
    }
    return group;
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
  var COLUMN_TITLES = ["Storage classes", "Backends", "Namespaces"];
  function flowChart(layout, fmt, onPick) {
    const host = el("div", { class: "flow" });
    return responsive(host, (width) => {
      const H = layout.height + 34;
      const NODE = 14;
      const labelRoom = Math.min(190, Math.max(110, width * 0.2));
      const cols = [labelRoom, width / 2 - NODE / 2, width - labelRoom - NODE];
      const top = 28;
      const root = svgEl("svg", { width, height: H, class: "flow-svg", role: "img", "aria-label": "Storage classes to backends to namespaces" });
      COLUMN_TITLES.forEach((title, i) => {
        const x = (cols[i] ?? 0) + (i === 0 ? NODE : i === 2 ? 0 : NODE / 2);
        root.append(svgEl("text", { x, y: 14, class: "flow-col", "text-anchor": i === 0 ? "end" : i === 2 ? "start" : "middle" }, title.toUpperCase()));
      });
      const linkGroup = svgEl("g", { class: "flow-links" });
      root.append(linkGroup);
      const paths = [];
      const col = (id) => layout.nodes.find((n) => n.id === id)?.column ?? 0;
      for (const link of layout.links) {
        const a = col(link.from);
        const b = col(link.to);
        const x0 = (cols[a] ?? 0) + NODE;
        const x1 = cols[b] ?? 0;
        const mx = (x0 + x1) / 2;
        const y0 = link.sy + top;
        const y1 = link.ty + top;
        const path = svgEl("path", { d: `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}`, class: `flow-link c-${link.color < 0 ? 7 : link.color}`, "stroke-width": link.w.toFixed(1), fill: "none" });
        path.append(svgEl("title", {}, `${label(layout, link.from)} → ${label(layout, link.to)}: ${fmt(link.value)}`));
        linkGroup.append(path);
        paths.push({ el: path, from: link.from, to: link.to, via: link.via });
      }
      const highlight = (id) => {
        root.classList.toggle("focusing", id !== null);
        for (const p of paths) p.el.classList.toggle("lit", id !== null && (p.from === id || p.to === id));
      };
      for (const node of layout.nodes) {
        const x = cols[node.column] ?? 0;
        const y = node.y + top;
        const group = svgEl("g", { class: "flow-node", tabindex: 0, role: "button", "aria-label": `${node.label}: ${fmt(node.value)}` });
        group.append(svgEl("rect", { x, y, width: NODE, height: Math.max(2, node.h), rx: 3, class: node.column === 1 ? `flow-bar c-${node.color < 0 ? 7 : node.color}` : "flow-bar neutral" }));
        if (node.column === 1 && node.tone && node.tone !== "ok") group.append(svgEl("circle", { cx: x - 7, cy: y + Math.min(6, node.h / 2), r: 3.5, class: `flow-alert t-${node.tone}` }));
        const tx = node.column === 0 ? x - 8 : node.column === 2 ? x + NODE + 8 : x + NODE + 8;
        const anchor = node.column === 0 ? "end" : "start";
        const cy = y + Math.max(2, node.h) / 2;
        const showValue = node.h >= 22;
        group.append(svgEl("text", { x: tx, y: showValue ? cy - 2 : cy + 4, class: "flow-label", "text-anchor": anchor }, truncate(node.label, 26)));
        if (showValue) group.append(svgEl("text", { x: tx, y: cy + 12, class: "flow-value", "text-anchor": anchor }, fmt(node.value)));
        group.addEventListener("mouseenter", () => highlight(node.id));
        group.addEventListener("mouseleave", () => highlight(null));
        group.addEventListener("focus", () => highlight(node.id));
        group.addEventListener("blur", () => highlight(null));
        group.addEventListener("click", () => onPick(node.id));
        group.addEventListener("keydown", (e) => {
          if (e.key === "Enter") onPick(node.id);
        });
        root.append(group);
      }
      return root;
    });
  }
  function label(layout, id) {
    return layout.nodes.find((n) => n.id === id)?.label ?? id;
  }
  function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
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
  async function remembered(key, fallback) {
    try {
      const value = await k8sdockside.storage?.get(key);
      return typeof value === "string" && value ? value : fallback;
    } catch {
      return fallback;
    }
  }
  function remember(key, value) {
    try {
      void k8sdockside.storage?.set(key, value);
    } catch {
    }
  }

  // src/ui/widgets.ts
  function backendRef(b) {
    if (b.tbc) return { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? "", name: b.tbc.metadata.name };
    if (b.tbe) return { kind: BACKENDS, namespace: b.tbe.metadata.namespace ?? "", name: b.tbe.metadata.name };
    return null;
  }

  // src/pages/topology.ts
  var REFRESH = 3e4;
  start("page", async (ctx) => {
    let measure = await remembered("topology-measure", "bytes");
    let inv = null;
    const body = byId("body");
    const failure = el("p", { class: "refresh-failure" });
    const control = segmented(
      [
        { value: "bytes", label: "By capacity" },
        { value: "count", label: "By volume count" }
      ],
      measure,
      (value) => {
        measure = value;
        remember("topology-measure", value);
        draw();
      },
      "Measure"
    );
    replace(byId("head"), heading("Topology", `How storage flows from class to backend to namespace in ${ctx.contextName}`, control));
    const draw = () => {
      if (!inv) return;
      const current = inv;
      const fmt = measure === "bytes" ? size : (n) => plural(n, "volume");
      const tall = Math.max(320, Math.min(720, Math.max(current.classes.length, current.backends.length, namespaces(current)) * 46));
      const layout = flows(current, measure, tall);
      const pick = (id) => {
        const [kind, ...rest] = id.split(":");
        const key = rest.join(":");
        if (kind === "sc" && !key.startsWith("(")) void k8sdockside.open({ kind: STORAGE_CLASSES, namespace: "", name: key });
        if (kind === "be") {
          const b = current.backends.find((x) => x.key === key);
          const ref = b ? backendRef(b) : null;
          if (ref) void k8sdockside.open(ref);
        }
        if (kind === "ns" && !key.startsWith("(")) {
          remember("volumes-query", key);
          void k8sdockside.openView("volumes");
        }
      };
      replace(
        body,
        failure,
        card(
          "Storage flow",
          "Each band is volumes travelling from a storage class (left) through the backend that holds them (middle, in its colour) to the namespace that claimed them (right). Hover a node to trace it; click to open it.",
          [layout.nodes.length ? flowChart(layout, fmt, pick) : nothing("No volumes yet, so nothing flows.")],
          { icon: "flow" }
        ),
        classes(current)
      );
    };
    const stop = every(
      REFRESH,
      async () => {
        const lists = await loadLists(["configs", "backends", "volumes", "pvs", "claims", "classes"]);
        failure.textContent = "";
        document.getElementById("first")?.remove();
        inv = inventory(lists);
        draw();
      },
      (err) => {
        failure.textContent = err instanceof Error ? err.message : String(err);
      }
    );
    addEventListener("pagehide", stop);
  });
  function namespaces(inv) {
    return new Set(inv.volumes.map((v) => v.claim?.namespace ?? "")).size;
  }
  function classes(inv) {
    if (inv.classes.length === 0) {
      return card("Storage classes", "", [nothing("No storage class names csi.trident.netapp.io as its provisioner, so nothing can ask Trident for a volume yet.")], { icon: "layers" });
    }
    return card("Storage classes", "Every class Trident provisions for, and the backends it can place volumes on.", [el("div", { class: "backends" }, ...inv.classes.map((c) => classCard(c, inv)))], { icon: "layers" });
  }
  var PARAM_WORDS = {
    backendType: "driver",
    storagePools: "only these pools",
    additionalStoragePools: "also these pools",
    excludeStoragePools: "never these pools",
    provisioningType: "provisioning",
    snapshots: "needs snapshots",
    clones: "needs clones",
    encryption: "encryption",
    media: "media",
    IOPS: "IOPS",
    selector: "pool labels",
    fsType: "filesystem",
    "csi.storage.k8s.io/fstype": "filesystem",
    trident_nasType: "NAS protocol"
  };
  function classCard(c, inv) {
    const params = Object.entries(c.sc.parameters ?? {}).filter(([k]) => !k.includes("secret-name") && !k.includes("secret-namespace"));
    const backendChips = c.backends.map((name) => {
      const b = inv.backends.find((x) => x.name === name);
      return el("span", { class: "pill t-none", style: "gap:6px" }, b ? swatch(b.color) : null, name);
    });
    return el(
      "article",
      { class: `backend t-${c.pending > 0 ? "warn" : c.backends.length === 0 ? "error" : "info"}` },
      el(
        "div",
        { class: "backend-head" },
        el("div", { style: "min-width:0" }, openName(c.name, { kind: STORAGE_CLASSES, namespace: "", name: c.name }, "link-name backend-name"), el("div", { class: "backend-driver" }, `${c.sc.reclaimPolicy ?? "Delete"} on release · ${c.sc.volumeBindingMode === "WaitForFirstConsumer" ? "binds when a pod needs it" : "binds immediately"}${c.sc.allowVolumeExpansion ? " · expandable" : ""}`)),
        el("div", { class: "backend-state" }, c.isDefault ? pill("cluster default", "info") : null, c.pending ? pill(`${c.pending} pending`, "warn") : null)
      ),
      el(
        "div",
        { class: "kv" },
        el("div", {}, el("div", { class: "kv-value" }, String(c.volumes)), el("div", { class: "kv-label" }, "volumes")),
        el("div", {}, el("div", { class: "kv-value" }, size(c.bytes)), el("div", { class: "kv-label" }, "provisioned")),
        el("div", {}, el("div", { class: "kv-value" }, String(c.backends.length)), el("div", { class: "kv-label" }, "eligible backends"))
      ),
      c.backends.length ? el("div", { class: "protocols" }, ...backendChips) : el("p", { class: "backend-sentence bad" }, "No backend matches this class. A claim against it will stay Pending."),
      params.length ? el(
        "dl",
        { class: "facts", style: "font-size:12px" },
        ...params.flatMap(([k, v]) => [el("dt", { title: k }, PARAM_WORDS[k] ?? k), el("dd", { class: "mono" }, v)])
      ) : el("p", { class: "faint", style: "margin:0;font-size:12px" }, "No parameters: any Trident backend may serve it.")
    );
  }
})();
