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
  function percent(part, whole) {
    if (!(whole > 0)) return 0;
    return Math.max(0, Math.min(100, part / whole * 100));
  }
  function plural(n, word, many = `${word}s`) {
    return `${n} ${n === 1 ? word : many}`;
  }
  function compact(n) {
    if (n < 1e3) return String(n);
    if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "")}k`;
    return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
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

  // src/model/treemap.ts
  function worst(row, side) {
    const sum = row.reduce((a, b) => a + b, 0);
    if (sum <= 0 || side <= 0) return Infinity;
    const max = Math.max(...row);
    const min = Math.min(...row);
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max(s2 * max / sum2, sum2 / (s2 * min));
  }
  function treemap(items, value, box) {
    const entries = items.map((item) => ({ item, value: Math.max(0, value(item)) })).filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
    const total = entries.reduce((n, e) => n + e.value, 0);
    if (total === 0 || box.w <= 0 || box.h <= 0) return [];
    const scale = box.w * box.h / total;
    const areas = entries.map((e) => e.value * scale);
    const out = [];
    let free = { ...box };
    let i = 0;
    while (i < areas.length) {
      const side = Math.min(free.w, free.h);
      const row = [areas[i] ?? 0];
      let j = i + 1;
      while (j < areas.length && worst([...row, areas[j] ?? 0], side) <= worst(row, side)) {
        row.push(areas[j] ?? 0);
        j++;
      }
      const sum = row.reduce((a, b) => a + b, 0);
      const horizontal = free.w >= free.h;
      const thickness = sum / side;
      let offset = 0;
      row.forEach((area, k) => {
        const length = area / thickness;
        const entry = entries[i + k];
        if (!entry) return;
        out.push(
          horizontal ? { x: free.x, y: free.y + offset, w: thickness, h: length, item: entry.item, value: entry.value } : { x: free.x + offset, y: free.y, w: length, h: thickness, item: entry.item, value: entry.value }
        );
        offset += length;
      });
      free = horizontal ? { x: free.x + thickness, y: free.y, w: free.w - thickness, h: free.h } : { x: free.x, y: free.y + thickness, w: free.w, h: free.h - thickness };
      i = j;
    }
    return out;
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
  function meter(value, tone = "info", label = "") {
    const bar = el("div", { class: "meter", role: "progressbar", "aria-valuenow": Math.round(value), "aria-valuemin": 0, "aria-valuemax": 100, ...label ? { "aria-label": label } : {} });
    const fill = el("span", { class: `meter-fill t-${tone || "none"}` });
    fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
    bar.append(fill);
    return bar;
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
  function treemapChart(items, height = 320) {
    const host = el("div", { class: "treemap" });
    host.style.height = `${height}px`;
    return responsive(host, (width) => {
      const tiles = treemap(items, (i) => i.value, { x: 0, y: 0, w: width, h: height });
      const frame = el("div", { class: "treemap-frame" });
      frame.style.height = `${height}px`;
      for (const tile of tiles) frame.append(tileNode(tile));
      return frame;
    });
  }
  function tileNode(tile) {
    const big = tile.w > 70 && tile.h > 34;
    const node = el(
      "div",
      { class: `tile c-${tile.item.color}${tile.item.tone && tile.item.tone !== "ok" ? ` tile-${tile.item.tone}` : ""}`, title: tile.item.tip },
      big ? el("span", { class: "tile-label" }, tile.item.label) : null,
      big && tile.h > 50 ? el("span", { class: "tile-sub" }, tile.item.sub) : null
    );
    node.style.left = `${tile.x + 1}px`;
    node.style.top = `${tile.y + 1}px`;
    node.style.width = `${Math.max(0, tile.w - 2)}px`;
    node.style.height = `${Math.max(0, tile.h - 2)}px`;
    if (tile.item.onPick) clickable(node, tile.item.onPick, tile.item.tip);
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
  function since(timestamp, now = Date.now()) {
    if (!timestamp) return "—";
    const then = Date.parse(timestamp);
    if (Number.isNaN(then)) return "—";
    const seconds = Math.max(0, Math.round((now - then) / 1e3));
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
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
  function volumeRef(v, inv) {
    if (v.claim) return { kind: PVCS, namespace: v.claim.namespace, name: v.claim.name };
    return { kind: VOLUMES, namespace: inv.orchestrator?.namespace ?? "trident", name: v.name };
  }

  // src/model/clone.ts
  var VOLUME_SNAPSHOTS = "crd:volumesnapshots.snapshot.storage.k8s.io";
  function freeName(base, taken, suffix = "clone") {
    const stem = `${base}-${suffix}`.slice(0, 60).replace(/-+$/, "");
    if (!taken.includes(stem)) return stem;
    for (let i = 2; i < 1e3; i++) {
      const name = `${stem.slice(0, 57)}-${i}`;
      if (!taken.includes(name)) return name;
    }
    return `${stem.slice(0, 50)}-${Date.now().toString(36)}`;
  }
  function cloneSize(src, typed) {
    const original = src.status?.capacity?.storage ?? src.spec?.resources?.requests?.storage ?? "";
    const min = quantity(original);
    const t = typed.trim();
    if (!t) return { request: original, bytes: min, error: "" };
    const request = /^\d+(\.\d+)?$/.test(t) ? `${t}Gi` : t;
    const bytes = quantity(request);
    if (!bytes) return { request, bytes, error: `“${t}” is not a size. Write it like 100Gi or 1Ti.` };
    if (bytes < min) return { request, bytes, error: `A clone cannot be smaller than the original (${original}).` };
    return { request, bytes, error: "" };
  }
  function snapshotObject(src, name, snapshotClass) {
    return {
      apiVersion: "snapshot.storage.k8s.io/v1",
      kind: "VolumeSnapshot",
      metadata: { name, namespace: src.metadata.namespace },
      spec: { ...snapshotClass ? { volumeSnapshotClassName: snapshotClass } : {}, source: { persistentVolumeClaimName: src.metadata.name } }
    };
  }
  function cloneObject(src, form) {
    const size2 = cloneSize(src, form.size);
    const dataSource = form.source.kind === "claim" ? { kind: "PersistentVolumeClaim", name: src.metadata.name } : { apiGroup: "snapshot.storage.k8s.io", kind: "VolumeSnapshot", name: form.source.snapshotName };
    return {
      apiVersion: "v1",
      kind: "PersistentVolumeClaim",
      metadata: {
        name: form.name,
        namespace: src.metadata.namespace,
        annotations: { "k8sdockside.io/cloned-from": `${src.metadata.name}${form.source.kind === "claim" ? "" : ` via snapshot ${form.source.snapshotName}`}` }
      },
      spec: {
        ...src.spec?.storageClassName !== void 0 ? { storageClassName: src.spec.storageClassName } : {},
        accessModes: src.spec?.accessModes?.length ? src.spec.accessModes : ["ReadWriteOnce"],
        ...src.spec?.volumeMode ? { volumeMode: src.spec.volumeMode } : {},
        resources: { requests: { storage: size2.request } },
        dataSource
      }
    };
  }
  function snapshotsOf(src, all) {
    return all.filter((s) => s.metadata.namespace === src.metadata.namespace && s.spec?.source?.persistentVolumeClaimName === src.metadata.name).sort((a, b) => Date.parse(b.status?.creationTime ?? b.metadata.creationTimestamp ?? "") - Date.parse(a.status?.creationTime ?? a.metadata.creationTimestamp ?? ""));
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
  function validName(name) {
    return /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(name);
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

  // src/ui/clone.ts
  async function cloneContext(claim) {
    const ns = claim.metadata.namespace ?? "";
    const [claims, snapshots, classes] = await Promise.all([
      maybeList({ kind: PVCS, namespace: ns }),
      maybeList({ kind: VOLUME_SNAPSHOTS, namespace: ns }),
      maybeList({ kind: SNAPSHOT_CLASSES })
    ]);
    return {
      claims,
      snapshots: snapshotsOf(claim, snapshots),
      classes: classes.filter((c) => c.driver === CSI_DRIVER)
    };
  }
  function fields(claim, ctx, start2, snapshot = "") {
    const taken = ctx.claims.map((c) => c.metadata.name);
    const ready = ctx.snapshots.filter((s) => s.status?.readyToUse);
    const routes = [
      { value: "claim", label: "Clone it directly — fastest" },
      { value: "new-snapshot", label: "Snapshot it first, then clone — keeps the snapshot" }
    ];
    if (ready.length) routes.push({ value: "snapshot", label: "From a snapshot it already has" });
    const route = select(routes, ready.length || start2 !== "snapshot" ? start2 : "claim");
    const name = input(freeName(claim.metadata.name, taken));
    const original = claim.status?.capacity?.storage ?? claim.spec?.resources?.requests?.storage ?? "";
    const sizeIn = input("", { placeholder: `${original} (same as the original)` });
    const sizeNote = el("span", { class: "fld-hint" });
    const snapName = input(freeName(claim.metadata.name, ctx.snapshots.map((s) => s.metadata.name), "snap"));
    const snapClass = select(
      ctx.classes.length ? ctx.classes.map((c) => ({ value: c.metadata.name, label: c.metadata.name })) : [{ value: "", label: "the cluster’s default class" }],
      ctx.classes.find((c) => c.metadata.annotations?.["snapshot.storage.kubernetes.io/is-default-class"] === "true")?.metadata.name ?? ctx.classes[0]?.metadata.name ?? ""
    );
    const existing = select(
      ready.map((s) => ({ value: s.metadata.name, label: `${s.metadata.name}${s.status?.restoreSize ? ` · ${s.status.restoreSize}` : ""}${s.status?.creationTime ? ` · ${new Date(s.status.creationTime).toLocaleString()}` : ""}` })),
      snapshot || ready[0]?.metadata.name || ""
    );
    const why = el("p", { class: "note" });
    const rows = {
      snapName: field("Snapshot name", snapName),
      snapClass: field("Snapshot class", snapClass),
      existing: field("Snapshot", existing)
    };
    const sync = () => {
      const r = route.value;
      rows.snapName.hidden = r !== "new-snapshot";
      rows.snapClass.hidden = r !== "new-snapshot";
      rows.existing.hidden = r !== "snapshot";
      why.textContent = r === "claim" ? "Trident asks the array for a clone of the volume as it is now. On ONTAP that is a FlexClone: ready in seconds, and it uses no extra space until the two start to differ." : r === "new-snapshot" ? "Takes a VolumeSnapshot now, then clones from it. The snapshot stays, so you can make more copies of this moment, or go back to it." : "Clones the volume as it was when the snapshot was taken.";
      const s = cloneSize(claim, sizeIn.value);
      sizeNote.textContent = s.error || (sizeIn.value.trim() ? `${size(s.bytes)}.` : "Leave empty for the same size. It can be larger, never smaller.");
      sizeNote.classList.toggle("tone-error", !!s.error);
    };
    route.addEventListener("change", sync);
    sizeIn.addEventListener("input", sync);
    sync();
    const nodes = [
      field("How", route),
      why,
      field("New claim", name, `In ${claim.metadata.namespace}, on ${claim.spec?.storageClassName ?? "the same class"} — a clone stays in its namespace and class.`),
      el("label", { class: "fld" }, el("span", { class: "fld-label" }, "Size"), sizeIn, sizeNote),
      rows.snapName,
      rows.snapClass,
      rows.existing
    ];
    const build = () => {
      const r = route.value;
      const newName = needName(name.value, "The new claim’s name");
      if (taken.includes(newName)) throw new Error(`${newName} already exists in ${claim.metadata.namespace}.`);
      const s = cloneSize(claim, sizeIn.value);
      if (s.error) throw new Error(s.error);
      let source = { kind: "claim" };
      let snap = null;
      if (r === "new-snapshot") {
        const sn = needName(snapName.value, "The snapshot’s name");
        source = { kind: "new-snapshot", snapshotName: sn, snapshotClass: snapClass.value };
        snap = snapshotObject(claim, sn, snapClass.value);
      } else if (r === "snapshot") {
        if (!existing.value) throw new Error("Pick a snapshot.");
        source = { kind: "snapshot", snapshotName: existing.value };
      }
      return { snapshot: snap, claim: cloneObject(claim, { name: newName, size: sizeIn.value, source }), name: newName };
    };
    return { nodes, build };
  }
  async function make(claim, objects) {
    const ns = claim.metadata.namespace ?? "";
    if (objects.snapshot) await k8sdockside.create({ kind: VOLUME_SNAPSHOTS, namespace: ns, object: objects.snapshot });
    await k8sdockside.create({ kind: PVCS, namespace: ns, object: objects.claim });
  }
  async function cloneDialog(claim, start2 = "claim", onMade) {
    const ctx = await cloneContext(claim);
    const f = fields(claim, ctx, start2);
    dialog(`Clone ${claim.metadata.name}`, `A new claim with a copy of ${claim.metadata.name}’s data. The original is not touched.`, f.nodes, {
      label: "Clone",
      run: async () => {
        const objects = f.build();
        await make(claim, objects);
        onMade?.(objects.name);
      }
    });
  }

  // src/pages/volumes.ts
  var REFRESH = 2e4;
  var COLUMNS = [
    { key: "claim", label: "Claim" },
    { key: "size", label: "Size", num: true },
    { key: "backend", label: "Backend · pool" },
    { key: "protocol", label: "Protocol" },
    { key: "nodes", label: "Attached to" },
    { key: "snapshots", label: "Snapshots", num: true },
    { key: "age", label: "Age", num: true },
    { key: "state", label: "State" }
  ];
  start("page", async (ctx) => {
    const state = {
      query: (await remembered("volumes-query", "")).toLowerCase(),
      backend: await remembered("volumes-backend", ""),
      protocol: "",
      sort: "size",
      asc: false
    };
    if (state.backend) remember("volumes-backend", "");
    if (state.query) remember("volumes-query", "");
    const head = byId("head");
    const body = byId("body");
    const failure = el("p", { class: "refresh-failure" });
    let inv = null;
    const search = el("input", { type: "search", placeholder: "Search claims, namespaces, internal names…", "aria-label": "Search volumes" });
    search.value = state.query;
    search.addEventListener("input", () => {
      state.query = search.value.trim().toLowerCase();
      draw();
    });
    const backendSelect = el("select", { "aria-label": "Backend" });
    backendSelect.addEventListener("change", () => {
      state.backend = backendSelect.value;
      draw();
    });
    const protocolSelect = el("select", { "aria-label": "Protocol" });
    protocolSelect.addEventListener("change", () => {
      state.protocol = protocolSelect.value;
      draw();
    });
    const countNote = el("span", { class: "count-note" });
    const toolbar = el("div", { class: "toolbar" }, el("label", { class: "search" }, icon("search"), search), backendSelect, protocolSelect, el("span", { class: "spacer" }), countNote);
    replace(head, heading("Volumes", `Every volume Trident manages in ${ctx.contextName}`), toolbar);
    const options = (select2, all, values, current) => {
      replace(select2, el("option", { value: "" }, all), ...values.map(([value, label]) => el("option", { value, ...value === current ? { selected: true } : {} }, label)));
      select2.value = current;
    };
    const draw = () => {
      if (!inv) return;
      const backends = inv.backends.filter((b) => b.volumes.length > 0);
      options(backendSelect, "All backends", backends.map((b) => [b.key, b.name]), state.backend);
      const protocols = [...new Set(inv.volumes.map((v) => v.protocol))].sort();
      options(protocolSelect, "All protocols", protocols.map((p) => [p, p]), state.protocol);
      const shown = inv.volumes.filter((v) => matches(v, state.query) && (!state.backend || v.backendKey === state.backend) && (!state.protocol || v.protocol === state.protocol));
      const bytes = shown.reduce((n, v) => n + v.bytes, 0);
      countNote.textContent = `${plural(shown.length, "volume")} · ${size(bytes)}${shown.length !== inv.volumes.length ? ` of ${inv.volumes.length}` : ""}`;
      const sorted = sortVolumes(shown, state.sort, state.asc);
      const current = inv;
      replace(
        body,
        failure,
        inv.volumes.length === 0 ? nothing("Trident manages no volumes yet. Create a claim against a Trident storage class and it appears here.") : el(
          "div",
          {},
          card(
            "Capacity map",
            "Area is provisioned size; colour is the backend. Click a tile to open its claim.",
            [
              shown.length ? treemapChart(
                shown.map((v) => ({
                  id: v.name,
                  label: v.claim?.name ?? v.name,
                  sub: `${size(v.bytes)} · ${v.claim?.namespace ?? "unclaimed"}`,
                  value: v.bytes,
                  color: current.backends.find((b) => b.key === v.backendKey)?.color ?? 7,
                  tone: v.tone,
                  tip: `${v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name}
${size(v.bytes)} on ${v.backendName || "no backend"}`,
                  onPick: () => void k8sdockside.open(volumeRef(v, current))
                })),
                220
              ) : nothing("No volume matches the filters.", "search")
            ],
            { icon: "grid" }
          ),
          card("All volumes", "Click a column to sort; click a row to open the claim.", [shown.length ? table(sorted, current, state, draw) : nothing("No volume matches the filters.", "search")], { icon: "volume" })
        )
      );
    };
    const stop = every(
      REFRESH,
      async () => {
        const lists = await loadLists(["configs", "backends", "volumes", "snapshots", "pvs", "claims", "publications", "mirrors", "orchestrators"]);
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
  function matches(v, query) {
    if (!query) return true;
    return [v.name, v.internalName, v.claim?.name, v.claim?.namespace, v.backendName, v.pool, v.storageClass].some((s) => (s ?? "").toLowerCase().includes(query));
  }
  function sortVolumes(list, key, asc) {
    const value = (v) => {
      switch (key) {
        case "claim":
          return v.claim ? `${v.claim.namespace}/${v.claim.name}` : `~${v.name}`;
        case "size":
          return v.bytes;
        case "backend":
          return `${v.backendName}/${v.pool}`;
        case "protocol":
          return v.protocol;
        case "nodes":
          return v.nodes.length;
        case "snapshots":
          return v.snapshots;
        case "age":
          return -(Date.parse(v.created) || 0);
        case "state":
          return `${v.tone === "ok" ? 1 : 0}${v.state}`;
      }
    };
    return [...list].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return (asc ? c : -c) || a.name.localeCompare(b.name);
    });
  }
  function table(rows, inv, state, redraw) {
    const max = Math.max(1, ...rows.map((v) => v.bytes));
    const headRow = el("tr", {});
    for (const col of COLUMNS) {
      const th = el("th", { class: `sortable${col.num ? " num" : ""}${state.sort === col.key ? ` sorted${state.asc ? " asc" : ""}` : ""}`, scope: "col", tabindex: 0 }, col.label);
      const pick = () => {
        if (state.sort === col.key) state.asc = !state.asc;
        else {
          state.sort = col.key;
          state.asc = col.key === "claim" || col.key === "backend" || col.key === "protocol";
        }
        redraw();
      };
      th.addEventListener("click", pick);
      th.addEventListener("keydown", (e) => {
        if (e.key === "Enter") pick();
      });
      headRow.append(th);
    }
    headRow.append(el("th", { scope: "col" }, el("span", { class: "visually-hidden" }, "Clone")));
    const tbody = el("tbody", {});
    for (const v of rows.slice(0, 500)) {
      const backend = inv.backends.find((b) => b.key === v.backendKey);
      const tr = el(
        "tr",
        {},
        el("td", {}, el("div", { style: "font-weight:600" }, v.claim?.name ?? v.name), el("div", { class: "faint", style: "font-size:11.5px" }, v.claim ? `${v.claim.namespace} · ${v.storageClass || "no class"}` : "no claim")),
        el("td", { class: "num" }, el("div", { class: "cell-size" }, meter(percent(v.bytes, max), "info"), el("span", {}, size(v.bytes)))),
        el("td", {}, el("span", { class: "cell-backend" }, backend ? swatch(backend.color) : null, v.backendName || el("span", { class: "tone-error" }, "missing")), v.pool ? el("div", { class: "faint mono" }, v.pool) : null),
        el("td", {}, `${v.protocol} · ${v.accessMode || "—"}`, v.volumeMode === "Block" ? el("div", { class: "faint" }, "raw block") : null),
        el("td", {}, v.nodes.length ? v.nodes.join(", ") : el("span", { class: "faint" }, "not attached")),
        el("td", { class: "num" }, v.snapshots ? `${v.snapshots}${v.snapshotBytes ? ` · ${size(v.snapshotBytes)}` : ""}` : el("span", { class: "faint" }, "0")),
        el("td", { class: "num" }, since(v.created)),
        el("td", {}, pill(v.state, v.tone), v.mirrored ? pill(`mirror ${v.mirrored}`, "info") : null, v.clonedFrom ? pill("clone", "", `Cloned from ${v.clonedFrom}`) : null, v.imported ? pill("imported", "") : null),
        el("td", { class: "cell-actions" }, cloneButton(v))
      );
      clickable(tr, () => void k8sdockside.open(volumeRef(v, inv)), v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name);
      tbody.append(tr);
    }
    const wrap2 = el("div", { class: "table-wrap" }, el("table", { class: "data" }, el("thead", {}, headRow), tbody));
    if (rows.length > 500) wrap2.append(el("p", { class: "faint" }, `The first 500 of ${compact(rows.length)}. Search to narrow it down.`));
    return wrap2;
  }
  function cloneButton(v) {
    const ref = v.claim;
    if (!ref) return null;
    const b = el("button", { type: "button", class: "btn btn-small", title: `Clone ${ref.namespace}/${ref.name}` }, "Clone");
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      void k8sdockside.get({ kind: PVCS, namespace: ref.namespace, name: ref.name }).then((claim) => cloneDialog(claim, "claim", (made) => void k8sdockside.open({ kind: PVCS, namespace: ref.namespace, name: made })));
    });
    return b;
  }
})();
